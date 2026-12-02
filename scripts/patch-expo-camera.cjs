/**
 * BFCam expo-camera SDK 58 patch (migration candidate).
 *
 * IMPORTANT: This file validates text anchors and installs BFCam native extensions.
 * It does NOT prove native API/ABI compatibility with expo-camera 58: you must
 * review BFCamCameraExtensions.kt/.swift and compile a development build.
 * Never use this as proof that Expo Go supports the BFCam native APIs.
 */
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..', 'node_modules', 'expo-camera');
const pkgPath = path.join(root, 'package.json');
if (!fs.existsSync(pkgPath)) {
  throw new Error('expo-camera is not installed. Run npm install --ignore-scripts first.');
}
const version = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;
if (!/^58\.0\.\d+$/.test(version)) {
  throw new Error(`BFCam SDK 58 patch expects expo-camera 58.0.x, found ${version}.`);
}
const pending = new Map();
const nativeCopies = [
  ['BFCamCameraExtensions.kt', 'android/src/main/java/expo/modules/camera/BFCamCameraExtensions.kt'],
  ['BFCamCameraExtensions.swift', 'ios/Current/BFCamCameraExtensions.swift'],
];
function patch(file, before, after) {
  const target = path.join(root, file);
  if (!fs.existsSync(target)) throw new Error(`Camera SDK 58 file missing: ${file}`);
  let source = pending.get(target) ?? fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n');
  // Other extensions share these anchors. Normalize exact inserted blocks so
  // repeated postinstall/check runs cannot duplicate methods or native exports.
  const addition = after.startsWith(before) ? after.slice(before.length)
    : after.endsWith(before) ? after.slice(0, -before.length) : null;
  if (addition && source.includes(addition)) {
    source = source.split(addition).join('');
  }
  // Only an exact fully applied patch counts as done. Do not silently skip
  // changed SDK 58 code or accept a partially-applied method.
  if (source.includes(after)) return;
  const first = source.indexOf(before);
  if (first === -1 || source.indexOf(before, first + before.length) !== -1) {
    throw new Error(
      `Camera SDK 58 anchor mismatch: ${file}\n` +
      `Missing or non-unique anchor: ${JSON.stringify(before.slice(0, 100))}\n` +
      'Review the SDK 58 module source; do not merely bypass this check.'
    );
  }
  pending.set(target, source.slice(0, first) + after + source.slice(first + before.length));
}
const androidView = 'android/src/main/java/expo/modules/camera/ExpoCameraView.kt';
patch(androidView, '  var lensFacing = CameraType.BACK', `  // BFCam: select a CameraX-enumerated lens, and preserve actual zoom ratios.
  var bfcamSelectedLens: String? = null
    set(value) {
      if (field != value) { field = value; shouldCreateCamera = true }
    }
  var bfcamZoomRatio: Float? = null

  var lensFacing = CameraType.BACK`);
patch(androidView, '      .requireLensFacing(lensFacing.mapToCharacteristic())\n      .build()', `      .requireLensFacing(lensFacing.mapToCharacteristic())
      .apply {
        bfcamSelectedLens?.let { selected ->
          addCameraFilter { cameras -> cameras.filter { androidx.camera.camera2.interop.Camera2CameraInfo.from(it).cameraId == selected } }
        }
      }
      .build()`);
patch(androidView, '  private fun setCameraZoom(value: Float) {', `  private fun setCameraZoom(value: Float) {
    bfcamZoomRatio?.let { ratio ->
      camera?.cameraInfo?.zoomState?.value?.let { state ->
        camera?.cameraControl?.setZoomRatio(ratio.coerceIn(state.minZoomRatio, state.maxZoomRatio))
      }
      return
    }`);
const androidModule = 'android/src/main/java/expo/modules/camera/CameraViewModule.kt';
patch(androidModule, '      Events(cameraEvents)', `      Events(cameraEvents)

      Prop("selectedLens") { view, lens: String? -> view.bfcamSelectedLens = lens }
      AsyncFunction("getBFCamCapabilities") { view: ExpoCameraView -> view.bfcamCapabilities() }.runOnQueue(Queues.MAIN)
      AsyncFunction("focusBFCam") { view: ExpoCameraView, x: Double, y: Double, promise: Promise -> view.bfcamFocus(x, y, promise) }.runOnQueue(Queues.MAIN)
      AsyncFunction("setBFCamZoom") { view: ExpoCameraView, ratio: Double ->
        require(ratio.isFinite())
        val active = view.camera ?: error("相機尚未就緒。")
        val state = active.cameraInfo.zoomState.value ?: error("倍率尚未就緒。")
        val target = ratio.toFloat().coerceIn(state.minZoomRatio, state.maxZoomRatio)
        view.bfcamZoomRatio = target
        active.cameraControl.setZoomRatio(target)
        true
      }.runOnQueue(Queues.MAIN)`);
