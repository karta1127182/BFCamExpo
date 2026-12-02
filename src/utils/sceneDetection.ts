import {requireOptionalNativeModule} from 'expo';
import {analyzeScene} from './sceneAnalysis';
import {compositionTemplates} from '../templates';
import BFCamPoseDetector from '../../modules/bfcam-pose-detector';

export type SceneLabel = {text: string; confidence: number};
export type SceneObjectBox = {x: number; y: number; width: number; height: number; labels: SceneLabel[]};
export type SmartScene = 'food' | 'landscape' | 'architecture' | 'pet' | 'product' | 'unknown';
export type SceneDetectionCapability = 'full' | 'basic' | 'unavailable' | 'failed';
export type SceneRecommendation = {
  labels?: SceneLabel[];
  imageWidth?: number;
  imageHeight?: number;
  scene: SmartScene;
  confidence: number;
  templateId?: string;
  pose?: import('../types/composition').SilhouetteDefinition['variant'];
  hint: string;
  objects?: SceneObjectBox[];
  capability?: SceneDetectionCapability;
};

export type FoodCompositionAssessment = {status: 'adjust' | 'ready'; hint: string};

export function stabilizeSceneHistory(history: SceneRecommendation[]): SceneRecommendation | null {
  if (history.length < 3) return null;
  const latest = history.slice(-3);
  for (let index = latest.length - 1; index >= 0; index -= 1) {
    const candidate = latest[index];
    if (candidate.scene === 'unknown') continue;
    const matches = latest.filter(item => item.scene === candidate.scene && item.templateId === candidate.templateId);
    if (matches.length >= 2) return matches.sort((a, b) => b.confidence - a.confidence)[0];
  }
  return null;
}

const FOOD_LABELS = new Set(['food', 'dish', 'cuisine', 'meal', 'ingredient', 'recipe', 'breakfast', 'lunch', 'dinner', 'dessert', 'fruit', 'vegetable', 'tableware', 'coffee', 'drink', 'beverage']);
const LANDSCAPE_LABELS = new Set(['landscape', 'sky', 'mountain', 'nature', 'water', 'sea', 'lake', 'beach', 'forest', 'plant', 'horizon', 'cloud', 'field', 'city', 'building']);
const DESSERT_LABELS = new Set(['dessert', 'coffee', 'drink', 'beverage']);
const TABLE_LABELS = new Set(['tableware', 'meal', 'dinner', 'lunch']);
const WATER_LABELS = new Set(['water', 'sea', 'lake', 'beach', 'horizon']);
const NATURE_LABELS = new Set(['mountain', 'nature', 'forest', 'plant', 'field']);
const CITY_LABELS = new Set(['city', 'building']);

const bestConfidence = (labels: Map<string, number>, group: Set<string>) =>
  Math.max(0, ...[...group].map(key => labels.get(key) ?? 0));

export function classifyScene(labels: SceneLabel[], objects: SceneObjectBox[] = []): SceneRecommendation {
  const evidence = labels.filter(label => label.confidence >= .5);
  const other = analyzeScene(evidence.map((label, index) => ({...label, index})), 0, null);
  if (other.category === 'pet' || other.category === 'product' || other.category === 'architecture') {
    const confidence = Math.max(0, ...evidence.map(label => label.confidence));
    if (confidence >= .5) return {scene: other.category, confidence, templateId: compositionTemplates[other.templateIndex].id, pose: other.pose, hint: other.hint, objects};
  }
  const normalized = new Map<string, number>();
  labels.forEach(label => {
    const key = label.text.trim().toLowerCase();
    normalized.set(key, Math.max(normalized.get(key) ?? 0, label.confidence));
  });
  const food = bestConfidence(normalized, FOOD_LABELS);
  const landscape = bestConfidence(normalized, LANDSCAPE_LABELS);
  if (food >= 0.5 && food >= landscape) {
    const dessert = bestConfidence(normalized, DESSERT_LABELS);
    const table = bestConfidence(normalized, TABLE_LABELS);
    if (dessert >= 0.55) {
      return {scene: 'food', confidence: food, templateId: 'golden-spiral', pose: 'coffee-dessert', hint: '已辨識咖啡或甜點：將主體放在螺旋收束處並保留桌面留白。', objects};
    }
    if (table >= 0.55) {
      return {scene: 'food', confidence: food, templateId: 'food-triangle', pose: 'table-setting', hint: '已辨識餐桌：讓主餐、飲料與配菜形成三角形。', objects};
    }
    return {scene: 'food', confidence: food, templateId: 'overhead-flatlay', pose: 'food-plate', hint: '已辨識美食：保持俯拍垂直，讓餐盤完整留在安全框內。', objects};
  }
  if (landscape >= 0.5) {
    const city = bestConfidence(normalized, CITY_LABELS);
    const water = bestConfidence(normalized, WATER_LABELS);
    const nature = bestConfidence(normalized, NATURE_LABELS);
    if (city >= Math.max(water, nature, 0.55)) {
      return {scene: 'landscape', confidence: landscape, templateId: 'symmetry', pose: 'city-skyline', hint: '已辨識城市建築：對齊中央軸線並保持左右垂直。'};
    }
    if (nature >= Math.max(water, 0.55)) {
      return {scene: 'landscape', confidence: landscape, templateId: 'layered-landscape', pose: 'mountain-view', hint: '已辨識山林風景：安排前景、中景與遠景三個層次。'};
    }
    if (water >= 0.55) {
      return {scene: 'landscape', confidence: landscape, templateId: 'horizon', pose: 'mountain-view', hint: '已辨識海景或水面：將地平線對齊上或下三分線。'};
    }
    return {scene: 'landscape', confidence: landscape, templateId: 'rule-of-thirds', pose: 'mountain-view', hint: '已辨識開闊風景：將主要景物安排在三分線附近。'};
  }
  const objectLabels = objects.filter(box => box.width * box.height >= .06)
    .flatMap(box => box.labels.filter(label => label.confidence >= .8));
  if (objectLabels.length) {
    const fallback = classifyScene(objectLabels);
    if (fallback.scene !== 'unknown') return {...fallback, objects};
  }
  return {scene: 'unknown', confidence: Math.max(food, landscape), hint: '尚未辨識拍攝主題，請靠近主體或改用手動構圖。'};
}

