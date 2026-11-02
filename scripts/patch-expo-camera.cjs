const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..', 'node_modules', 'expo-camera');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
if (version !== '57.0.5') throw new Error(`BFCam camera extension requires expo-camera 57.0.5; found ${version}. Review the patch before upgrading.`);
const pending = new Map();
function patch(file, before, after) {
  const target = path.join(root, file);
  let source = pending.get(target) ?? fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n');
  if (source.includes(after) || source.includes(after.replace(before, ''))) return;
  if (!source.includes(before) || source.indexOf(before) !== source.lastIndexOf(before)) throw new Error(`Camera patch anchor mismatch: ${file}`);
  pending.set(target, source.replace(before, after));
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
`;
patch('build/CameraView.js', 'export default class CameraView extends Component {', 'export default class CameraView extends Component {' + methods);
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
// Validate every anchor before writing any package file.
for (const [target, source] of pending) fs.writeFileSync(target, source);
for (const [source, target] of [['BFCamCameraExtensions.kt', 'android/src/main/java/expo/modules/camera/BFCamCameraExtensions.kt'], ['BFCamCameraExtensions.swift', 'ios/Current/BFCamCameraExtensions.swift']]) fs.copyFileSync(path.join(__dirname, 'native-camera', source), path.join(root, target));
console.log(`BFCam camera extensions applied (${pending.size} patched files).`);