const iosModule = 'ios/CameraViewModule.swift';
patch(iosModule, '    View(CameraView.self) {', `    View(CameraView.self) {
      AsyncFunction("getBFCamCapabilities") { (view: CameraView) in view.bfcamCapabilities() }
      AsyncFunction("focusBFCam") { (view: CameraView, x: Double, y: Double, promise: Promise) in view.bfcamFocus(x: x, y: y, promise: promise) }
      AsyncFunction("setBFCamZoom") { (view: CameraView, ratio: Double, promise: Promise) in view.bfcamZoom(ratio, promise: promise) }`);
const methods = `
  // BFCam development-build extensions; absent from older installed binaries.
  async getBFCamCapabilitiesAsync() {
    return await this._cameraRef.current?.getBFCamCapabilities?.() ?? null;
  }
  async focusBFCamAsync(x, y) {
    return await this._cameraRef.current?.focusBFCam?.(x, y) ?? false;
  }
  async setBFCamZoomAsync(ratio) {
    return await this._cameraRef.current?.setBFCamZoom?.(ratio) ?? false;
  }
`;patch('build/CameraView.js', 'export default class CameraView extends Component {', 'export default class CameraView extends Component {' + methods);
const typedMethods = methods.replace('focusBFCamAsync(x, y)', 'focusBFCamAsync(x: number, y: number)').replace('setBFCamZoomAsync(ratio)', 'setBFCamZoomAsync(ratio: number)');
patch('src/CameraView.tsx', 'export default class CameraView extends Component<CameraViewProps> {', 'export default class CameraView extends Component<CameraViewProps> {' + typedMethods);
const declarations = `
  getBFCamCapabilitiesAsync(): Promise<Record<string, unknown> | null>;
  focusBFCamAsync(x: number, y: number): Promise<boolean>;
  setBFCamZoomAsync(ratio: number): Promise<boolean>;
`;
patch('build/CameraView.d.ts', 'export default class CameraView extends Component<CameraViewProps> {', 'export default class CameraView extends Component<CameraViewProps> {' + declarations);
const nativeDeclarations = `
  readonly getBFCamCapabilities?: () => Promise<Record<string, unknown>>;
  readonly focusBFCam?: (x: number, y: number) => Promise<boolean>;
  readonly setBFCamZoom?: (ratio: number) => Promise<boolean>;
`;
for (const file of ['src/Camera.types.ts', 'build/Camera.types.d.ts']) patch(file, 'export interface CameraViewRef {', 'export interface CameraViewRef {' + nativeDeclarations);
// Preserve the existing CameraX/ListenableFuture compatibility fix on clean installs.
patch('android/build.gradle', 'dependencies {', `configurations.configureEach {
  resolutionStrategy.force "com.google.guava:listenablefuture:1.0"
}

dependencies {`);
// Additional camera controls are separately anchored so existing development installs migrate safely.
patch(androidModule, '      Events(cameraEvents)', `      AsyncFunction("lockBFCam") { view: ExpoCameraView, x: Double, y: Double, locked: Boolean, promise: Promise -> view.bfcamFocus(x, y, promise, locked) }.runOnQueue(Queues.MAIN)
      AsyncFunction("exposureBFCam") { view: ExpoCameraView, ev: Double -> view.bfcamExposure(ev) }.runOnQueue(Queues.MAIN)
      Events(cameraEvents)`);
patch(iosModule, '    View(CameraView.self) {', `    View(CameraView.self) {
      AsyncFunction("lockBFCam") { (view: CameraView, x: Double, y: Double, locked: Bool, promise: Promise) in view.bfcamFocus(x: x, y: y, promise: promise, locked: locked) }
      AsyncFunction("exposureBFCam") { (view: CameraView, ev: Double, promise: Promise) in view.bfcamExposure(ev, promise: promise) }`);
