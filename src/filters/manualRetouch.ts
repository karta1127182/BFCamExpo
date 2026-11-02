import type {HealSpot, ManualBrushStroke, ManualWarpStroke, RetouchPoint} from './index';

export const MAX_MANUAL_WARPS = 48;

export function batchManualWarps(strokes: ManualWarpStroke[], batchSize = MAX_MANUAL_WARPS) {
  const safeBatchSize = Math.max(1, Math.floor(Number.isFinite(batchSize) ? batchSize : MAX_MANUAL_WARPS));
  const batches: ManualWarpStroke[][] = [];
  for (let index = 0; index < strokes.length; index += safeBatchSize) batches.push(strokes.slice(index, index + safeBatchSize));
  return batches;
}

export const distance = (a: RetouchPoint, b: RetouchPoint) => Math.hypot(a.x - b.x, a.y - b.y);

// Several translucent passes make the edge fade without changing the tool's
// strength in the middle. Keep these passes identical in preview and export.
export const BRUSH_FEATHER_LAYERS = [
  {radius: 1, opacity: .14},
  {radius: .78, opacity: .25},
  {radius: .55, opacity: .55},
] as const;

// The center needs near-complete coverage to replace a blemish rather than
// merely tint it; the outer passes blend the sampled skin into its neighbor.
export function healBlendLayers(feather: number, strength: number, steps = 10) {
  const amount = Math.max(0, Math.min(1, Number.isFinite(feather) ? feather : 1));
  const targetStrength = Math.max(0, Math.min(1, Number.isFinite(strength) ? strength : 1));
  const count = Math.max(2, Math.min(20, Math.round(Number.isFinite(steps) ? steps : 10)));
  if (amount <= .001) return [{radius: 1, opacity: targetStrength}];
  const coreRadius = 1 - amount * .68;
  let compositeOpacity = 0;
  return Array.from({length: count}, (_, index) => {
    const progress = index / (count - 1);
    const smooth = progress * progress * (3 - 2 * progress);
    const desiredOpacity = targetStrength * (.025 + .975 * smooth);
    const opacity = Math.max(0, Math.min(1, (desiredOpacity - compositeOpacity) / Math.max(1e-6, 1 - compositeOpacity)));
    compositeOpacity = 1 - (1 - compositeOpacity) * (1 - opacity);
    return {radius: 1 - (1 - coreRadius) * progress, opacity};
  });
}

export function featherLayerOpacity(opacity: number, layerIndex: number, layerCount: number, feather: number) {
  const amount = Math.max(0, Math.min(1, Number.isFinite(feather) ? feather : 1));
  return layerIndex === layerCount - 1 ? opacity : opacity * amount;
}

export const smoothingBlurRadius = (imageWidth: number, strength: number) => Math.max(1, imageWidth * .004 * Math.max(0, Math.min(1, strength)));

export function addBrushDabs(path: {addCircle(x: number, y: number, radius: number): void}, points: RetouchPoint[], radius: number, scale = 1, offsetX = 0, offsetY = 0) {
  const dabRadius = Math.max(.5, radius * scale);
  const spacing = Math.max(.5, dabRadius * .32);
  points.forEach((point, index) => {
    const previous = points[index - 1];
    if (previous) {
      const length = distance(previous, point) * scale;
      const steps = Math.ceil(length / spacing);
      for (let step = 1; step < steps; step++) {
        const ratio = step / steps;
        path.addCircle(offsetX + (previous.x + (point.x - previous.x) * ratio) * scale, offsetY + (previous.y + (point.y - previous.y) * ratio) * scale, dabRadius);
      }
    }
    path.addCircle(offsetX + point.x * scale, offsetY + point.y * scale, dabRadius);
  });
}

