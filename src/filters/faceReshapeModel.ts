import type {FaceRegion, FaceRetouchSettings, ManualWarpStroke, RetouchPoint} from './index';

export const MAX_RESHAPE_FACES = 8;
export type FaceReshapeUniformData = Record<string, number | number[][]>;

const finite = (value: number) => Number.isFinite(value) ? value : 0;
const clamp01 = (value: number) => Math.max(0, Math.min(1, finite(value)));
const empty = () => [0, 0, 0, 0];
const rectUniform = (region: FaceRegion) => [finite(region.x), finite(region.y), Math.max(0, finite(region.width)), Math.max(0, finite(region.height))];
const featureUniform = (region?: FaceRegion) => region ? [finite(region.x) + Math.max(0, finite(region.width)) / 2, finite(region.y) + Math.max(0, finite(region.height)) / 2, Math.max(0, finite(region.width)) * .72, Math.max(0, finite(region.height)) * .82] : empty();

export function buildFaceReshapeUniforms(faces: FaceRetouchSettings[], pixelScale = 1): FaceReshapeUniformData {
  const withAmounts = faces.map(face => ({face, amounts: [clamp01(face.slimFace), clamp01(face.chin), clamp01(face.largeEyes), clamp01(face.smallNose)]}));
  const active = withAmounts.filter(item => item.amounts.some(amount => amount > 0)).slice(0, MAX_RESHAPE_FACES);
  const pad = (values: number[][]) => [...values, ...Array.from({length: MAX_RESHAPE_FACES - values.length}, empty)];
  return {
    pixelScale: Math.max(1, finite(pixelScale)),
    faceCount: active.length,
    faceRects: pad(active.map(item => rectUniform(item.face.region))),
    leftEyes: pad(active.map(item => featureUniform(item.face.eyes[0]))),
    rightEyes: pad(active.map(item => featureUniform(item.face.eyes[1]))),
    noses: pad(active.map(item => featureUniform(item.face.nose))),
    reshapeAmounts: pad(active.map(item => item.amounts)),
  };
}

const smoothstep = (edge0: number, edge1: number, value: number) => {
  const amount = Math.max(0, Math.min(1, (value - edge0) / Math.max(.000001, edge1 - edge0)));
  return amount * amount * (3 - 2 * amount);
};

const ellipseFalloff = (point: RetouchPoint, center: RetouchPoint, radius: RetouchPoint) => {
  const dx = (point.x - center.x) / Math.max(1, radius.x);
  const dy = (point.y - center.y) / Math.max(1, radius.y);
  return 1 - smoothstep(.05, 1, Math.hypot(dx, dy));
};

/** Mirrors the RuntimeShader's inverse lookup so a touch on the deformed
 * preview is stored at the source pixel that is actually visible there. */
export function mapOutputPointToReshapeSource(point: RetouchPoint, faces: FaceRetouchSettings[], warpStrokes: ManualWarpStroke[]): RetouchPoint {
  let mapped = {...point};
  const uniforms = buildFaceReshapeUniforms(faces);
  const count = Number(uniforms.faceCount);
  const faceRects = uniforms.faceRects as number[][];
  const leftEyes = uniforms.leftEyes as number[][];
  const rightEyes = uniforms.rightEyes as number[][];
  const noses = uniforms.noses as number[][];
  const amounts = uniforms.reshapeAmounts as number[][];
  const feature = (values: number[], amount: number, enlarge: boolean) => {
    if (amount <= 0 || values[2] <= 0 || values[3] <= 0) return;
    const center = {x: values[0], y: values[1]};
    const influence = ellipseFalloff(mapped, center, {x: values[2], y: values[3]});
    const factor = enlarge ? 1 - amount * .18 * influence : 1 + amount * .16 * influence;
    mapped = {x: center.x + (mapped.x - center.x) * factor, y: center.y + (mapped.y - center.y) * factor};
  };
  for (let index = 0; index < count; index++) {
    const rect = faceRects[index];
    if (rect[2] <= 0 || rect[3] <= 0) continue;
    const amount = amounts[index];
    const center = {x: rect[0] + rect[2] * .5, y: rect[1] + rect[3] * .52};
    const local = {x: (mapped.x - rect[0]) / rect[2], y: (mapped.y - rect[1]) / rect[3]};
    const influence = ellipseFalloff(mapped, center, {x: rect[2] * .54, y: rect[3] * .52});
    const cheekBand = smoothstep(.12, .34, local.y) * (1 - smoothstep(.88, 1.02, local.y));
    const jawBand = smoothstep(.08, .48, Math.abs(local.x - .5));
    mapped.x += (mapped.x - center.x) * amount[0] * .16 * influence * cheekBand * jawBand;
    const chinBand = smoothstep(.58, .86, local.y) * (1 - smoothstep(.96, 1.08, local.y));
    const chinCenter = 1 - smoothstep(.12, .48, Math.abs(local.x - .5));
    mapped.y -= rect[3] * amount[1] * .085 * chinBand * chinCenter;
    feature(leftEyes[index], amount[2], true);
    feature(rightEyes[index], amount[2], true);
    feature(noses[index], amount[3], false);
  }
  for (const stroke of warpStrokes) {
    const center = stroke.tool === 'slimFace' || stroke.tool === 'chin'
      ? {x: stroke.x + stroke.dx * .5 * stroke.strength, y: stroke.y + stroke.dy * .5 * stroke.strength}
      : {x: stroke.x, y: stroke.y};
    const influence = 1 - smoothstep(.05, 1, Math.hypot(mapped.x - center.x, mapped.y - center.y) / Math.max(stroke.radius, 1));
    if (stroke.tool === 'slimFace' || stroke.tool === 'chin') {
      mapped.x -= stroke.dx * stroke.strength * influence;
      mapped.y -= stroke.dy * stroke.strength * influence;
    } else {
      const factor = stroke.tool === 'largeEyes' ? 1 - stroke.strength * .22 * influence : 1 + stroke.strength * .18 * influence;
      mapped = {x: center.x + (mapped.x - center.x) * factor, y: center.y + (mapped.y - center.y) * factor};
    }
  }
  return mapped;
}