const extraMethods = `
  async lockBFCamAsync(x, y, locked) { return await this._cameraRef.current?.lockBFCam?.(x, y, locked) ?? false; }
  async exposureBFCamAsync(ev) { return await this._cameraRef.current?.exposureBFCam?.(ev) ?? false; }
`;
patch('build/CameraView.js', 'export default class CameraView extends Component {', 'export default class CameraView extends Component {' + extraMethods);
patch('src/CameraView.tsx', 'export default class CameraView extends Component<CameraViewProps> {', 'export default class CameraView extends Component<CameraViewProps> {' + extraMethods.replace('lockBFCamAsync(x, y, locked)', 'lockBFCamAsync(x: number, y: number, locked: boolean)').replace('exposureBFCamAsync(ev)', 'exposureBFCamAsync(ev: number)'));
patch('build/CameraView.d.ts', 'export default class CameraView extends Component<CameraViewProps> {', `export default class CameraView extends Component<CameraViewProps> {
  lockBFCamAsync(x: number, y: number, locked: boolean): Promise<boolean>;
  exposureBFCamAsync(ev: number): Promise<boolean>;
`);
for (const file of ['src/Camera.types.ts', 'build/Camera.types.d.ts']) patch(file, 'export interface CameraViewRef {', `export interface CameraViewRef {
  readonly lockBFCam?: (x: number, y: number, locked: boolean) => Promise<boolean>;
  readonly exposureBFCam?: (ev: number) => Promise<boolean>;
`);
// Preview sampling must be installed together with its native implementation.
patch(androidModule, '      Events(cameraEvents)', `      AsyncFunction("previewBFCam") { view: ExpoCameraView -> view.bfcamPreview() }.runOnQueue(Queues.MAIN)
      AsyncFunction("stopPreviewBFCam") { view: ExpoCameraView -> true }.runOnQueue(Queues.MAIN)
      Events(cameraEvents)`);
patch(iosModule, '    View(CameraView.self) {', `    View(CameraView.self) {
      AsyncFunction("previewBFCam") { (view: CameraView, promise: Promise) in view.bfcamPreview(promise) }
      AsyncFunction("stopPreviewBFCam") { (view: CameraView) in view.bfcamStopPreview(); return true }`);
patch('ios/Current/CameraView.swift', '  public override func removeFromSuperview() {', `  var bfcamFrames: BFCamPreviewFrames?
  public override func removeFromSuperview() {
    bfcamStopPreview()
    bfcamDisposePreview()`);
const previewMethods = `
  async previewBFCamAsync() { return await this._cameraRef.current?.previewBFCam?.() ?? null; }
  async stopPreviewBFCamAsync() { return await this._cameraRef.current?.stopPreviewBFCam?.() ?? false; }
`;
patch('build/CameraView.js', 'export default class CameraView extends Component {', 'export default class CameraView extends Component {' + previewMethods);
patch('src/CameraView.tsx', 'export default class CameraView extends Component<CameraViewProps> {', 'export default class CameraView extends Component<CameraViewProps> {' + previewMethods);
patch('build/CameraView.d.ts', 'export default class CameraView extends Component<CameraViewProps> {', `export default class CameraView extends Component<CameraViewProps> {
  previewBFCamAsync(): Promise<string | null>;
  stopPreviewBFCamAsync(): Promise<boolean>;
`);
for (const file of ['src/Camera.types.ts', 'build/Camera.types.d.ts']) patch(file, 'export interface CameraViewRef {', `export interface CameraViewRef {
  readonly previewBFCam?: () => Promise<string | null>;
  readonly stopPreviewBFCam?: () => Promise<boolean>;
`);
// Validate every anchor before writing any package file.
for (const [target, source] of pending) fs.writeFileSync(target, source);
for (const [source, target] of [['BFCamCameraExtensions.kt', 'android/src/main/java/expo/modules/camera/BFCamCameraExtensions.kt'], ['BFCamCameraExtensions.swift', 'ios/Current/BFCamCameraExtensions.swift']]) fs.copyFileSync(path.join(__dirname, 'native-camera', source), path.join(root, target));
console.log(`BFCam camera extensions applied (${pending.size} patched files).`);
