import type {NativeImageLabel} from '../../modules/bfcam-pose-detector';
import {poseCatalog} from '../silhouettes/catalog';
import {compositionTemplates} from '../templates';
import type {SilhouetteDefinition} from '../types/composition';
import type {AutoSilhouetteLayout} from './compositionRecommender';

export type SceneCategory =
  | 'person'
  | 'food'
  | 'landscape'
  | 'architecture'
  | 'pet'
  | 'product'
  | 'general';

export type SceneCompositionPlan = {
  category: SceneCategory;
  sceneName: string;
  templateIndex: number;
  pose: SilhouetteDefinition['variant'];
  hint: string;
};

const categoryKeywords: Record<Exclude<SceneCategory, 'person' | 'general'>, string[]> = {
  food: ['food', 'dish', 'meal', 'cuisine', 'dessert', 'coffee', 'drink', 'fruit', 'vegetable', 'breakfast', 'lunch', 'dinner'],
  landscape: ['landscape', 'mountain', 'nature', 'sky', 'sea', 'ocean', 'beach', 'lake', 'river', 'forest', 'sunset', 'horizon'],
  architecture: ['architecture', 'building', 'tower', 'bridge', 'monument', 'church', 'palace', 'skyscraper', 'facade', 'house'],
  pet: ['dog', 'cat', 'pet', 'animal', 'puppy', 'kitten'],
  product: ['product', 'bottle', 'gadget', 'device', 'furniture', 'shoe', 'bag', 'watch', 'cosmetics', 'package'],
};

const templateIndex = (id: string) => {
  const index = compositionTemplates.findIndex(template => template.id === id);
  return index >= 0 ? index : 0;
};

function bestCategory(labels: NativeImageLabel[]) {
  const scores = new Map<Exclude<SceneCategory, 'person' | 'general'>, number>();
  labels.forEach(label => {
    const text = label.text.toLowerCase();
    Object.entries(categoryKeywords).forEach(([category, keywords]) => {
      if (keywords.some(keyword => text.includes(keyword))) {
        const key = category as Exclude<SceneCategory, 'person' | 'general'>;
        scores.set(key, Math.max(scores.get(key) ?? 0, label.confidence));
      }
    });
  });
  return [...scores.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'general';
}

export function analyzeScene(
  labels: NativeImageLabel[],
  faceCount: number,
  personLayout: AutoSilhouetteLayout | null,
): SceneCompositionPlan {
  if (faceCount > 0 || personLayout) {
    const pose = faceCount >= 3
      ? 'group-three'
      : faceCount === 2
        ? 'couple-side-by-side'
        : personLayout?.pose ?? 'half-body';
    return {
      category: 'person',
      sceneName: faceCount >= 3 ? '多人合照' : faceCount === 2 ? '雙人合照' : '人物',
      templateIndex: templateIndex(faceCount > 1 ? 'centered' : 'rule-of-thirds'),
      pose,
      hint: faceCount > 1 ? '讓所有人的臉靠近中央並保留四周空間。' : '把人物移到輪廓內，眼睛靠近上方三分線。',
    };
  }

  const category = bestCategory(labels);
  switch (category) {
    case 'food':
      return {category, sceneName: '美食', templateIndex: templateIndex('diagonal'), pose: labels.some(label => /coffee|drink/i.test(label.text)) ? 'coffee-dessert' : 'food-plate', hint: '讓主餐與配菜形成對角線，背景保持簡潔。'};
    case 'landscape':
      return {category, sceneName: '風景', templateIndex: templateIndex('rule-of-thirds'), pose: 'mountain-view', hint: '把地平線放在上方或下方三分線，避免正好切在中央。'};
    case 'architecture':
      return {category, sceneName: '建築', templateIndex: templateIndex('symmetry'), pose: 'architecture', hint: '對齊中央軸線，保持左右垂直線平行。'};
    case 'pet': {
      const cat = labels.some(label => /cat|kitten/i.test(label.text));
      return {category, sceneName: cat ? '貓咪' : '寵物', templateIndex: templateIndex('negative-space'), pose: cat ? 'cat' : 'dog', hint: '降低鏡頭到寵物眼睛高度，朝牠看的方向保留空間。'};
    }
    case 'product': {
      const bottle = labels.some(label => /bottle|drink|cosmetic/i.test(label.text));
      return {category, sceneName: '商品', templateIndex: templateIndex('centered'), pose: bottle ? 'bottle' : 'product', hint: '商品置中並留出乾淨邊界，避免背景線條穿過主體。'};
    }
    default:
      return {category: 'general', sceneName: '一般場景', templateIndex: templateIndex('rule-of-thirds'), pose: 'full-body', hint: '先把主要拍攝物放在三分線交點，再保留視線方向的空間。'};
  }
}

export function buildLiveCompositionHint(
  plan: SceneCompositionPlan,
  personLayout: AutoSilhouetteLayout | null,
) {
  if (!personLayout || plan.category !== 'person') {
    return `偵測到${plan.sceneName}：${plan.hint}`;
  }

  const target = compositionTemplates[plan.templateIndex].silhouette;
  const currentX = personLayout.x;
  const deltaX = target.x - currentX;
  const selectedPose = poseCatalog.find(item => item.id === plan.pose);
  const targetHeight = selectedPose?.height ?? target.height;

  if (Math.abs(deltaX) > .07) {
    return deltaX > 0 ? '人物往右一點' : '人物往左一點';
  }
  if (personLayout.height > targetHeight * 1.22) {
    return '往後退一點，讓人物完整入鏡';
  }
  if (personLayout.height < targetHeight * .72) {
    return '靠近一點，人物會更清楚';
  }
  return `偵測到${plan.sceneName}，位置很好，現在可以拍`;
}
