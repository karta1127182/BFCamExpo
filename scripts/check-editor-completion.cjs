require.extensions['.png'] = (module, filename) => {module.exports = filename;};
const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');
const Module = require('node:module');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, filename);
const storage = new Map();
const originalLoad = Module._load;
Module._load = function(id, parent, main) {
 if (id === '@react-native-async-storage/async-storage') return {__esModule: true, default: {
  getItem: async key => storage.get(key) ?? null,
  setItem: async (key, value) => {storage.set(key, value);},
  removeItem: async key => {storage.delete(key);},
 }};
 if (id === 'expo') return {NativeModule: class {}, requireNativeModule: () => ({}), requireOptionalNativeModule: () => null};
 return originalLoad.call(this, id, parent, main);
};
const manual = require('../src/filters/manualRetouch.ts');
const {mapOutputPointToReshapeSource} = require('../src/filters/faceReshapeModel.ts');
const geometry = require('../src/filters/index.ts');
const perspective = require('../src/utils/perspective.ts');
const drafts = require('../src/store/editorDraft.ts');
const recovery = require('../src/store/exportRecovery.ts');
const smart = require('../src/utils/smartComposition.ts');
const scenes = require('../src/utils/sceneDetection.ts');

test('60 push strokes retain the first and last effects across shader batches', () => {
 const strokes = Array.from({length: 60}, (_, index) => ({tool: 'slimFace', x: index * 100, y: 100, dx: 20, dy: 0, radius: 50, strength: 1}));
 const batches = manual.batchManualWarps(strokes);
 assert.deepEqual(batches.map(batch => batch.length), [48, 12]);
 assert.deepEqual(batches.flat(), strokes);
 for (const index of [0, 59]) assert.ok(mapOutputPointToReshapeSource({x: strokes[index].x + 10, y: 100}, [], strokes).x < strokes[index].x + 10);
});
test('second finger cancels the pending brush without creating history', () => {
 const history = [], draft = {tool: 'smoothing', points: [{x: 5, y: 5}], radius: 10, strength: .5};
 assert.equal(manual.commitDraftBrush(history, manual.cancelDraftBrushForTouches(draft, 2)), history);
 assert.equal(manual.commitDraftBrush(history, draft).length, 1);
});
test('healing blends to the requested center strength with either soft or hard edges', () => {
 for (const strength of [.2, .6, 1]) for (const feather of [0, .5, 1]) {
  const layers = manual.healBlendLayers(feather, strength);
  const opacity = 1 - layers.reduce((remaining, layer) => remaining * (1 - layer.opacity), 1);
  assert.ok(Math.abs(opacity - strength) < 1e-8);
  assert.ok(layers.every(layer => layer.opacity >= 0 && layer.opacity <= 1));
 }
});
test('rotated crop offsets stay within original pixels and preserve the displayed ratio', () => {
 for (const rotation of [0, 90, 180, 270]) for (const offset of [-1, 0, 1]) {
  const rect = geometry.positionedCropRect(4000, 3000, '9:16', rotation, 2, offset, -offset);
  assert.ok(rect.startX >= 0 && rect.startY >= 0 && rect.endX <= 4000 && rect.endY <= 3000);
  const rawRatio = (rect.endX - rect.startX) / (rect.endY - rect.startY);
  assert.ok(Math.abs((rotation % 180 ? 1 / rawRatio : rawRatio) - 9 / 16) < 1e-8);
 }
 assert.deepEqual(geometry.outputDimensions(8000, 6000, 2048), {width: 2048, height: 1536});
});
test('combined perspective and its inverse recover the touch point', () => {
 for (const vertical of [-1, -.5, 0, .8, 1]) for (const horizontal of [-1, 0, 1]) {
  const matrix = perspective.perspectiveMatrix(4000, 3000, vertical, horizontal);
  const inverse = perspective.invertPerspectiveMatrix(matrix);
  const point = {x: 1350, y: 1800};
  const restored = perspective.projectPerspectivePoint(inverse, perspective.projectPerspectivePoint(matrix, point));
  assert.ok(Math.hypot(restored.x - point.x, restored.y - point.y) < 1e-6);
 }
});
test('legacy drafts migrate with private metadata defaults; future and corrupt drafts are cleared', async () => {
 storage.clear();
 const edit = {filterIndex: 0, strength: 1, adjustments: geometry.initialAdjustments, geometry: {rotation: 90, cropAspect: '1:1', mirrored: false}, oneTapEnabled: false, retouchByFace: {}, healSpots: [], brushStrokes: [], warpStrokes: []};
 storage.set(drafts.LEGACY_EDITOR_DRAFT_KEY, JSON.stringify({version: 1, path: '/owned.jpg', edit}));
 const restored = await drafts.loadEditorDraft();
 assert.equal(restored.version, 3); assert.equal(restored.edit.geometry.cropZoom, 1);
 assert.equal(restored.preserveMetadata, false); assert.equal(restored.includeLocation, false);
 assert.equal(storage.has(drafts.LEGACY_EDITOR_DRAFT_KEY), false);
 for (const invalid of ['broken-json', JSON.stringify({version: 99}), JSON.stringify({path: '/owned.jpg'})]) {
  storage.set(drafts.EDITOR_DRAFT_KEY, invalid);
  assert.equal(await drafts.loadEditorDraft(), null); assert.equal(storage.has(drafts.EDITOR_DRAFT_KEY), false);
 }
});
test('interrupted export is consumed once and retains source/operation', async () => {
 storage.clear(); await recovery.markExportStarted('share', '/owned.jpg');
 const marker = await recovery.consumeExportRecovery();
 assert.equal(marker.operation, 'share'); assert.equal(marker.sourcePath, '/owned.jpg');
 assert.equal(await recovery.consumeExportRecovery(), null);
});
test('face history matches people spatially when detector order reverses', () => {
 const left = {x: .1, y: .2, width: .15, height: .2}, right = {...left, x: .7};
 const stable = smart.stabilizeFaceHistory([[left, right], [right, left], [left, right]]);
 assert.ok(stable[0].x < .2 && stable[1].x > .6);
});
test('confident food evidence defeats a false pose, while faces retain priority', () => {
 const food = scenes.classifyScene([{text: 'Food', confidence: .9}]);
 assert.equal(smart.resolveSmartSubject(false, true, food), 'food');
 assert.equal(smart.resolveSmartSubject(true, true, food), 'person');
 assert.equal(scenes.assessFoodComposition({...food, objects: []}).status, 'adjust');
 assert.equal(scenes.assessFoodComposition({...food, templateId: 'overhead-flatlay', objects: [{x: .3, y: .3, width: .4, height: .4, labels: []}]}).status, 'ready');
});