export function assessFoodComposition(scene: SceneRecommendation): FoodCompositionAssessment {
  const objects = foodSceneObjects(scene.objects ?? []);
  if (!objects.length) return {status: 'adjust', hint: '正在定位餐點，請靠近主體並保持畫面穩定。'};
  if (objects.some(box => box.x < .03 || box.y < .03 || box.x + box.width > .97 || box.y + box.height > .97)) return {status: 'adjust', hint: '餐點太靠近畫面邊緣，請稍微移入安全框。'};
  const primary = [...objects].sort((a, b) => b.width * b.height - a.width * a.height)[0];
  const area = primary.width * primary.height;
  const totalArea = objects.reduce((sum, box) => sum + box.width * box.height, 0);
  if (totalArea < .08) return {status: 'adjust', hint: '餐點在畫面中偏小，請靠近一些。'};
  if (area > .72) return {status: 'adjust', hint: '餐點太靠近鏡頭，請稍微拉遠。'};
  const centers = objects.map(box => ({x: box.x + box.width / 2, y: box.y + box.height / 2}));
  if (scene.templateId === 'food-triangle') {
    if (centers.length < 3) return {status: 'adjust', hint: '請讓主餐、飲料與配菜都清楚進入畫面。'};
    const spreadX = Math.max(...centers.map(point => point.x)) - Math.min(...centers.map(point => point.x));
    const spreadY = Math.max(...centers.map(point => point.y)) - Math.min(...centers.map(point => point.y));
    return spreadX >= .25 && spreadY >= .16 ? {status: 'ready', hint: '三角餐桌構圖已就緒。'} : {status: 'adjust', hint: '請將餐點稍微錯開，形成穩定三角形。'};
  }
  const center = {x: primary.x + primary.width / 2, y: primary.y + primary.height / 2};
  const target = scene.templateId === 'golden-spiral' ? {x: .61, y: .43, tolerance: .18} : {x: .5, y: .5, tolerance: .15};
  const distance = Math.hypot(center.x - target.x, center.y - target.y);
  return distance <= target.tolerance ? {status: 'ready', hint: scene.templateId === 'golden-spiral' ? '主體已進入黃金螺旋焦點。' : '餐點已完整置於中央安全框。'} : {status: 'adjust', hint: scene.templateId === 'golden-spiral' ? '請將主體移向螺旋收束點。' : '請將餐點移向中央安全框。'};
}

export function foodSceneObjects(objects: SceneObjectBox[]): SceneObjectBox[] {
  return objects.filter(box => !box.labels.length || box.labels.some(label => label.text.toLowerCase() === 'food' && label.confidence >= .45));
}

export async function detectSceneLabels(uri: string) {return BFCamPoseDetector.detectLabels(uri);}
export async function detectScene(uri: string): Promise<SceneRecommendation> {
 const native = requireOptionalNativeModule<{detectObjects?: (uri: string) => Promise<SceneObjectBox[]>}>('BFCamPoseDetector');
 try {
  const [labels, objects] = await Promise.allSettled([detectSceneLabels(uri), native?.detectObjects?.(uri) ?? Promise.resolve(null)]);
  if (labels.status === 'rejected') return {...classifyScene([]), capability: 'failed'};
  const boxes=objects.status==='fulfilled' ? objects.value : null;
  return {...classifyScene(labels.value.labels, boxes ?? []), labels: labels.value.labels, imageWidth: labels.value.width, imageHeight: labels.value.height, capability: boxes ? 'full' : 'basic'};
 } catch {return {...classifyScene([]), capability: 'failed'};}
}
