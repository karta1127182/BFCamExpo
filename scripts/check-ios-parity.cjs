const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');
const Module = require('node:module');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true}}).outputText, filename);
require.extensions['.png'] = (module, filename) => {module.exports = filename;};
const originalLoad = Module._load;
const storage = new Map();
Module._load = function(id, parent, main) {
  if (id === '@react-native-async-storage/async-storage') return {getItem: async key => storage.get(key) ?? null, setItem: async (key, value) => storage.set(key, value), removeItem: async key => storage.delete(key)};
  if (id === 'react-native') return {NativeModules: {}, Platform: {OS: 'ios'}};
  if (id === 'react-native-purchases') return {};
  if (id === 'expo') return {NativeModule: class {}, requireOptionalNativeModule: () => null};
  return originalLoad.call(this, id, parent, main);
};
const {poseCatalog, selectablePoseCatalog} = require('../src/silhouettes/catalog.ts');
const {referencePoses} = require('../src/silhouettes/referencePoses.ts');
const {poseScenes, filterPoseCatalog} = require('../src/silhouettes/poseScenes.ts');
const {assessPoseReadiness} = require('../src/utils/poseReadiness.ts');
const {poseCoachingSteps} = require('../src/utils/poseCoaching.ts');
const {compositionPlacementForPose} = require('../src/utils/posePlacement.ts');
const {chooseHumanOutline} = require('../src/utils/humanOutline.ts');
const {foodPlacements, normalizeFoodComposition} = require('../src/utils/foodComposition.ts');
const {parseCameraPreferences} = require('../src/store/cameraPreferences.ts');
const {parseEditorDraft} = require('../src/store/editorDraft.ts');
const {initialGeometry, initialAdjustments} = require('../src/filters/index.ts');
const trial = require('../src/store/premiumTrial.ts');
const {translate, resolveLanguage} = require('../src/i18n/index.ts');
const {scoreFaceComposition} = require('../src/utils/compositionScore.ts');
const {compositionTemplates} = require('../src/templates/index.ts');

const target = id => {const result = poseCatalog.find(item => item.id === id); assert.ok(result, id); return result;};
const sample = () => ({complete: true, score: 100, hint: '', landmarks: [
  ['nose', .5, .12], ['leftShoulder', .4, .25], ['rightShoulder', .6, .25],
  ['leftElbow', .35, .35], ['rightElbow', .65, .35], ['leftWrist', .35, .45], ['rightWrist', .65, .45],
  ['leftHip', .43, .5], ['rightHip', .57, .5], ['leftKnee', .43, .68], ['rightKnee', .57, .68],
  ['leftAnkle', .43, .87], ['rightAnkle', .57, .87],
].map(([name, x, y]) => ({name, x, y, z: 0, confidence: .95}))});

test('every reference pose has a unique ID, installed image and useful coaching', () => {
  assert.ok(referencePoses.length > 100);
  assert.equal(new Set(poseCatalog.map(pose => pose.id)).size, poseCatalog.length);
  for (const pose of referencePoses) {
    assert.ok(fs.existsSync(pose.source), pose.id);
    assert.ok(selectablePoseCatalog.some(item => item.id === pose.id));
    assert.ok(poseCoachingSteps(target(pose.id)).length >= 3);
  }
});

test('scene and posture filters intersect without mutating the selected pose or catalog', () => {
  const snapshot = JSON.stringify(selectablePoseCatalog);
  for (const scene of poseScenes) assert.ok(filterPoseCatalog(selectablePoseCatalog, '全部', null, scene.id).length, scene.id);
  const maleCafe = filterPoseCatalog(selectablePoseCatalog, '男', '坐姿', 'cafe');
  assert.ok(maleCafe.length);
  assert.ok(maleCafe.every(item => /男/.test(item.name)));
  assert.equal(filterPoseCatalog(selectablePoseCatalog, '商品', null, 'cafe').length, 0);
  assert.equal(JSON.stringify(selectablePoseCatalog), snapshot);
});

test('composition browsing preserves template indexes and classifies every extra guide', () => {
  const {compositionCategories, templatesForCategory} = require('../src/templates/categories.ts');
  for (const category of compositionCategories) {
    const filtered = templatesForCategory(category.id);
    assert.ok(filtered.length, category.id);
    for (const item of filtered) assert.equal(compositionTemplates[item.index], item.template);
  }
  for (const id of ['wide-scene-person', 'gaze-space', 'reflection', 'fill-frame', 'golden-ratio', 'golden-spiral', 'overhead-flatlay']) {
    assert.ok(compositionCategories.some(category => category.id !== 'all' && templatesForCategory(category.id).some(item => item.template.id === id)), id);
  }
});