test('every scene suggestion resolves to an installed guide template', () => {
 const {compositionTemplates} = require('../src/templates/index.ts');
 for (const label of ['Food', 'Coffee', 'Meal', 'Mountain', 'Water', 'City']) {
  const scene = scenes.classifyScene([{text: label, confidence: .95}]);
  assert.ok(compositionTemplates.some(template => template.id === scene.templateId), `${label}: ${scene.templateId}`);
 }
});

test('pet, product and architecture labels reach the live scene pipeline', () => {
 for (const [text, expected, pose] of [['Cat','pet','cat'], ['Dog','pet','dog'], ['Bottle','product','bottle'], ['Product','product','product'], ['Architecture','architecture','architecture']]) {
  const scene=scenes.classifyScene([{text,confidence:.9}]);
  assert.equal(scene.scene,expected);assert.equal(scene.pose,pose);
  assert.equal(smart.resolveSmartSubject(false,true,scene),expected);
  assert.equal(scenes.stabilizeSceneHistory([scene,scenes.classifyScene([]),scene]).scene,expected);
 }
 assert.equal(scenes.classifyScene([{text:'Cat',confidence:.2},{text:'Texture',confidence:.9}]).scene,'unknown');
});

test('10x shortcut appears only within the hardware zoom range', () => {
 const {cameraZoomOptions}=require('../src/utils/zoom.ts');
 assert.ok(cameraZoomOptions(1,12,1).includes(10));
 assert.ok(!cameraZoomOptions(1,8,1).includes(10));
 assert.ok(cameraZoomOptions(1,20,.5).includes(20));
 assert.deepEqual(cameraZoomOptions(1,20,0),[]);
});

test('older binaries cannot enable preview sampling accidentally', () => {
 const {parseCameraCapabilities}=require('../src/utils/cameraCapabilities.ts');
 const hardware={minimum:1,maximum:5,displayFactor:1};
 assert.equal(Boolean(parseCameraCapabilities(hardware).previewFrames),false);
 assert.equal(parseCameraCapabilities({...hardware,previewFrames:true}).previewFrames,true);
});

// A missing native binary must not throw during Expo Router route import.
test('missing native detector imports safely and rejects unsupported operations', async () => {
 const vm = require('node:vm');
 const source = ts.transpileModule(fs.readFileSync(require.resolve('../modules/bfcam-pose-detector/src/BFCamPoseDetectorModule.ts'), 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
 function load(native) {
  const exports = {};
  vm.runInNewContext(source, {exports, require: id => {
   assert.equal(id, 'expo');
   return {NativeModule: class {}, requireOptionalNativeModule: () => native};
  }});
  return exports;
 }
 const missing = load(null);
 assert.equal(missing.isBFCamNativeAvailable, false);
 for (const method of ['detect', 'detectFaces', 'detectLabels']) await assert.rejects(missing.default[method]('file:///test.jpg'), /Expo Go/);
 const native = {detect: async uri => ({uri})};
 const available = load(native);
 assert.equal(available.isBFCamNativeAvailable, true);
 assert.equal(available.default, native);
 assert.deepEqual(await available.default.detect('file:///test.jpg'), {uri: 'file:///test.jpg'});
});
