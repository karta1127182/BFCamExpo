import type {NormalizedFaceBounds} from './compositionRecommender';
import type {SceneRecommendation, SmartScene} from './sceneDetection';
import type {CompositionTemplate} from '../types/composition';
import {scoreFaceComposition} from './compositionScore';

const clamp = (value: number) => Math.max(0, Math.min(1, value));

export type LiveCompositionAssessment = {
  status: 'searching' | 'adjust' | 'ready';
  hint: string;
  score: number;
};

export type SmartSubject = SmartScene | 'person';

/** Smart composition always needs a visible guide, even before scene analysis
 * has selected a more suitable template. */
export function shouldShowCompositionGuides(manualGuideVisible: boolean, smartCompositionActive: boolean) {
  return manualGuideVisible || smartCompositionActive;
}

/** Prefer reliable face evidence, but do not let a weak pose-shaped false
 * positive force food and landscape photos into portrait guidance. */
export function resolveSmartSubject(hasFaces: boolean, hasPose: boolean, scene: SceneRecommendation | null): SmartSubject {
  if (hasFaces) return 'person';
  if (scene && scene.scene !== 'unknown' && (!hasPose || scene.confidence >= .65)) return scene.scene;
  if (hasPose) return 'person';
  return 'unknown';
}

export function stabilizeFaceHistory(
  history: NormalizedFaceBounds[][],
): NormalizedFaceBounds[] | null {
  if (history.length < 3) return null;
  const latest = history.slice(-3);
  const counts = latest.map(faces => faces.length);
  const stableCount = counts.find(count => counts.filter(value => value === count).length >= 2);
  if (stableCount === undefined) return null;
  const matching = latest.filter(faces => faces.length === stableCount).slice(-2);
  if (!matching.length || stableCount === 0) return [];
  const anchors = matching[matching.length - 1];
  const previous = matching.length > 1 ? matching[0] : anchors;
  const unused = new Set(previous.map((_, index) => index));

  return anchors.map(anchor => {
    const anchorCenter = {x: anchor.x + anchor.width / 2, y: anchor.y + anchor.height / 2};
    let nearest = -1;
    let nearestDistance = Number.POSITIVE_INFINITY;
    unused.forEach(index => {
      const candidate = previous[index];
      const distance = Math.hypot(candidate.x + candidate.width / 2 - anchorCenter.x, candidate.y + candidate.height / 2 - anchorCenter.y);
      if (distance < nearestDistance) {nearest = index; nearestDistance = distance;}
    });
    if (nearest >= 0) unused.delete(nearest);
    const faces = nearest >= 0 ? [previous[nearest], anchor] : [anchor];
    return {
      x: clamp(faces.reduce((sum, face) => sum + face.x, 0) / faces.length),
      y: clamp(faces.reduce((sum, face) => sum + face.y, 0) / faces.length),
      width: clamp(faces.reduce((sum, face) => sum + face.width, 0) / faces.length),
      height: clamp(faces.reduce((sum, face) => sum + face.height, 0) / faces.length),
    };
  });
}

export function assessLiveComposition(faces: NormalizedFaceBounds[], template?: CompositionTemplate): LiveCompositionAssessment {
  if (!faces.length) return {status: 'searching', hint: '請將人物移入畫面，並讓臉部清楚可見。', score: 0};
  if (faces.length > 1) {
    const left = Math.min(...faces.map(face => face.x));
    const right = Math.max(...faces.map(face => face.x + face.width));
    const top = Math.min(...faces.map(face => face.y));
    const bottom = Math.max(...faces.map(face => face.y + face.height));
    if (left < 0.05 || right > 0.95) return {status: 'adjust', hint: '有人太靠近畫面邊緣，請稍微靠攏。', score: 55};
    if (top < 0.035 || bottom > 0.96) return {status: 'adjust', hint: '人物靠近上下邊緣，請多保留一點空間。', score: 65};
    return {status: 'ready', hint: `已穩定偵測 ${faces.length} 人，請保持站位。`, score: 100};
  }

  if (template) {
    const composition = scoreFaceComposition(faces, template);
    if (composition) return {status: composition.total >= 80 ? 'ready' : 'adjust', hint: composition.hint, score: composition.total};
  }

  const face = faces[0];
  const centerX = face.x + face.width / 2;
  const top = face.y;
  const area = face.width * face.height;
  if (top < 0.045) return {status: 'adjust', hint: '頭頂空間不足，請稍微降低手機。', score: 55};
  if (centerX < 0.27) return {status: 'adjust', hint: '人物偏左，請將手機稍微向左移。', score: 60};
  if (centerX > 0.73) return {status: 'adjust', hint: '人物偏右，請將手機稍微向右移。', score: 60};
  if (area < 0.018) return {status: 'adjust', hint: '人物較遠，請稍微靠近或放大。', score: 65};
  if (area > 0.16) return {status: 'adjust', hint: '人物太近，請稍微退後。', score: 65};
  return {status: 'ready', hint: '構圖穩定，可以拍攝。', score: 100};
}

export function getLiveCompositionHint(faces: NormalizedFaceBounds[]): string {
  return assessLiveComposition(faces).hint;
}
