require.extensions['.png'] = (module, filename) => {module.exports = filename;};
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const {test} = require('node:test');
require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, filename);
const {calculateSmartSilhouette, recommendFaceCompositions, smoothSmartSilhouette} = require('../src/utils/compositionRecommender.ts');
const {poseCatalog, matchesSilhouetteCategory} = require('../src/silhouettes/catalog.ts');
test('empty detection and invalid image dimensions do not propose a portrait', () => {
  assert.deepEqual(recommendFaceCompositions([], 1000, 1000), []);
  assert.equal(calculateSmartSilhouette([{x: 10, y: 10, width: 100, height: 100}], 0, 1000), null);
});
test('two and three people receive the matching outline', () => {
  const face = {x: 400, y: 200, width: 100, height: 100};
  assert.equal(recommendFaceCompositions([face, face], 1000, 1000)[0].pose, 'couple-side-by-side');
  assert.equal(recommendFaceCompositions([face, face, face], 1000, 1000)[0].pose, 'group-three');
});
test('portrait size selects headshot, bust and half body', () => {
  for (const [height, expected] of [[300, 'headshot'], [180, 'bust'], [100, 'half-body']]) {
    assert.equal(calculateSmartSilhouette([{x: 400, y: 100, width: 100, height}], 1000, 1000).pose, expected);
  }
});
test('pose-only detection supports full body and front-camera mirroring', () => {
  const pose = {complete: true, score: 90, hint: '', landmarks: [
    {name: 'nose', x: .25, y: .1, z: 0, confidence: .9},
    {name: 'leftShoulder', x: .2, y: .25, z: 0, confidence: .9},
    {name: 'rightAnkle', x: .3, y: .9, z: 0, confidence: .9},
  ]};
  const back = calculateSmartSilhouette([], 1000, 1000, pose);
  const front = calculateSmartSilhouette([], 1000, 1000, pose, true);
  assert.equal(back.pose, 'full-body');
  assert.ok(Math.abs(front.silhouette.x + back.silhouette.x - 1) < 1e-10);
});
test('live tracking ignores jitter and smooths larger movement', () => {
  const before = {x: .5, y: .5, width: .3, height: .6};
  assert.equal(smoothSmartSilhouette(before, {...before, x: .504}), before);
  const after = smoothSmartSilhouette(before, {...before, x: .7}, .25, 0);
  assert.equal(after.x, .55);
});
test('male, female and group categories are populated and excluded from generic people', () => {
  for (const category of ['男', '女', '多人']) {
    const poses = poseCatalog.filter(item => matchesSilhouetteCategory(item, category));
    assert.ok(poses.length > 0);
    assert.ok(poses.every(item => !matchesSilhouetteCategory(item, '通用人物')));
  }
});

const {parseCameraCapabilities} = require('../src/utils/cameraCapabilities.ts');
test('older binaries and invalid native data do not expose lens or focus controls', () => {
  for (const value of [null, {}, {minimum: 0, maximum: 5, displayFactor: 1}, {minimum: 1, maximum: NaN, displayFactor: 1}, {minimum: 2, maximum: 1, displayFactor: 1}]) {
    const result = parseCameraCapabilities(value);
    assert.equal(result.nativeControls, false);
    assert.equal(result.ultraWideLens, undefined);
    assert.equal(result.focusSupported, false);
  }
});
test('hardware minimum zoom and selected lens factor are preserved', () => {
  const result = parseCameraCapabilities({minimum: .6, maximum: 12, displayFactor: .55, mainLens: '0', ultraWideLens: '2', hasFlash: false, focusSupported: true});
  assert.equal(result.minimum, .6);
  assert.equal(result.maximum, 12);
  assert.equal(result.displayFactor, .55);
  assert.equal(result.ultraWideLens, '2');
  assert.equal(result.nativeControls, true);
  assert.equal(result.hasFlash, false);
});
test('duplicate lens IDs do not create a fake ultra-wide option', () => {
  const result = parseCameraCapabilities({minimum: 1, maximum: 8, displayFactor: 1, mainLens: '0', ultraWideLens: '0'});
  assert.equal(result.ultraWideLens, undefined);
});