test('one-tap beauty reduces skin effects when detailed contours are missing', () => {
  const {oneTapBeautyValues} = require('../src/utils/oneTapBeauty.ts');
  const detailed = oneTapBeautyValues('natural', {eyes: true, mouth: true, detailedSkin: true});
  const basic = oneTapBeautyValues('natural', {eyes: false, mouth: false, detailedSkin: false});
  assert.ok(basic.smoothing < detailed.smoothing);
  assert.equal(basic.brightEyes, 0);
  assert.equal(basic.teethWhitening, 0);
});

test('readiness rejects missing, low confidence and unsupported actions', () => {
  assert.equal(assessPoseReadiness(target('full-body'), null).status, 'waiting');
  const low = sample(); low.landmarks[0].confidence = .5;
  assert.equal(assessPoseReadiness(target('full-body'), low).status, 'waiting');
  for (const id of ['ref-final-06', 'ref-male-selfie-03', 'ref-male-selfie-06']) assert.equal(assessPoseReadiness(target(id), sample()).status, 'unsupported');
});

test('readiness checks actual raised wrists, legs and frame margins', () => {
  const pose = sample();
  assert.equal(assessPoseReadiness(target('full-body'), pose).status, 'ready');
  assert.equal(assessPoseReadiness(target('ref-final-41'), pose).status, 'adjust');
  pose.landmarks.find(item => item.name === 'leftWrist').y = .06;
  assert.equal(assessPoseReadiness(target('ref-final-41'), pose).status, 'ready');
  pose.landmarks.find(item => item.name === 'leftAnkle').y = .4;
  assert.equal(assessPoseReadiness(target('full-body'), pose).status, 'adjust');
  pose.landmarks[0].x = .01;
  assert.equal(assessPoseReadiness(target('full-body'), pose).status, 'adjust');
});

test('coaching keeps preview alive between checks, confirms twice and stops on cleanup', async () => {
  const vm = require('node:vm');
  let effect, stateIndex = 0, stopped = 0, calls = 0, readiness;
  const timers = new Map(); let timerId = 0;
  const react = {createElement: () => null, useEffect: callback => {effect = callback;}, useState: () => {
    const index = stateIndex++;
    return [[0, true, null][index], value => {if (index === 2) readiness = value;}];
  }};
  const code = ts.transpileModule(fs.readFileSync('src/components/PoseCoaching/PoseCoaching.tsx', 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true}}).outputText;
  const exports = {};
  vm.runInNewContext(code, {exports, require: id => {
    if (id === 'react') return react;
    if (id === 'react-native') return {StyleSheet: {create: value => value}};
    if (id.includes('i18n/components')) return {};
    if (id.endsWith('poseCoaching')) return {poseCoachingSteps: () => ['step']};
    if (id.endsWith('poseReadiness')) return {assessPoseReadiness: (_, pose) => ({status: pose ? 'ready' : 'waiting', hint: 'check'})};
    if (id.endsWith('theme')) return {colors: {}, radii: {}};
    throw Error(id);
  }, setTimeout: callback => {const id = ++timerId; timers.set(id, callback); return id;}, clearTimeout: id => timers.delete(id)});
  exports.PoseCoaching({pose: target('full-body'), checkPose: async () => {calls++; return sample();}, onStop: () => {stopped++;}});
  const cleanup = effect();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(readiness.status, 'waiting');
  assert.equal(stopped, 0);
  const [id, tick] = timers.entries().next().value; timers.delete(id);
  await tick();
  assert.equal(calls, 2);
  assert.equal(readiness.status, 'ready');
  assert.equal(stopped, 0);
  cleanup();
  assert.equal(stopped, 1);
  assert.equal(timers.size, 0);
});

test('new pose placement remains inside the frame for every installed reference', () => {
  for (const pose of selectablePoseCatalog) {
    const point = compositionPlacementForPose(pose, {x: .98, y: .1});
    assert.ok(point.x >= pose.width / 2 && point.x <= 1 - pose.width / 2, pose.id);
    assert.ok(point.y >= pose.height / 2 && point.y <= 1 - pose.height / 2, pose.id);
  }
});

test('automatic human guides exclude mirror selfies and match visible standing legs', () => {
  const input = {pose: sample(), width: 1000, height: 1600, personCount: 1, labels: []};
  const chosen = chooseHumanOutline(input, () => .5);
  assert.ok(chosen && !chosen.mirrorSelfie && !chosen.id.includes('selfie'));
  assert.equal(chosen.group, '站姿');
  assert.equal(chooseHumanOutline({...input, pose: null}), undefined);
  assert.equal(chooseHumanOutline({...input, personCount: 3}), undefined);
});

test('all food counts and arrangements fit the frame including cup handles', () => {
  for (let plates = 0; plates <= 4; plates++) for (let cups = 0; cups <= 4; cups++) {
    for (const arrangement of ['auto', 'diagonal', 'triangle', 'grid', 'circle']) {
      const config = normalizeFoodComposition({plates, cups, arrangement});
      const placements = foodPlacements(config);
      assert.equal(placements.length, config.plates + config.cups);
      for (const item of placements) {
        assert.ok(item.radius > 0);
        assert.ok(item.x - item.radius >= .029 && item.x + item.radius * (item.kind === 'cup' ? 1.8 : 1) <= .971);
      }
    }
  }
});