// PanResponder's release location can refer to a different native target.
// Use the accumulated screen translation, not release locationX/locationY.
export function warpEndFromDrag(start: RetouchPoint, dx: number, dy: number, scale: number, zoom: number, rotation: number, mirrored: boolean): RetouchPoint {
  const divisor = Math.max(.0001, scale * zoom);
  const angle = -rotation * Math.PI / 180;
  const x = (dx * Math.cos(angle) - dy * Math.sin(angle)) / divisor;
  const y = (dx * Math.sin(angle) + dy * Math.cos(angle)) / divisor;
  return {x: start.x + (mirrored ? -x : x), y: start.y + y};
}

export function appendBrushPoint(stroke: ManualBrushStroke, point: RetouchPoint) {
  const previous = stroke.points[stroke.points.length - 1];
  if (previous && distance(previous, point) < Math.max(1, stroke.radius * .22)) return stroke;
  return {...stroke, points: [...stroke.points, point]};
}

export function cancelDraftBrushForTouches(stroke: ManualBrushStroke | null, touchCount: number) {
  return touchCount >= 2 ? null : stroke;
}

export function commitDraftBrush(strokes: ManualBrushStroke[], draft: ManualBrushStroke | null) {
  return draft ? [...strokes, draft] : strokes;
}

export function eraseManualRetouchAt(input: {brushStrokes: ManualBrushStroke[]; healSpots: HealSpot[]; warpStrokes: ManualWarpStroke[]}, point: RetouchPoint, radius: number) {
  const safeRadius = Math.max(1, Number.isFinite(radius) ? radius : 1);
  const brushStrokes = input.brushStrokes.flatMap(stroke => {
    const runs: ManualBrushStroke[] = [];
    let points: RetouchPoint[] = [];
    const flush = () => {if (points.length) runs.push({...stroke, points}); points = [];};
    for (const sample of stroke.points) {
      if (distance(sample, point) <= safeRadius + stroke.radius * .45) flush();
      else points.push(sample);
    }
    flush();
    return runs;
  });
  return {
    brushStrokes,
    healSpots: input.healSpots.filter(spot => distance(spot, point) > safeRadius + spot.radius * .45),
    warpStrokes: input.warpStrokes.filter(stroke => distance(stroke, point) > safeRadius + stroke.radius * .35),
  };
}

export function makeWarpStroke(tool: ManualWarpStroke['tool'], start: RetouchPoint, end: RetouchPoint, radius: number, strength: number): ManualWarpStroke {
  const safeRadius = Math.max(1, Number.isFinite(radius) ? radius : 1);
  const amount = Math.max(0, Math.min(1, Number.isFinite(strength) ? strength : 0));
  if (tool === 'largeEyes' || tool === 'smallNose') return {tool, x: start.x, y: start.y, dx: 0, dy: 0, radius: safeRadius, strength: amount};
  const maxShift = safeRadius * .65;
  const dx = Math.max(-maxShift, Math.min(maxShift, end.x - start.x));
  const dy = Math.max(-maxShift, Math.min(maxShift, end.y - start.y));
  return {tool, x: start.x, y: start.y, dx, dy, radius: safeRadius, strength: amount};
}

export function manualWarpUniforms(strokes: ManualWarpStroke[]) {
  // A single shader pass has a fixed uniform capacity. Longer edit histories
  // are split into passes by batchManualWarps instead of being discarded.
  const active = strokes.slice(0, MAX_MANUAL_WARPS);
  const pad = (values: number[][]) => [...values, ...Array.from({length: MAX_MANUAL_WARPS - values.length}, () => [0, 0, 0, 0])];
  const toolCode = (tool: ManualWarpStroke['tool']) => tool === 'slimFace' ? 1 : tool === 'chin' ? 2 : tool === 'largeEyes' ? 3 : 4;
  return {
    manualWarpCount: active.length,
    manualWarpPoints: pad(active.map(stroke => [stroke.x, stroke.y, stroke.radius, toolCode(stroke.tool)])),
    manualWarpVectors: pad(active.map(stroke => [stroke.dx, stroke.dy, stroke.strength, 0])),
  };
}