test('non-food object boxes cannot satisfy food readiness or appear as food targets', () => {
  const {foodSceneObjects, assessFoodComposition} = require('../src/utils/sceneDetection.ts');
  const box = {x: .3, y: .3, width: .4, height: .4, labels: [{text: 'Product', confidence: .95}]};
  assert.deepEqual(foodSceneObjects([box]), []);
  assert.equal(assessFoodComposition({scene: 'food', confidence: .95, hint: '', objects: [box]}).status, 'adjust');
});

test('old camera preferences survive and food preferences are normalized', () => {
  assert.equal(parseCameraPreferences({pose: 'ref-final-41'}).pose, 'ref-final-41');
  assert.equal(parseCameraPreferences({}).foodComposition, null);
  assert.deepEqual(parseCameraPreferences({foodComposition: {plates: 50, cups: -1, angle: 'invalid', arrangement: 'invalid'}}).foodComposition, {plates: 4, cups: 0, angle: 'overhead', arrangement: 'auto'});
});

test('draft restoration preserves the premium photo identity across copied source paths', () => {
  const draft = parseEditorDraft({version: 3, path: '/new-source.jpg', photoId: '/original-source.jpg', usedSmartComposition: true,
    edit: {filterIndex: 0, strength: 1, geometry: initialGeometry, adjustments: initialAdjustments, healSpots: [], brushStrokes: [], warpStrokes: []}});
  assert.ok(draft);
  assert.equal(draft.photoId, '/original-source.jpg');
  assert.equal(draft.usedSmartComposition, true);
});

test('premium quota counts each photo once and retains access to already counted photos', () => {
  let usage = {photoIds: []};
  for (let index = 0; index < 20; index++) usage = trial.recordTrialPhoto(usage, `photo-${index}`);
  assert.equal(trial.remainingTrial(usage), 0);
  assert.equal(trial.canExportPremium(usage, 'photo-0'), true);
  assert.equal(trial.canExportPremium(usage, 'new'), false);
  assert.deepEqual(trial.recordTrialPhoto(usage, 'photo-0'), usage);
  assert.throws(() => trial.recordTrialPhoto(usage, 'new'), /exhausted/);
});

test('store access requires verified, active and unexpired entitlements', () => {
  const {resolveProAccess} = require('../src/services/billing.ts');
  const now = Date.parse('2026-11-17T00:00:00Z');
  const entitlement = {isActive: true, verification: 'VERIFIED', expirationDate: '2026-11-18T00:00:00Z', periodType: 'TRIAL', willRenew: true};
  const info = {entitlements: {verification: 'VERIFIED', active: {bfcam_pro: entitlement}}};
  assert.equal(resolveProAccess(info, now).active, true);
  assert.equal(resolveProAccess(info, now).trial, true);
  assert.equal(resolveProAccess({...info, entitlements: {...info.entitlements, verification: 'FAILED'}}, now).active, false);
  assert.equal(resolveProAccess({...info, entitlements: {...info.entitlements, active: {bfcam_pro: {...entitlement, expirationDate: '2026-11-16T00:00:00Z'}}}}, now).active, false);
});

test('Apple three-day trial labels require store eligibility and an actual free offer', () => {
  const {hasThreeDayTrial} = require('../src/services/billing.ts');
  const pkg = {packageType: 'MONTHLY', product: {introPrice: {price: 0, period: 'P3D', cycles: 1}}};
  assert.equal(hasThreeDayTrial(pkg, 'ios', true), true);
  assert.equal(hasThreeDayTrial(pkg, 'ios', false), false);
  assert.equal(hasThreeDayTrial({...pkg, packageType: 'LIFETIME'}, 'ios', true), false);
  assert.equal(hasThreeDayTrial({...pkg, product: {introPrice: {price: 1, period: 'P3D', cycles: 1}}}, 'ios', true), false);
});

test('iOS locale selection translates labels without changing unknown identifiers', () => {
  assert.equal(resolveLanguage('ja_JP'), 'ja');
  assert.equal(resolveLanguage('zh_TW'), 'zh-Hant');
  assert.notEqual(translate('調整輪廓', 'en'), '調整輪廓');
  assert.equal(translate('ref-final-41', 'en'), 'ref-final-41');
});

test('vertical framing errors give vertical guidance instead of a false horizontal cue', () => {
  const template = {...compositionTemplates[1], silhouette: {...compositionTemplates[1].silhouette, x: .5, y: .7, height: .6}};
  const score = scoreFaceComposition([{x: .4, y: .1, width: .2, height: .16}], template);
  assert.equal(score.hint, '人物往下一點。');
});
