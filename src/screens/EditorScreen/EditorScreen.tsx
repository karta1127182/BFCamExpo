import {Alert, Pressable, Text, View} from '../../i18n/components';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, AppState, BackHandler, Modal, PanResponder, ScrollView, StyleSheet, useWindowDimensions} from 'react-native';
import {Canvas, Circle, ColorMatrix, FillType, Group, Image as SkiaImage, Line, Paint, RoundedRect, RuntimeShader, Skia, useImage} from '@shopify/react-native-skia';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Crop, EllipsisVertical, Redo2, SlidersHorizontal, Sparkles, Undo2, WandSparkles, type LucideIcon} from 'lucide-react-native';
import {detectFaces} from '../../utils/faceDetection';
import {editMatrix, filterMatrix, filters, fitAspectWithin, identity, initialAdjustments, initialGeometry, initialRetouch, localizedBrightnessMatrix, localizedRosyMatrix, positionedCropRect, repositionCropFromDisplayDrag, straightenCoverScale, type CropAspect, type ExportOptions, type FaceRegion, type ManualBrushStroke, type ManualBrushTool, type ManualWarpStroke, type ManualWarpTool, type PhotoAdjustments, type PhotoGeometry, type RetouchPoint, type RetouchSettings, type SkinMask} from '../../filters';
import {faceReshapeEffect, faceReshapeUniformBatches} from '../../filters/faceReshape';
import {mapOutputPointToReshapeSource} from '../../filters/faceReshapeModel';
import {addBrushDabs, appendBrushPoint, BRUSH_FEATHER_LAYERS, cancelDraftBrushForTouches, commitDraftBrush, eraseManualRetouchAt, featherLayerOpacity, healBlendLayers, makeWarpStroke, MAX_MANUAL_WARPS, smoothingBlurRadius} from '../../filters/manualRetouch';
import {skinSmoothingEffect, skinSmoothingUniforms} from '../../filters/skinSmoothing';
import {colors, radii} from '../../theme';
import {appendEditorHistory, clampEditorPan, clampEditorZoom, zoomFromPinch} from '../../utils/editorViewport';
import {invertPerspectiveMatrix, perspectiveMatrix, projectPerspectivePoint} from '../../utils/perspective';
import {saveEditorDraft, type EditorDraft, type EditorEditState, type EditorFaceValues} from '../../store/editorDraft';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {oneTapBeautyValues} from '../../utils/oneTapBeauty';

const FAVORITE_FILTERS_KEY = '@bfcam/favorite-filters/v1';
const RECENT_FILTERS_KEY = '@bfcam/recent-filters/v1';

type Props = {
  photoId: string;
  usedSmartComposition: boolean;
  requirePremiumAccess: (photoId?: string) => boolean;
  path: string;
  previewPath?: string;
  sourceWidth?: number;
  sourceHeight?: number;
  saving: boolean;
  sharing: boolean;
  exportProgress: number;
  saveLabel: string;
  initialFilterIndex: number;
  initialFilterStrength: number;
  initialDraft?: EditorDraft | null;
  onCancel: () => void;
  onSave: (matrix: number[], geometry: PhotoGeometry, retouch: RetouchSettings, options: ExportOptions) => void;
  onShare: (matrix: number[], geometry: PhotoGeometry, retouch: RetouchSettings, options: ExportOptions) => void;
  onCancelExport: () => void;
};

type AdjustmentKey = keyof PhotoAdjustments;
type FaceRetouchValues = EditorFaceValues;
type EditState = EditorEditState;
type RetouchTool = 'smooth' | 'whiten' | 'rosy' | 'brightEyes' | 'teeth' | 'darkCircle' | 'slimFace' | 'chin' | 'largeEyes' | 'smallNose' | 'heal' | 'eraser';
type RetouchCategory = '膚質' | '五官' | '塑形' | '修復';
type RetouchContourKey = 'FACE' | 'LEFT_EYE' | 'RIGHT_EYE' | 'LEFT_EYEBROW_TOP' | 'LEFT_EYEBROW_BOTTOM' | 'RIGHT_EYEBROW_TOP' | 'RIGHT_EYEBROW_BOTTOM' | 'UPPER_LIP_TOP' | 'UPPER_LIP_BOTTOM' | 'LOWER_LIP_TOP' | 'LOWER_LIP_BOTTOM' | 'NOSE_BRIDGE' | 'NOSE_BOTTOM';
type RetouchFace = {bounds: FaceRegion; eyes: Array<{x: number; y: number}>; contours: Partial<Record<RetouchContourKey, Array<{x: number; y: number}>>>; hasLandmarks: boolean; hasContours: boolean};
const adjustmentLabels: Record<AdjustmentKey, string> = {exposure: '曝光', contrast: '對比', saturation: '飽和', temperature: '色溫', highlights: '高光', shadows: '陰影', fade: '褪色'};
const combineContour = (top?: Array<{x: number; y: number}>, bottom?: Array<{x: number; y: number}>) => top?.length && bottom?.length ? [...top, ...[...bottom].reverse()] : [];
const skinMaskForFace = (face?: RetouchFace): SkinMask | null => {
  const outer = face?.contours.FACE;
  if (!outer?.length) return null;
  const exclusions = [face?.contours.LEFT_EYE ?? [], face?.contours.RIGHT_EYE ?? [], combineContour(face?.contours.LEFT_EYEBROW_TOP, face?.contours.LEFT_EYEBROW_BOTTOM), combineContour(face?.contours.RIGHT_EYEBROW_TOP, face?.contours.RIGHT_EYEBROW_BOTTOM), combineContour(face?.contours.UPPER_LIP_TOP, face?.contours.LOWER_LIP_BOTTOM)].filter(points => points.length >= 3);
  return {outer, exclusions};
};
const boundsForPoints = (points: Array<{x: number; y: number}>): FaceRegion | undefined => {
  if (points.length < 3) return undefined;
  const xs = points.map(point => point.x); const ys = points.map(point => point.y);
  const x = Math.min(...xs); const y = Math.min(...ys);
  return {x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y};
};

function ReshapeLayerStack({uniforms, children}: {uniforms: ReturnType<typeof faceReshapeUniformBatches>; children: React.ReactNode}) {
  const effect = faceReshapeEffect;
  if (!effect) return <>{children}</>;
  return <>{uniforms.reduceRight<React.ReactNode>((content, values, index) => Number(values.faceCount) > 0 || Number(values.manualWarpCount) > 0 ? <Group key={`reshape-pass-${index}`} layer={<Paint><RuntimeShader source={effect} uniforms={values} /></Paint>}>{content}</Group> : content, children)}</>;
}

export function EditorScreen({photoId, usedSmartComposition, requirePremiumAccess, path, previewPath, sourceWidth, sourceHeight, saving, sharing, exportProgress, saveLabel, initialFilterIndex, initialFilterStrength, initialDraft, onCancel, onSave, onShare, onCancelExport}: Props) {
  const insets = useSafeAreaInsets();
  const {width, height} = useWindowDimensions();
  const image = useImage(`file://${previewPath ?? path}`);
  const sourceImageWidth = sourceWidth ?? image?.width() ?? 0;
  const sourceImageHeight = sourceHeight ?? image?.height() ?? 0;
  const initialState = useMemo<EditState>(() => initialDraft?.path === path ? initialDraft.edit : ({filterIndex: initialFilterIndex, strength: initialFilterStrength, adjustments: initialAdjustments, geometry: initialGeometry, oneTapEnabled: false, beautyIntensity: 1, feather: 1, retouchByFace: {}, healSpots: [], brushStrokes: [], warpStrokes: []}), [initialDraft, initialFilterIndex, initialFilterStrength, path]);
  const [edit, setEdit] = useState(initialState);
  const [undoStack, setUndoStack] = useState<EditState[]>([]);
  const [redoStack, setRedoStack] = useState<EditState[]>([]);
  const [toolsExpanded, setToolsExpanded] = useState(true);
  const discardPromptOpen = useRef(false);
  const [section, setSection] = useState<'filters' | 'retouch' | 'adjust' | 'crop'>('filters');
  const [faceAnalysis, setFaceAnalysis] = useState<'detecting' | 'ready' | 'empty' | 'error'>('detecting');
  const [retouchFaces, setRetouchFaces] = useState<RetouchFace[]>([]);
  const [selectedFaceIndex, setSelectedFaceIndex] = useState(0);
  const [beautyScope, setBeautyScope] = useState<'all' | 'selected'>('all');
  const [retouchTool, setRetouchTool] = useState<RetouchTool>('smooth');
  const [retouchCategory, setRetouchCategory] = useState<RetouchCategory>('膚質');
  const [healSource, setHealSource] = useState<RetouchPoint | null>(null);
  const [pickingHealSource, setPickingHealSource] = useState(true);
  const [healBrushSize, setHealBrushSize] = useState(.028);
  const [manualBrushSize, setManualBrushSize] = useState(.035);
  const [manualStrength, setManualStrength] = useState(.8);
  const [manualBarWidth, setManualBarWidth] = useState(1);
  const [beautyBarWidth, setBeautyBarWidth] = useState(1);
  const [featherBarWidth, setFeatherBarWidth] = useState(1);
  const [brushSizeBarWidth, setBrushSizeBarWidth] = useState(1);
  const [editZoom, setEditZoom] = useState(1);
  const [editPan, setEditPan] = useState({x: 0, y: 0});
  const editZoomRef = useRef(1); const editPanRef = useRef(editPan);
  editZoomRef.current = editZoom; editPanRef.current = editPan;
  const dragPanStart = useRef(editPan);
  const pinchStart = useRef({distance: 0, scale: 1, centerX: 0, centerY: 0, panX: 0, panY: 0});
  const cropGestureStart = useRef({geometry: initialGeometry, distance: 0});
  const strokeStart = useRef<RetouchPoint | null>(null);
  const draftWarpRef = useRef<ManualWarpStroke | null>(null);
  const [draftWarp, setDraftWarp] = useState<ManualWarpStroke | null>(null);
  const draftBrushRef = useRef<ManualBrushStroke | null>(null);
  const [draftBrush, setDraftBrush] = useState<ManualBrushStroke | null>(null);
  const [brushCursor, setBrushCursor] = useState<RetouchPoint | null>(null);
  const draftErasePointsRef = useRef<RetouchPoint[]>([]);
  const healGestureMoved = useRef(false);
  const [category, setCategory] = useState('全部');
  const [favoriteFilterNames, setFavoriteFilterNames] = useState<string[]>([]);
  const [recentFilterNames, setRecentFilterNames] = useState<string[]>([]);
  const [strengthBarWidth, setStrengthBarWidth] = useState(1);
  const [adjustmentBarWidths, setAdjustmentBarWidths] = useState<Partial<Record<AdjustmentKey, number>>>({});
  const [cropBarWidths, setCropBarWidths] = useState<Partial<Record<'cropZoom' | 'cropOffsetX' | 'cropOffsetY' | 'straighten' | 'perspectiveVertical' | 'perspectiveHorizontal', number>>>({});
  const [comparing, setComparing] = useState(false);
  const [splitCompare, setSplitCompare] = useState(false);
  const [splitPosition, setSplitPosition] = useState(.5);
  const [splitBarWidth, setSplitBarWidth] = useState(1);
  const [showMore, setShowMore] = useState(false);
  const initialExportQuality = initialDraft?.path === path ? initialDraft.exportQuality : 95;
  const initialExportMaxDimension = initialDraft?.path === path ? initialDraft.exportMaxDimension : null;
  const [exportQuality, setExportQuality] = useState<ExportOptions['quality']>(initialExportQuality);
  const [exportMaxDimension, setExportMaxDimension] = useState<ExportOptions['maxDimension']>(initialExportMaxDimension);
  const initialPreserveMetadata = initialDraft?.path === path ? initialDraft.preserveMetadata : false;
  const initialIncludeLocation = initialDraft?.path === path ? initialDraft.includeLocation : false;
  const [preserveMetadata, setPreserveMetadata] = useState(initialPreserveMetadata);
  const [includeLocation, setIncludeLocation] = useState(initialIncludeLocation);
  const retouchSheetSnaps = useMemo(() => [112, Math.min(330, Math.max(230, height * .36)), Math.min(540, Math.max(340, height - insets.top - insets.bottom - 150))], [height, insets.bottom, insets.top]);
  const [retouchSheetHeight, setRetouchSheetHeight] = useState(retouchSheetSnaps[1]);
  const retouchSheetHeightRef = useRef(retouchSheetHeight);
  const retouchSheetDragStart = useRef(retouchSheetHeight);
  retouchSheetHeightRef.current = retouchSheetHeight;
  const retouchSheetPan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 3,
    onPanResponderGrant: () => {retouchSheetDragStart.current = retouchSheetHeightRef.current;},
    onPanResponderMove: (_, gesture) => setRetouchSheetHeight(Math.max(retouchSheetSnaps[0], Math.min(retouchSheetSnaps[2], retouchSheetDragStart.current - gesture.dy))),
    onPanResponderRelease: (_, gesture) => {
      const projected = retouchSheetHeightRef.current - gesture.vy * 70;
      setRetouchSheetHeight(retouchSheetSnaps.reduce((nearest, snap) => Math.abs(snap - projected) < Math.abs(nearest - projected) ? snap : nearest));
    },
    onPanResponderTerminate: () => setRetouchSheetHeight(retouchSheetSnaps.reduce((nearest, snap) => Math.abs(snap - retouchSheetHeightRef.current) < Math.abs(nearest - retouchSheetHeightRef.current) ? snap : nearest)),
  }), [retouchSheetSnaps]);
  const categories = useMemo(() => ['全部', '收藏', '最近', ...Array.from(new Set(filters.map(filter => filter.category)))], []);
  const visibleFilters = category === '全部' ? filters : category === '收藏' ? favoriteFilterNames.map(name => filters.find(filter => filter.name === name)).filter((filter): filter is typeof filters[number] => Boolean(filter)) : category === '最近' ? recentFilterNames.map(name => filters.find(filter => filter.name === name)).filter((filter): filter is typeof filters[number] => Boolean(filter)) : filters.filter(filter => filter.category === category);
  useEffect(() => {
    Promise.all([AsyncStorage.getItem(FAVORITE_FILTERS_KEY), AsyncStorage.getItem(RECENT_FILTERS_KEY)]).then(([favorites, recent]) => {
      try {if (favorites) setFavoriteFilterNames(JSON.parse(favorites));} catch {}
      try {if (recent) setRecentFilterNames(JSON.parse(recent));} catch {}
    }).catch(() => undefined);
  }, []);
  useEffect(() => {if (editZoom <= 1) setEditPan({x: 0, y: 0});}, [editZoom]);
  const {filterIndex, strength, adjustments, geometry} = edit;
  const matrix = useMemo(() => editMatrix(filterIndex, strength, adjustments), [adjustments, filterIndex, strength]);
  const retouchActive = toolsExpanded && section === 'retouch';
  const previewHeight = !toolsExpanded
    ? Math.max(190, height - insets.top - insets.bottom - 230)
    : section === 'retouch'
    ? Math.max(96, height - insets.top - insets.bottom - 184 - retouchSheetHeight)
    : Math.max(190, height - 370 - insets.top - insets.bottom);
  const sourceCropRect = useMemo(() => image && sourceImageWidth > 0 && sourceImageHeight > 0 ? positionedCropRect(sourceImageWidth, sourceImageHeight, geometry.cropAspect, geometry.rotation, geometry.cropZoom, geometry.cropOffsetX, geometry.cropOffsetY) : null, [geometry.cropAspect, geometry.cropOffsetX, geometry.cropOffsetY, geometry.cropZoom, geometry.rotation, image, sourceImageHeight, sourceImageWidth]);
  const sourceCropWidth = sourceCropRect ? sourceCropRect.endX - sourceCropRect.startX : Math.max(1, width);
  const sourceCropHeight = sourceCropRect ? sourceCropRect.endY - sourceCropRect.startY : Math.max(1, previewHeight);
  const displayedCropAspect = geometry.rotation % 180 === 0 ? sourceCropWidth / sourceCropHeight : sourceCropHeight / sourceCropWidth;
  const viewportWidth = Math.max(1, width - insets.left - insets.right);
  const cropPreview = fitAspectWithin(Math.max(0, viewportWidth - 20), Math.max(0, previewHeight - 12), displayedCropAspect);
  const previewCanvasWidth = geometry.rotation % 180 === 0 ? cropPreview.width : cropPreview.height;
  const previewCanvasHeight = geometry.rotation % 180 === 0 ? cropPreview.height : cropPreview.width;
  useEffect(() => {
    setEditPan(current => clampEditorPan(current.x, current.y, editZoom, cropPreview.width, cropPreview.height));
  }, [cropPreview.width, cropPreview.height, editZoom]);
  const straightenScale = straightenCoverScale(previewCanvasWidth, previewCanvasHeight, geometry.straighten);
  const previewPerspectiveMatrix = useMemo(() => perspectiveMatrix(previewCanvasWidth, previewCanvasHeight, geometry.perspectiveVertical, geometry.perspectiveHorizontal), [geometry.perspectiveHorizontal, geometry.perspectiveVertical, previewCanvasHeight, previewCanvasWidth]);
  const inversePreviewPerspectiveMatrix = useMemo(() => invertPerspectiveMatrix(previewPerspectiveMatrix), [previewPerspectiveMatrix]);
  const previewMapping = useMemo(() => {
    if (!image) return null;
    if (!sourceCropRect) return null;
    const scale = previewCanvasWidth / sourceCropWidth;
    const offsetX = -sourceCropRect.startX * scale;
    const offsetY = -sourceCropRect.startY * scale;
    return {scale, offsetX, offsetY};
  }, [image, previewCanvasWidth, sourceCropRect, sourceCropWidth]);
  const previewImageRect = useMemo(() => image && previewMapping ? {x: previewMapping.offsetX, y: previewMapping.offsetY, width: sourceImageWidth * previewMapping.scale, height: sourceImageHeight * previewMapping.scale} : {x: 0, y: 0, width: previewCanvasWidth, height: previewCanvasHeight}, [image, previewCanvasHeight, previewCanvasWidth, previewMapping, sourceImageHeight, sourceImageWidth]);
  const healSpotClips = useMemo(() => previewMapping ? edit.healSpots.map(spot => {const layers = healBlendLayers(edit.feather, spot.strength); return {layers, clips: layers.map(layer => Skia.RRectXY(Skia.XYWHRect(previewMapping.offsetX + (spot.x - spot.radius * layer.radius) * previewMapping.scale, previewMapping.offsetY + (spot.y - spot.radius * layer.radius) * previewMapping.scale, spot.radius * layer.radius * 2 * previewMapping.scale, spot.radius * layer.radius * 2 * previewMapping.scale), spot.radius * layer.radius * previewMapping.scale, spot.radius * layer.radius * previewMapping.scale))};}) : [], [edit.feather, edit.healSpots, previewMapping]);
  const previewBrushStrokes = useMemo(() => {
    if (!previewMapping) return [];
    return [...edit.brushStrokes, ...(draftBrush ? [draftBrush] : [])].map(stroke => {
      const paths = BRUSH_FEATHER_LAYERS.map(layer => {
        const builder = Skia.PathBuilder.Make();
        addBrushDabs(builder, stroke.points, stroke.radius * layer.radius, previewMapping.scale, previewMapping.offsetX, previewMapping.offsetY);
        const pathValue = builder.detach();
        builder.dispose();
        return pathValue;
      });
      const effectMatrix = stroke.tool === 'rosy' ? localizedRosyMatrix(matrix, stroke.strength) : localizedBrightnessMatrix(matrix, stroke.tool === 'whitening' ? stroke.strength * .72 : stroke.tool === 'teethWhitening' ? stroke.strength * .85 : stroke.tool === 'brightEyes' ? stroke.strength * .7 : stroke.tool === 'darkCircle' ? stroke.strength : 0);
      return {stroke, paths, matrix: effectMatrix};
    });
  }, [draftBrush, edit.brushStrokes, matrix, previewMapping]);
  useEffect(() => () => previewBrushStrokes.forEach(item => item.paths.forEach(brushPath => brushPath.dispose())), [previewBrushStrokes]);
  const previewFaceEffects = useMemo(() => {
    if (!previewMapping) return [];
    const regionClip = (region: FaceRegion, radius = .5) => {const rect = Skia.XYWHRect(previewMapping.offsetX + region.x * previewMapping.scale, previewMapping.offsetY + region.y * previewMapping.scale, region.width * previewMapping.scale, region.height * previewMapping.scale); return Skia.RRectXY(rect, rect.width * radius, rect.height * radius);};
    const mapPoints = (points: Array<{x: number; y: number}>) => points.map(point => ({x: previewMapping.offsetX + point.x * previewMapping.scale, y: previewMapping.offsetY + point.y * previewMapping.scale}));
    return retouchFaces.map((face, index) => {
      const values = edit.oneTapEnabled ? edit.retouchByFace[index] ?? initialRetouch : initialRetouch;
      const mappedBounds = {x: previewMapping.offsetX + face.bounds.x * previewMapping.scale, y: previewMapping.offsetY + face.bounds.y * previewMapping.scale, width: face.bounds.width * previewMapping.scale, height: face.bounds.height * previewMapping.scale};
      const mask = skinMaskForFace(face);
      let clip: ReturnType<typeof Skia.RRectXY> | ReturnType<typeof Skia.Path.Make> = regionClip(face.bounds, .45);
      let ownedPath: ReturnType<typeof Skia.Path.Make> | null = null;
      if (mask) {const builder = Skia.PathBuilder.Make(); builder.setFillType(FillType.EvenOdd); builder.addPoly(mapPoints(mask.outer), true); mask.exclusions.forEach(points => builder.addPoly(mapPoints(points), true)); ownedPath = builder.detach(); builder.dispose(); clip = ownedPath;}
      const underEyes = face.eyes.map(eye => regionClip({x: eye.x - face.bounds.width * .13, y: eye.y + face.bounds.height * .025, width: face.bounds.width * .26, height: face.bounds.height * .105}));
      const eyes = face.eyes.map(eye => regionClip({x: eye.x - face.bounds.width * .14, y: eye.y - face.bounds.height * .075, width: face.bounds.width * .28, height: face.bounds.height * .15}));
      const mouth = boundsForPoints([...(face.contours.UPPER_LIP_TOP ?? []), ...(face.contours.LOWER_LIP_BOTTOM ?? [])]);
      return {values, clip, ownedPath, mappedBounds, underEyes, eyes, mouth: mouth ? regionClip(mouth, .48) : null, whiteningMatrix: localizedBrightnessMatrix(matrix, values.whitening * .72), rosyMatrix: localizedRosyMatrix(matrix, values.rosy), darkCircleMatrix: localizedBrightnessMatrix(matrix, values.darkCircle), brightEyesMatrix: localizedBrightnessMatrix(matrix, values.brightEyes * .7), teethMatrix: localizedBrightnessMatrix(matrix, values.teethWhitening * .85)};
    });
  }, [edit.oneTapEnabled, edit.retouchByFace, matrix, previewMapping, retouchFaces]);
  useEffect(() => () => previewFaceEffects.forEach(effect => effect.ownedPath?.dispose()), [previewFaceEffects]);
  const retouchSettings = useMemo<RetouchSettings>(() => ({healSpots: edit.healSpots, brushStrokes: edit.brushStrokes, warpStrokes: edit.warpStrokes, feather: edit.feather, faces: retouchFaces.map((face, index) => {
    const values = edit.oneTapEnabled ? edit.retouchByFace[index] ?? initialRetouch : initialRetouch;
    return {
      region: face.bounds,
      skinMask: skinMaskForFace(face) ?? undefined,
      eyes: face.eyes.map(eye => ({x: eye.x - face.bounds.width * .14, y: eye.y - face.bounds.height * .075, width: face.bounds.width * .28, height: face.bounds.height * .15})),
      nose: boundsForPoints([...(face.contours.NOSE_BRIDGE ?? []), ...(face.contours.NOSE_BOTTOM ?? [])]),
      mouth: boundsForPoints([...(face.contours.UPPER_LIP_TOP ?? []), ...(face.contours.LOWER_LIP_BOTTOM ?? [])]),
      underEyes: face.eyes.map(eye => ({x: eye.x - face.bounds.width * .13, y: eye.y + face.bounds.height * .025, width: face.bounds.width * .26, height: face.bounds.height * .105})),
      ...values,
    };
  }).filter(face => face.smoothing > 0 || face.whitening > 0 || face.rosy > 0 || face.brightEyes > 0 || face.teethWhitening > 0 || face.darkCircle > 0 || face.slimFace > 0 || face.chin > 0 || face.largeEyes > 0 || face.smallNose > 0)}), [edit.brushStrokes, edit.feather, edit.healSpots, edit.oneTapEnabled, edit.retouchByFace, edit.warpStrokes, retouchFaces]);
  const previewReshapeUniforms = useMemo(() => {
    if (!previewMapping) return faceReshapeUniformBatches([]);
    const mapRegion = (region: FaceRegion): FaceRegion => ({x: previewMapping.offsetX + region.x * previewMapping.scale, y: previewMapping.offsetY + region.y * previewMapping.scale, width: region.width * previewMapping.scale, height: region.height * previewMapping.scale});
    const mapWarp = (stroke: ManualWarpStroke): ManualWarpStroke => ({...stroke, x: previewMapping.offsetX + stroke.x * previewMapping.scale, y: previewMapping.offsetY + stroke.y * previewMapping.scale, dx: stroke.dx * previewMapping.scale, dy: stroke.dy * previewMapping.scale, radius: stroke.radius * previewMapping.scale});
    return faceReshapeUniformBatches(retouchSettings.faces.map(face => ({...face, region: mapRegion(face.region), eyes: face.eyes.map(mapRegion), nose: face.nose ? mapRegion(face.nose) : undefined, mouth: face.mouth ? mapRegion(face.mouth) : undefined, underEyes: face.underEyes.map(mapRegion)})), 1, [...retouchSettings.warpStrokes, ...(draftWarp ? [draftWarp] : [])].map(mapWarp));
  }, [draftWarp, previewMapping, retouchSettings.faces, retouchSettings.warpStrokes]);
  const previewDraftWarp = useMemo(() => !draftWarp || !previewMapping ? null : {
    x: previewMapping.offsetX + draftWarp.x * previewMapping.scale,
    y: previewMapping.offsetY + draftWarp.y * previewMapping.scale,
    endX: previewMapping.offsetX + (draftWarp.x + draftWarp.dx) * previewMapping.scale,
    endY: previewMapping.offsetY + (draftWarp.y + draftWarp.dy) * previewMapping.scale,
    radius: draftWarp.radius * previewMapping.scale,
  }, [draftWarp, previewMapping]);
  const previewBrushCursor = useMemo(() => !brushCursor || !previewMapping ? null : ({
    x: previewMapping.offsetX + brushCursor.x * previewMapping.scale,
    y: previewMapping.offsetY + brushCursor.y * previewMapping.scale,
    radius: (retouchTool === 'heal' ? healBrushSize : manualBrushSize) * sourceImageWidth * previewMapping.scale,
  }), [brushCursor, healBrushSize, manualBrushSize, previewMapping, retouchTool, sourceImageWidth]);
  const healSourcePreview = useMemo(() => {
    if (!healSource || !previewMapping || !image) return null;
    const sourceX = previewMapping.offsetX + healSource.x * previewMapping.scale;
    const sourceY = previewMapping.offsetY + healSource.y * previewMapping.scale;
    const radius = 27;
    const centerX = Math.max(radius + 5, Math.min(previewCanvasWidth - radius - 5, sourceX + (sourceX < previewCanvasWidth / 2 ? 48 : -48)));
    const centerY = Math.max(radius + 5, Math.min(previewCanvasHeight - radius - 5, sourceY - 48));
    const zoom = 2.4;
    return {sourceX, sourceY, centerX, centerY, radius, imageX: centerX - healSource.x * previewMapping.scale * zoom, imageY: centerY - healSource.y * previewMapping.scale * zoom, imageWidth: sourceImageWidth * previewMapping.scale * zoom, imageHeight: sourceImageHeight * previewMapping.scale * zoom};
  }, [healSource, image, previewCanvasHeight, previewCanvasWidth, previewMapping, sourceImageHeight, sourceImageWidth]);
  const commit = useCallback((next: EditState) => {setUndoStack(stack => appendEditorHistory(stack, edit)); setRedoStack([]); setEdit(next);}, [edit]);
  const hasUnsavedChanges = edit !== initialState || exportQuality !== initialExportQuality || exportMaxDimension !== initialExportMaxDimension || preserveMetadata !== initialPreserveMetadata || includeLocation !== initialIncludeLocation;
  useEffect(() => {
    if (!hasUnsavedChanges || saving || sharing) return;
    const timer = setTimeout(() => saveEditorDraft({version: 3, path, photoId, usedSmartComposition, edit, exportQuality, exportMaxDimension, preserveMetadata, includeLocation, updatedAt: Date.now()}).catch(() => undefined), 350);
    return () => clearTimeout(timer);
  }, [edit, exportMaxDimension, exportQuality, hasUnsavedChanges, includeLocation, path, preserveMetadata, saving, sharing]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active' && hasUnsavedChanges) void saveEditorDraft({version:3,path,photoId,usedSmartComposition,edit,exportQuality,exportMaxDimension,preserveMetadata,includeLocation,updatedAt:Date.now()}).catch(() => undefined);
    });
    return () => subscription.remove();
  }, [path, edit, exportQuality, exportMaxDimension, preserveMetadata, includeLocation, hasUnsavedChanges]);
  const submitExport = async (operation: 'save' | 'share') => {
    if (saving || sharing) return;
    try {
      await saveEditorDraft({version:3,path,photoId,usedSmartComposition,edit,exportQuality,exportMaxDimension,preserveMetadata,includeLocation,updatedAt:Date.now()});
      const options={quality:exportQuality,maxDimension:exportMaxDimension,preserveMetadata,includeLocation};
      (operation === 'save' ? onSave : onShare)(matrix,geometry,retouchSettings,options);
    } catch {Alert.alert('無法保存草稿','編輯仍保留在畫面，請釋放儲存空間後重試。');}
  };
  const requestCancel = useCallback(() => {
    if (saving || sharing || discardPromptOpen.current) return;
    if (!hasUnsavedChanges) {
      onCancel();
      return;
    }
    discardPromptOpen.current = true;
    const closePrompt = () => {discardPromptOpen.current = false;};
    Alert.alert('放棄目前修改？', '尚未儲存的修圖內容會消失。', [
      {text: '繼續編輯', style: 'cancel', onPress: closePrompt},
      {text: '放棄修改', style: 'destructive', onPress: () => {closePrompt(); onCancel();}},
    ], {onDismiss: closePrompt});
  }, [hasUnsavedChanges, onCancel, saving, sharing]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {requestCancel(); return true;});
    return () => subscription.remove();
  }, [requestCancel]);
  const changeAdjustment = (key: AdjustmentKey, amount: number) => commit({...edit, adjustments: {...adjustments, [key]: Math.max(-1, Math.min(1, Math.round((adjustments[key] + amount) * 20) / 20))}});
  const updateAdjustmentFromPosition = (key: AdjustmentKey, locationX: number) => {
    const widthValue = Math.max(1, adjustmentBarWidths[key] ?? 1);
    const value = Math.max(-1, Math.min(1, locationX / widthValue * 2 - 1));
    setEdit(current => ({...current, adjustments: {...current.adjustments, [key]: value}}));
  };
  const beginAdjustmentDrag = (key: AdjustmentKey, locationX: number) => {
    setUndoStack(stack => appendEditorHistory(stack, edit));
    setRedoStack([]);
    updateAdjustmentFromPosition(key, locationX);
  };
  const updateCropFromPosition = (key: 'cropZoom' | 'cropOffsetX' | 'cropOffsetY' | 'perspectiveVertical' | 'perspectiveHorizontal', locationX: number) => {
    const ratio = Math.max(0, Math.min(1, locationX / Math.max(1, cropBarWidths[key] ?? 1)));
    const value = key === 'cropZoom' ? 1 + ratio * 2 : ratio * 2 - 1;
    setEdit(current => ({...current, geometry: {...current.geometry, [key]: value}}));
  };
  const beginCropDrag = (key: 'cropZoom' | 'cropOffsetX' | 'cropOffsetY' | 'perspectiveVertical' | 'perspectiveHorizontal', locationX: number) => {
    setUndoStack(stack => appendEditorHistory(stack, edit));
    setRedoStack([]);
    updateCropFromPosition(key, locationX);
  };
  const cropGesture = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: event => {
      const touches = event.nativeEvent.touches;
      const distance = touches.length >= 2 ? Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY) : 0;
      cropGestureStart.current = {geometry: edit.geometry, distance};
      setUndoStack(stack => appendEditorHistory(stack, edit)); setRedoStack([]);
    },
    onPanResponderMove: (event, gesture) => {
      if (!image || !previewMapping) return;
      const touches = event.nativeEvent.touches;
      if (touches.length >= 2) {
        const distance = Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
        const start = cropGestureStart.current;
        if (start.distance > 0) setEdit(current => ({...current, geometry: {...current.geometry, cropZoom: Math.max(1, Math.min(3, start.geometry.cropZoom * distance / start.distance))}}));
        return;
      }
      const start = cropGestureStart.current.geometry;
      const offsets = repositionCropFromDisplayDrag(start, sourceImageWidth, sourceImageHeight, gesture.dx, gesture.dy, previewMapping.scale);
      setEdit(current => ({...current, geometry: {...current.geometry, ...offsets}}));
    },
  }), [edit, image, previewMapping, sourceImageHeight, sourceImageWidth]);
  const undo = () => {const previous = undoStack[undoStack.length - 1]; if (!previous) return; setUndoStack(stack => stack.slice(0, -1)); setRedoStack(stack => [edit, ...stack].slice(0, 30)); setEdit(previous);};
  const redo = () => {const next = redoStack[0]; if (!next) return; setRedoStack(stack => stack.slice(1)); setUndoStack(stack => appendEditorHistory(stack, edit)); setEdit(next);};
  const confirmReset = () => {
    setShowMore(false);
    Alert.alert('重設所有編輯？', '濾鏡、修容、調整與裁切都會回到初始狀態。', [
      {text: '取消', style: 'cancel'},
      {text: '重設', style: 'destructive', onPress: () => commit(initialState)},
    ]);
  };
  const updateStrengthFromPosition = (locationX: number) => setEdit(current => ({...current, strength: Math.max(0, Math.min(1, locationX / strengthBarWidth))}));
  const beginStrengthDrag = (locationX: number) => {
    setUndoStack(stack => appendEditorHistory(stack, edit));
    setRedoStack([]);
    updateStrengthFromPosition(locationX);
  };
  const adjustStrength = (delta: number) => commit({...edit, strength: Math.max(0, Math.min(1, Math.round((strength + delta) * 20) / 20))});
  const selectFilter = (index: number) => {
    commit({...edit, filterIndex: index});
    const next = [filters[index].name, ...recentFilterNames.filter(name => name !== filters[index].name)].slice(0, 12);
    setRecentFilterNames(next); AsyncStorage.setItem(RECENT_FILTERS_KEY, JSON.stringify(next)).catch(() => undefined);
  };
  const toggleFavoriteFilter = (name: string) => {
    const next = favoriteFilterNames.includes(name) ? favoriteFilterNames.filter(item => item !== name) : [name, ...favoriteFilterNames];
    setFavoriteFilterNames(next); AsyncStorage.setItem(FAVORITE_FILTERS_KEY, JSON.stringify(next)).catch(() => undefined);
  };
  const oneTapRetouchValues = useCallback((scope: 'all' | 'selected', targetIndex = selectedFaceIndex, intensity = edit.beautyIntensity) => retouchFaces.reduce<Record<number, FaceRetouchValues>>((values, face, index) => {
    if (scope === 'selected' && index !== targetIndex) return values;
    const base = oneTapBeautyValues('natural', {eyes: face.eyes.length === 2, mouth: Boolean(face.contours.UPPER_LIP_TOP?.length && face.contours.LOWER_LIP_BOTTOM?.length), detailedSkin: Boolean(skinMaskForFace(face))});
    values[index] = {
      ...(edit.retouchByFace[index] ?? initialRetouch),
      smoothing: Math.min(1, base.smoothing * intensity),
      whitening: Math.min(1, base.whitening * intensity),
      rosy: Math.min(1, base.rosy * intensity),
      brightEyes: Math.min(1, base.brightEyes * intensity),
      teethWhitening: Math.min(1, base.teethWhitening * intensity),
      darkCircle: Math.min(1, base.darkCircle * intensity),
    };
    return values;
  }, {}), [edit.beautyIntensity, edit.retouchByFace, retouchFaces, selectedFaceIndex]);
  const updateBeautyIntensity = (locationX: number) => {
    const intensity = Math.max(0, Math.min(1.5, locationX / Math.max(1, beautyBarWidth) * 1.5));
    setEdit(current => ({...current, beautyIntensity: intensity, retouchByFace: current.oneTapEnabled ? oneTapRetouchValues(beautyScope, selectedFaceIndex, intensity) : current.retouchByFace}));
  };
  const beginBeautyIntensity = (locationX: number) => {setUndoStack(stack => appendEditorHistory(stack, edit)); setRedoStack([]); updateBeautyIntensity(locationX);};
  const applyOneTapBeauty = () => {
    if (!edit.oneTapEnabled && !requirePremiumAccess(photoId)) return;
    if (edit.oneTapEnabled) {commit({...edit, oneTapEnabled: false}); return;}
    if (!retouchFaces.length) return;
    commit({...edit, retouchByFace: oneTapRetouchValues(beautyScope), oneTapEnabled: true});
  };
  const changeBeautyScope = (scope: 'all' | 'selected') => {
    setBeautyScope(scope);
    if (edit.oneTapEnabled) commit({...edit, retouchByFace: oneTapRetouchValues(scope)});
  };
  const selectRetouchFace = (index: number) => {
    setSelectedFaceIndex(index);
    if (edit.oneTapEnabled && beautyScope === 'selected') commit({...edit, retouchByFace: oneTapRetouchValues('selected', index)});
  };
  const selectRetouchCategory = (next: RetouchCategory) => {
    setRetouchCategory(next);
    setRetouchTool(next === '膚質' ? 'smooth' : next === '五官' ? 'brightEyes' : next === '塑形' ? 'slimFace' : 'heal');
  };
  const brushTool = (tool: RetouchTool): ManualBrushTool | null => tool === 'smooth' ? 'smoothing' : tool === 'whiten' ? 'whitening' : tool === 'rosy' ? 'rosy' : tool === 'brightEyes' ? 'brightEyes' : tool === 'teeth' ? 'teethWhitening' : tool === 'darkCircle' ? 'darkCircle' : null;
  const warpTool = (tool: RetouchTool): ManualWarpTool | null => tool === 'slimFace' || tool === 'chin' || tool === 'largeEyes' || tool === 'smallNose' ? tool : null;
  const screenToSource = useCallback((locationX: number, locationY: number): RetouchPoint | null => {
    if (!image || !previewMapping) return null;
    const screenX = (locationX - cropPreview.width / 2 - editPanRef.current.x) / (editZoomRef.current * straightenScale);
    const screenY = (locationY - cropPreview.height / 2 - editPanRef.current.y) / (editZoomRef.current * straightenScale);
    const angle = -(geometry.rotation + geometry.straighten) * Math.PI / 180;
    const localX = screenX * Math.cos(angle) - screenY * Math.sin(angle);
    const localY = screenX * Math.sin(angle) + screenY * Math.cos(angle);
    const canvasX = (geometry.mirrored ? -localX : localX) + previewCanvasWidth / 2;
    const canvasY = localY + previewCanvasHeight / 2;
    const unprojected = projectPerspectivePoint(inversePreviewPerspectiveMatrix, {x: canvasX, y: canvasY});
    const outputPoint = {x: Math.max(0, Math.min(sourceImageWidth, (unprojected.x - previewMapping.offsetX) / previewMapping.scale)), y: Math.max(0, Math.min(sourceImageHeight, (unprojected.y - previewMapping.offsetY) / previewMapping.scale))};
    const sourcePoint = mapOutputPointToReshapeSource(outputPoint, retouchSettings.faces, edit.warpStrokes);
    return {x: Math.max(0, Math.min(sourceImageWidth, sourcePoint.x)), y: Math.max(0, Math.min(sourceImageHeight, sourcePoint.y))};
  }, [cropPreview.height, cropPreview.width, edit.warpStrokes, geometry.mirrored, geometry.rotation, geometry.straighten, image, inversePreviewPerspectiveMatrix, previewCanvasHeight, previewCanvasWidth, previewMapping, retouchSettings.faces, sourceImageHeight, sourceImageWidth, straightenScale]);
  const healGesture = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: event => {
      healGestureMoved.current = false;
      pinchStart.current.distance = 0;
      strokeStart.current = null;
      const pan = editPanRef.current;
      dragPanStart.current = pan;
      draftBrushRef.current = null; setDraftBrush(null); setBrushCursor(null); draftWarpRef.current = null; setDraftWarp(null); draftErasePointsRef.current = [];
      const touches = event.nativeEvent.touches;
      if (touches.length >= 2) {const dx = touches[0].pageX - touches[1].pageX; const dy = touches[0].pageY - touches[1].pageY; pinchStart.current = {distance: Math.hypot(dx, dy), scale: editZoomRef.current, centerX: (touches[0].pageX + touches[1].pageX) / 2, centerY: (touches[0].pageY + touches[1].pageY) / 2, panX: editPanRef.current.x, panY: editPanRef.current.y}; healGestureMoved.current = true; return;}
      if (!retouchActive) return;
      const point = screenToSource(event.nativeEvent.locationX, event.nativeEvent.locationY);
      strokeStart.current = point;
      setBrushCursor(point);
      if (point && retouchTool === 'eraser') draftErasePointsRef.current = [point];
      const selectedBrush = brushTool(retouchTool);
      if (point && selectedBrush && image) {
        const stroke = {tool: selectedBrush, points: [point], radius: sourceImageWidth * manualBrushSize, strength: manualStrength};
        draftBrushRef.current = stroke;
        setDraftBrush(stroke);
      }
    },
    onPanResponderMove: (event, gesture) => {
      const touches = event.nativeEvent.touches;
      if (touches.length >= 2) {
        draftBrushRef.current = cancelDraftBrushForTouches(draftBrushRef.current, touches.length); setDraftBrush(draftBrushRef.current); setBrushCursor(null); draftWarpRef.current = null; setDraftWarp(null); draftErasePointsRef.current = [];
        const dx = touches[0].pageX - touches[1].pageX; const dy = touches[0].pageY - touches[1].pageY; const distance = Math.hypot(dx, dy); const centerX = (touches[0].pageX + touches[1].pageX) / 2; const centerY = (touches[0].pageY + touches[1].pageY) / 2; if (pinchStart.current.distance <= 0) pinchStart.current = {distance, scale: editZoomRef.current, centerX, centerY, panX: editPanRef.current.x, panY: editPanRef.current.y}; const nextZoom = zoomFromPinch(pinchStart.current.scale, pinchStart.current.distance, distance); setEditZoom(nextZoom); setEditPan(clampEditorPan(pinchStart.current.panX + centerX - pinchStart.current.centerX, pinchStart.current.panY + centerY - pinchStart.current.centerY, nextZoom, previewCanvasWidth, previewCanvasHeight)); healGestureMoved.current = true; return;}
      if (healGestureMoved.current) return;
      if (!retouchActive) {
        const start = dragPanStart.current;
        setEditPan(clampEditorPan(start.x + gesture.dx, start.y + gesture.dy, editZoomRef.current, cropPreview.width, cropPreview.height));
        return;
      }
      const point = screenToSource(event.nativeEvent.locationX, event.nativeEvent.locationY);
      setBrushCursor(point);
      if (point && retouchTool === 'eraser') draftErasePointsRef.current = [...draftErasePointsRef.current, point];
      const selectedWarp = warpTool(retouchTool);
      if (selectedWarp && strokeStart.current && point && image && previewMapping) {
        const radius = Math.max(sourceImageWidth * manualBrushSize * 1.8, 36 / (previewMapping.scale * editZoomRef.current));
        const next = makeWarpStroke(selectedWarp, strokeStart.current, point, radius, manualStrength);
        draftWarpRef.current = next; setDraftWarp(next);
      }
      if (point && draftBrushRef.current) {
        const next = appendBrushPoint(draftBrushRef.current, point);
        draftBrushRef.current = next;
        setDraftBrush(next);
      }
    },
    onPanResponderRelease: event => {
      pinchStart.current.distance = 0;
      setDraftWarp(null); setBrushCursor(null);
      if (!retouchActive || healGestureMoved.current) {draftBrushRef.current = null; setDraftBrush(null); strokeStart.current = null; return;}
      const end = screenToSource(event.nativeEvent.locationX, event.nativeEvent.locationY);
      const selectedWarp = warpTool(retouchTool);
      if (strokeStart.current && selectedWarp && end && image && previewMapping) {
        const stroke = draftWarpRef.current ?? makeWarpStroke(selectedWarp, strokeStart.current, end, Math.max(sourceImageWidth * manualBrushSize * 1.8, 36 / (previewMapping.scale * editZoomRef.current)), manualStrength);
        if (selectedWarp === 'largeEyes' || selectedWarp === 'smallNose' || Math.hypot(stroke.dx, stroke.dy) > 0) commit({...edit, warpStrokes: [...edit.warpStrokes, stroke]});
      }
      else if (draftBrushRef.current) {
        commit({...edit, brushStrokes: commitDraftBrush(edit.brushStrokes, draftBrushRef.current)});
      }
      else if (retouchTool === 'eraser' && draftErasePointsRef.current.length && image) {
        const radius = sourceImageWidth * manualBrushSize;
        const erased = draftErasePointsRef.current.reduce((current, point) => eraseManualRetouchAt(current, point, radius), {brushStrokes: edit.brushStrokes, healSpots: edit.healSpots, warpStrokes: edit.warpStrokes});
        commit({...edit, ...erased});
      }
      else if (end && retouchTool === 'heal' && image) {
        if (pickingHealSource || !healSource) {
          const radius = sourceImageWidth * healBrushSize;
          setHealSource({x: Math.max(radius, Math.min(sourceImageWidth - radius, end.x)), y: Math.max(radius, Math.min(sourceImageHeight - radius, end.y))});
          setPickingHealSource(false);
        }
        else commit({...edit, healSpots: [...edit.healSpots, {...end, sourceX: healSource.x, sourceY: healSource.y, radius: sourceImageWidth * healBrushSize, strength: manualStrength}]});
      }
      draftBrushRef.current = null; setDraftBrush(null); draftErasePointsRef.current = []; strokeStart.current = null;
    },
    onPanResponderTerminate: () => {pinchStart.current.distance = 0; draftBrushRef.current = null; setDraftBrush(null); setBrushCursor(null); draftErasePointsRef.current = []; strokeStart.current = null; draftWarpRef.current = null; setDraftWarp(null);},
    onPanResponderTerminationRequest: () => false,
  }), [commit, cropPreview.height, cropPreview.width, edit, healBrushSize, healSource, image, manualBrushSize, manualStrength, pickingHealSource, previewCanvasHeight, previewCanvasWidth, previewMapping, retouchActive, retouchTool, screenToSource, sourceImageHeight, sourceImageWidth]);
  const button = (label: string, onPress: () => void, selected = false, disabled = false) => <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected, disabled}} disabled={disabled} onPress={onPress} style={[styles.button, selected && styles.selected, disabled && styles.disabled]}><Text style={styles.buttonText}>{label}</Text></Pressable>;
  const cropSlider = (key: 'cropZoom' | 'cropOffsetX' | 'cropOffsetY' | 'perspectiveVertical' | 'perspectiveHorizontal', label: string, value: number) => {
    const ratio = key === 'cropZoom' ? (value - 1) / 2 : (value + 1) / 2;
    const display = key === 'cropZoom' ? `${value.toFixed(2)}×` : `${Math.round(value * 100)}%`;
    const step = key === 'cropZoom' ? .1 : .05;
    return <View style={styles.cropSliderRow}><View style={styles.sliderLabelRow}><Text style={styles.sliderLabel}>{label}</Text><Text style={styles.sliderValue}>{display}</Text></View><View accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{min: key === 'cropZoom' ? 100 : -100, max: key === 'cropZoom' ? 300 : 100, now: Math.round(value * 100)}} accessibilityActions={[{name: 'increment', label: '增加'}, {name: 'decrement', label: '減少'}]} onAccessibilityAction={event => commit({...edit, geometry: {...geometry, [key]: key === 'cropZoom' ? Math.max(1, Math.min(3, value + (event.nativeEvent.actionName === 'increment' ? step : -step))) : Math.max(-1, Math.min(1, value + (event.nativeEvent.actionName === 'increment' ? step : -step)))}})} onLayout={event => setCropBarWidths(current => ({...current, [key]: Math.max(1, event.nativeEvent.layout.width)}))} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={event => beginCropDrag(key, event.nativeEvent.locationX)} onResponderMove={event => updateCropFromPosition(key, event.nativeEvent.locationX)} style={styles.adjustmentSlider}><View style={styles.adjustmentTrack} /><View style={[styles.strengthFill, {width: `${ratio * 100}%`}]} /><View style={[styles.adjustmentThumb, {left: `${ratio * 100}%`}]} /></View></View>;
  };
  const editorTab = (label: string, Icon: LucideIcon, onPress: () => void, selected = false, disabled = false) => <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected, disabled}} disabled={disabled} onPress={onPress} style={[styles.editorTab, disabled && styles.disabled]}><Icon size={20} color={selected ? '#D7B978' : '#AAB2B9'} strokeWidth={1.8} /><Text style={[styles.editorTabLabel, selected && styles.editorTabLabelActive]}>{label}</Text>{selected && <View style={styles.editorIndicator} />}</Pressable>;
  const retouchToolCard = (tool: RetouchTool, label: string, description: string, enabled = true) => <Pressable accessibilityRole="button" accessibilityState={{selected: retouchTool === tool, disabled: !enabled}} accessibilityHint={enabled ? `選擇${label}工具` : `${label}需要更完整的臉部定位`} disabled={!enabled} onPress={() => setRetouchTool(tool)} style={[styles.retouchToolCard, retouchTool === tool && styles.retouchToolCardActive, !enabled && styles.disabled]}><Text style={[styles.retouchToolName, retouchTool === tool && styles.retouchToolNameActive]}>{label}</Text><Text style={styles.retouchToolDescription}>{enabled ? description : '目前照片不可用'}</Text></Pressable>;
  const activeManualCount = brushTool(retouchTool) ? edit.brushStrokes.filter(stroke => stroke.tool === brushTool(retouchTool)).length : warpTool(retouchTool) ? edit.warpStrokes.filter(stroke => stroke.tool === warpTool(retouchTool)).length : edit.healSpots.length;
  const clearActiveTool = () => {const brush = brushTool(retouchTool); const warp = warpTool(retouchTool); commit({...edit, brushStrokes: brush ? edit.brushStrokes.filter(stroke => stroke.tool !== brush) : edit.brushStrokes, warpStrokes: warp ? edit.warpStrokes.filter(stroke => stroke.tool !== warp) : edit.warpStrokes, healSpots: retouchTool === 'heal' ? [] : edit.healSpots});};
  const updateManualStrength = (locationX: number) => setManualStrength(Math.max(.1, Math.min(1, locationX / manualBarWidth)));
  const activeBrushSize = retouchTool === 'heal' ? healBrushSize : manualBrushSize;
  const updateBrushSize = (locationX: number) => {
    const nextSize = .012 + Math.max(0, Math.min(1, locationX / brushSizeBarWidth)) * .063;
    if (retouchTool === 'heal') setHealBrushSize(nextSize);
    else setManualBrushSize(nextSize);
  };
  const brushSizePercent = (activeBrushSize - .012) / .063;
  const brushSizePixels = image ? Math.round(sourceImageWidth * activeBrushSize) : 0;
  const manualToolPanel = <View style={styles.healPanel}>
    <View style={styles.sliderLabelRow}>
      <Text style={styles.sliderLabel}>{retouchTool === 'slimFace' ? '從臉頰邊緣往內推，直接收窄輪廓' : retouchTool === 'chin' ? '從下巴位置向下或向內推拉' : retouchTool === 'largeEyes' ? '點按眼睛中心，直接放大局部' : retouchTool === 'smallNose' ? '點按鼻翼，直接縮小局部' : retouchTool === 'heal' ? pickingHealSource || !healSource ? '先點乾淨皮膚取樣' : '再點瑕疵修復；可重選取樣點' : '單指塗抹效果，雙指縮放移動'}</Text>
    </View>
    {retouchTool === 'heal' && <View style={styles.healActions}>{button('重新取樣', () => setPickingHealSource(true), pickingHealSource)}<Text style={styles.sliderLabel}>{healSource && !pickingHealSource ? '已選取乾淨皮膚' : '尚未選取來源'}</Text></View>}
    {warpTool(retouchTool) && edit.warpStrokes.length >= MAX_MANUAL_WARPS && <Text style={styles.retouchHint}>已自動分批合成 {Math.ceil(edit.warpStrokes.length / MAX_MANUAL_WARPS)} 層，仍可繼續推拉與復原。</Text>}
    <View style={styles.healActions}>{button('小筆刷', () => {setManualBrushSize(.02); setHealBrushSize(.018);}, manualBrushSize === .02)}{button('中筆刷', () => {setManualBrushSize(.035); setHealBrushSize(.028);}, manualBrushSize === .035)}{button('大筆刷', () => {setManualBrushSize(.055); setHealBrushSize(.042);}, manualBrushSize === .055)}{button(`清除 ${activeManualCount}`, clearActiveTool, false, !activeManualCount)}</View>
    <View style={styles.sliderLabelRow}><Text style={styles.sliderLabel}>筆刷大小</Text><Text style={styles.sliderValue}>{brushSizePixels} px</Text></View>
    <View accessibilityRole="adjustable" accessibilityLabel="筆刷大小" accessibilityValue={{min: 1, max: image ? Math.round(sourceImageWidth * .075) : 100, now: brushSizePixels, text: `${brushSizePixels} px`}} accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]} onAccessibilityAction={event => {const next = Math.max(.012, Math.min(.075, activeBrushSize + (event.nativeEvent.actionName === 'increment' ? .005 : -.005))); if (retouchTool === 'heal') setHealBrushSize(next); else setManualBrushSize(next);}} onLayout={event => setBrushSizeBarWidth(Math.max(1, event.nativeEvent.layout.width))} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={event => updateBrushSize(event.nativeEvent.locationX)} onResponderMove={event => updateBrushSize(event.nativeEvent.locationX)} style={styles.strengthBar}><View style={[styles.strengthFill, {width: `${Math.max(0, Math.min(1, brushSizePercent)) * 100}%`}]} /><View style={[styles.strengthThumb, {left: `${Math.max(0, Math.min(1, brushSizePercent)) * 100}%`}]} /></View>
    <View style={styles.sliderLabelRow}><Text style={styles.sliderLabel}>效果強度</Text><Text style={styles.sliderValue}>{Math.round(manualStrength * 100)}%</Text></View>
    <View accessibilityRole="adjustable" accessibilityLabel="筆刷強度" accessibilityValue={{min: 10, max: 100, now: Math.round(manualStrength * 100)}} accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]} onAccessibilityAction={event => setManualStrength(value => Math.max(.1, Math.min(1, value + (event.nativeEvent.actionName === 'increment' ? .1 : -.1))))} onLayout={event => setManualBarWidth(Math.max(1, event.nativeEvent.layout.width))} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={event => updateManualStrength(event.nativeEvent.locationX)} onResponderMove={event => updateManualStrength(event.nativeEvent.locationX)} style={styles.strengthBar}><View style={[styles.strengthFill, {width: `${manualStrength * 100}%`}]} /><View style={[styles.strengthThumb, {left: `${manualStrength * 100}%`}]} /></View>
  </View>;

  useEffect(() => {
    if (!image) return;
    let active = true;
    setFaceAnalysis('detecting');
    void detectFaces(`file://${path}`).then(result => {
      if (!active) return;
      const scaleX = result.width > 0 ? sourceImageWidth / result.width : 1;
      const scaleY = result.height > 0 ? sourceImageHeight / result.height : 1;
      const scalePoint = (point: {x: number; y: number}) => ({
        x: point.x * scaleX,
        y: point.y * scaleY,
      });
      const scaleBounds = (bounds: {x: number; y: number; width: number; height: number}) => ({
        x: bounds.x * scaleX,
        y: bounds.y * scaleY,
        width: bounds.width * scaleX,
        height: bounds.height * scaleY,
      });
      setRetouchFaces(result.faces.map(face => ({
        bounds: scaleBounds(face.bounds),
        eyes: [face.landmarks?.LEFT_EYE, face.landmarks?.RIGHT_EYE]
          .filter((point): point is {x: number; y: number} => Boolean(point))
          .map(scalePoint),
        contours: Object.fromEntries(
          Object.entries(face.contours ?? {}).map(([name, points]) => [
            name,
            points.map(scalePoint),
          ]),
        ),
        hasLandmarks: Boolean(Object.keys(face.landmarks ?? {}).length),
        hasContours: Boolean(face.contours?.FACE?.length),
      })));
      setSelectedFaceIndex(0);
      setFaceAnalysis(result.faces.length ? 'ready' : 'empty');
    }).catch(() => {
      if (!active) return;
      setRetouchFaces([]);
      setFaceAnalysis('error');
    });
    return () => {active = false;};
  }, [image, path, sourceImageWidth, sourceImageHeight]);

  return <View style={[styles.container, {paddingTop: insets.top}]}>
    <Modal visible={saving || sharing} transparent animationType="fade" onRequestClose={onCancelExport}><View style={styles.exportBackdrop}><View accessibilityViewIsModal accessibilityLiveRegion="polite" style={styles.exportCard}><ActivityIndicator size="large" color={colors.primary} /><Text accessibilityRole="header" style={styles.exportTitle}>{sharing ? '正在準備分享' : '正在輸出照片'}</Text><Text accessibilityLabel={`輸出進度 ${Math.round(exportProgress * 100)}%`} style={styles.exportProgress}>{Math.round(exportProgress * 100)}%</Text><View accessibilityRole="progressbar" accessibilityValue={{min: 0, max: 100, now: Math.round(exportProgress * 100)}} style={styles.exportTrack}><View style={[styles.exportFill, {width: `${exportProgress * 100}%`}]} /></View><Pressable accessibilityRole="button" accessibilityLabel="取消輸出" onPress={onCancelExport} style={styles.exportCancel}><Text style={styles.buttonText}>取消輸出</Text></Pressable></View></View></Modal>
    <View style={styles.header}>
      {button('重拍', requestCancel, false, saving || sharing)}
      <View style={styles.headerCenter}><View style={styles.headerTitle}><Text style={styles.headerEyebrow}>BFCAM STUDIO</Text><Text style={styles.title}>編輯照片</Text></View><View style={styles.headerHistory}><Pressable accessibilityRole="button" accessibilityLabel="復原" disabled={!undoStack.length} onPress={undo} style={[styles.headerIcon, !undoStack.length && styles.disabled]}><Undo2 size={18} color={colors.text} /></Pressable><Pressable accessibilityRole="button" accessibilityLabel="重做" disabled={!redoStack.length} onPress={redo} style={[styles.headerIcon, !redoStack.length && styles.disabled]}><Redo2 size={18} color={colors.text} /></Pressable></View></View>
      <View style={styles.headerActions}>
        <Pressable accessibilityRole="button" accessibilityLabel="更多編輯操作" hitSlop={6} onPress={() => setShowMore(true)} style={styles.headerIcon}><EllipsisVertical size={19} color={colors.text} /></Pressable>
        {button(sharing ? '準備中…' : '分享', () => {void submitExport('share');}, false, saving || sharing || !image)}
        {button(saving ? '儲存中…' : saveLabel, () => {void submitExport('save');}, true, saving || sharing || !image)}
      </View>
    </View>
    <Modal visible={showMore} transparent animationType="fade" onRequestClose={() => setShowMore(false)}><Pressable accessibilityRole="button" accessibilityLabel="關閉更多操作" onPress={() => setShowMore(false)} style={styles.modalBackdrop}><View style={styles.moreMenu}><Text style={styles.moreMenuTitle}>更多操作</Text><Pressable accessibilityRole="button" onPress={confirmReset} style={styles.moreMenuDanger}><Text style={styles.moreMenuDangerText}>重設所有編輯</Text></Pressable><Pressable accessibilityRole="button" onPress={() => setShowMore(false)} style={styles.moreMenuCancel}><Text style={styles.buttonText}>取消</Text></Pressable></View></Pressable></Modal>
    <View style={[styles.preview, {width: viewportWidth, height: previewHeight}]}>
    <View style={[styles.cropPreview, {width: cropPreview.width, height: cropPreview.height}]}>
    <Canvas style={{width: previewCanvasWidth, height: previewCanvasHeight, transform: [{translateX: editPan.x}, {translateY: editPan.y}, {scale: editZoom * straightenScale}, {rotate: `${geometry.rotation + geometry.straighten}deg`}, {scaleX: geometry.mirrored ? -1 : 1}]}}>
      <Group matrix={previewPerspectiveMatrix}>
      <ReshapeLayerStack uniforms={comparing ? [] : previewReshapeUniforms}>
      {image && <SkiaImage image={image} {...previewImageRect} fit="fill">
        <ColorMatrix matrix={comparing ? identity : matrix} />
      </SkiaImage>}
      {image && !comparing && previewFaceEffects.map((effect, faceIndex) => <React.Fragment key={`face-effect-${faceIndex}`}>
        {effect.values.smoothing > 0 && skinSmoothingEffect && <Group clip={effect.clip} layer={<Paint><RuntimeShader source={skinSmoothingEffect} uniforms={skinSmoothingUniforms(smoothingBlurRadius(sourceImageWidth, effect.values.smoothing) * previewMapping!.scale, effect.values.smoothing)} /></Paint>}><SkiaImage image={image} {...previewImageRect} fit="fill"><ColorMatrix matrix={matrix} /></SkiaImage></Group>}
        {effect.values.whitening > 0 && <Group clip={effect.clip} opacity={Math.min(.65, effect.values.whitening * .65)}><SkiaImage image={image} {...previewImageRect} fit="fill"><ColorMatrix matrix={effect.whiteningMatrix} /></SkiaImage></Group>}
        {effect.values.rosy > 0 && <Group clip={effect.clip} opacity={Math.min(.62, effect.values.rosy * .62)}><SkiaImage image={image} {...previewImageRect} fit="fill"><ColorMatrix matrix={effect.rosyMatrix} /></SkiaImage></Group>}
        {effect.values.darkCircle > 0 && effect.underEyes.map((clip, index) => <Group key={`dark-${index}`} clip={clip}><SkiaImage image={image} {...previewImageRect} fit="fill"><ColorMatrix matrix={effect.darkCircleMatrix} /></SkiaImage></Group>)}
        {effect.values.brightEyes > 0 && effect.eyes.map((clip, index) => <Group key={`bright-${index}`} clip={clip} opacity={Math.min(.7, effect.values.brightEyes * .7)}><SkiaImage image={image} {...previewImageRect} fit="fill"><ColorMatrix matrix={effect.brightEyesMatrix} /></SkiaImage></Group>)}
        {effect.values.teethWhitening > 0 && effect.mouth && <Group clip={effect.mouth} opacity={Math.min(.55, effect.values.teethWhitening * .55)}><SkiaImage image={image} {...previewImageRect} fit="fill"><ColorMatrix matrix={effect.teethMatrix} /></SkiaImage></Group>}
      </React.Fragment>)}
      {image && !comparing && previewBrushStrokes.map(({stroke, paths, matrix: strokeMatrix}, index) => paths.map((strokePath, layerIndex) => stroke.tool === 'smoothing' && skinSmoothingEffect ? <Group key={`brush-${index}-${layerIndex}`} clip={strokePath} opacity={featherLayerOpacity(BRUSH_FEATHER_LAYERS[layerIndex].opacity, layerIndex, BRUSH_FEATHER_LAYERS.length, edit.feather)} layer={<Paint><RuntimeShader source={skinSmoothingEffect} uniforms={skinSmoothingUniforms(smoothingBlurRadius(sourceImageWidth, stroke.strength) * previewMapping!.scale, stroke.strength)} /></Paint>}><SkiaImage image={image} {...previewImageRect} fit="fill"><ColorMatrix matrix={matrix} /></SkiaImage></Group> : <Group key={`brush-${index}-${layerIndex}`} clip={strokePath} opacity={Math.min(.78, stroke.strength * .78) * featherLayerOpacity(BRUSH_FEATHER_LAYERS[layerIndex].opacity, layerIndex, BRUSH_FEATHER_LAYERS.length, edit.feather)}><SkiaImage image={image} {...previewImageRect} fit="fill"><ColorMatrix matrix={strokeMatrix} /></SkiaImage></Group>))}
      {image && !comparing && healSpotClips.map(({clips, layers}, index) => {const spot = edit.healSpots[index]; const scale = previewMapping?.scale ?? 1; return clips.map((clip, layerIndex) => <Group key={`heal-${index}-${layerIndex}`} clip={clip} opacity={layers[layerIndex].opacity}><SkiaImage image={image} x={previewImageRect.x + (spot.x - spot.sourceX) * scale} y={previewImageRect.y + (spot.y - spot.sourceY) * scale} width={previewImageRect.width} height={previewImageRect.height} fit="fill"><ColorMatrix matrix={matrix} /></SkiaImage></Group>);})}
      {retouchActive && retouchTool === 'heal' && healSourcePreview && !comparing && <><RoundedRect x={healSourcePreview.sourceX - 6} y={healSourcePreview.sourceY - 6} width={12} height={12} r={6} style="stroke" strokeWidth={2} color="#D7B978" /><Group clip={Skia.RRectXY(Skia.XYWHRect(healSourcePreview.centerX - healSourcePreview.radius, healSourcePreview.centerY - healSourcePreview.radius, healSourcePreview.radius * 2, healSourcePreview.radius * 2), healSourcePreview.radius, healSourcePreview.radius)}><SkiaImage image={image!} x={healSourcePreview.imageX} y={healSourcePreview.imageY} width={healSourcePreview.imageWidth} height={healSourcePreview.imageHeight} fit="fill" /></Group><Circle cx={healSourcePreview.centerX} cy={healSourcePreview.centerY} r={healSourcePreview.radius} style="stroke" strokeWidth={2} color="#62D7E8" /><Line p1={{x: healSourcePreview.centerX - 6, y: healSourcePreview.centerY}} p2={{x: healSourcePreview.centerX + 6, y: healSourcePreview.centerY}} strokeWidth={1} color="#FFF" /><Line p1={{x: healSourcePreview.centerX, y: healSourcePreview.centerY - 6}} p2={{x: healSourcePreview.centerX, y: healSourcePreview.centerY + 6}} strokeWidth={1} color="#FFF" /></>}
      </ReshapeLayerStack>
      {image && splitCompare && !comparing && <Group clip={Skia.XYWHRect(0, 0, previewCanvasWidth * splitPosition, previewCanvasHeight)}><SkiaImage image={image} {...previewImageRect} fit="fill"><ColorMatrix matrix={identity} /></SkiaImage></Group>}
      {splitCompare && !comparing && <Line p1={{x: previewCanvasWidth * splitPosition, y: 0}} p2={{x: previewCanvasWidth * splitPosition, y: previewCanvasHeight}} strokeWidth={2} color="#FFF0CF" />}
      {retouchActive && previewDraftWarp && <>
        <Circle cx={previewDraftWarp.x} cy={previewDraftWarp.y} r={previewDraftWarp.radius} style="stroke" strokeWidth={1.5} color="rgba(255,240,207,.75)" />
        <Line p1={{x: previewDraftWarp.x, y: previewDraftWarp.y}} p2={{x: previewDraftWarp.endX, y: previewDraftWarp.endY}} strokeWidth={2.5} color="#D7B978" />
        <Circle cx={previewDraftWarp.endX} cy={previewDraftWarp.endY} r={4} color="#FFF0CF" />
      </>}
      {retouchActive && previewBrushCursor && !comparing && <Circle cx={previewBrushCursor.x} cy={previewBrushCursor.y} r={Math.max(4, previewBrushCursor.radius)} style="stroke" strokeWidth={1.5} color={retouchTool === 'eraser' ? colors.danger : retouchTool === 'heal' ? '#62D7E8' : warpTool(retouchTool) ? '#D7B978' : '#FFF0CF'} />}
      {retouchActive && previewFaceEffects[selectedFaceIndex] && <RoundedRect x={previewFaceEffects[selectedFaceIndex].mappedBounds.x} y={previewFaceEffects[selectedFaceIndex].mappedBounds.y} width={previewFaceEffects[selectedFaceIndex].mappedBounds.width} height={previewFaceEffects[selectedFaceIndex].mappedBounds.height} r={16} style="stroke" strokeWidth={1.5} color="rgba(215,185,120,.85)" />}
      </Group>
      {toolsExpanded && section === 'crop' && <>
        <Line p1={{x: previewCanvasWidth / 3, y: 0}} p2={{x: previewCanvasWidth / 3, y: previewCanvasHeight}} strokeWidth={1} color="rgba(255,255,255,.48)" />
        <Line p1={{x: previewCanvasWidth * 2 / 3, y: 0}} p2={{x: previewCanvasWidth * 2 / 3, y: previewCanvasHeight}} strokeWidth={1} color="rgba(255,255,255,.48)" />
        <Line p1={{x: 0, y: previewCanvasHeight / 3}} p2={{x: previewCanvasWidth, y: previewCanvasHeight / 3}} strokeWidth={1} color="rgba(255,255,255,.48)" />
        <Line p1={{x: 0, y: previewCanvasHeight * 2 / 3}} p2={{x: previewCanvasWidth, y: previewCanvasHeight * 2 / 3}} strokeWidth={1} color="rgba(255,255,255,.48)" />
      </>}
    </Canvas>
    {toolsExpanded && section === 'crop' && <View accessibilityRole="adjustable" accessibilityLabel="裁切取景，單指拖曳位置，雙指縮放" style={styles.cropGestureOverlay} {...cropGesture.panHandlers}><View style={[styles.cropCorner, styles.cropCornerTopLeft]} /><View style={[styles.cropCorner, styles.cropCornerTopRight]} /><View style={[styles.cropCorner, styles.cropCornerBottomLeft]} /><View style={[styles.cropCorner, styles.cropCornerBottomRight]} /><View pointerEvents="none" style={styles.cropGestureHint}><Text style={styles.cropGestureHintText}>拖曳移動 · 雙指縮放</Text></View></View>}
    {(!toolsExpanded || section !== 'crop') && <View accessibilityRole="adjustable" accessibilityLabel={retouchActive ? '手動修容畫布，單指使用工具，雙指縮放與移動' : '雙指縮放與移動'} accessibilityValue={{min: 100, max: 500, now: Math.round(editZoom * 100), text: `${editZoom.toFixed(1)} 倍`}} accessibilityActions={[{name: 'increment', label: '放大'}, {name: 'decrement', label: '縮小'}]} onAccessibilityAction={event => setEditZoom(current => clampEditorZoom(current + (event.nativeEvent.actionName === 'increment' ? .5 : -.5)))} style={StyleSheet.absoluteFill} {...healGesture.panHandlers} />}
    </View>
    </View>
    <View style={styles.compareRow}>
      <View style={styles.statusPill}><Text style={styles.status}>{filters[filterIndex].name} · {Math.round(strength * 100)}%</Text></View>
      {splitCompare && <View accessibilityRole="adjustable" accessibilityLabel="前後比較分割位置" accessibilityValue={{min: 5, max: 95, now: Math.round(splitPosition * 100)}} accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]} onAccessibilityAction={event => setSplitPosition(value => Math.max(.05, Math.min(.95, value + (event.nativeEvent.actionName === 'increment' ? .05 : -.05))))} onLayout={event => setSplitBarWidth(Math.max(1, event.nativeEvent.layout.width))} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={event => setSplitPosition(Math.max(.05, Math.min(.95, event.nativeEvent.locationX / splitBarWidth)))} onResponderMove={event => setSplitPosition(Math.max(.05, Math.min(.95, event.nativeEvent.locationX / splitBarWidth)))} style={styles.splitCompareBar}><View style={[styles.splitCompareFill, {width: `${splitPosition * 100}%`}]} /><View style={[styles.splitCompareThumb, {left: `${splitPosition * 100}%`}]} /></View>}
      <Pressable accessibilityRole="switch" accessibilityState={{checked: splitCompare}} onPress={() => setSplitCompare(value => !value)} style={[styles.compare, splitCompare && styles.selected]}><Text style={styles.buttonText}>分割比較</Text></Pressable>
      <Pressable accessibilityRole="button" onPressIn={() => setComparing(true)} onPressOut={() => setComparing(false)} style={styles.compare}><Text style={styles.buttonText}>按住比較原圖</Text></Pressable>
    </View>
    <Pressable accessibilityRole="button" accessibilityState={{expanded: toolsExpanded}} style={styles.compare} onPress={() => setToolsExpanded(value => !value)}>
      <Text style={[styles.buttonText, {textAlign: 'center'}]}>{toolsExpanded ? '收合工具面板' : '展開工具面板'}</Text>
    </Pressable>
    {toolsExpanded && (section === 'filters' ? <View style={styles.filterTools}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categories}>{categories.map(item => <Pressable key={item} accessibilityRole="tab" accessibilityState={{selected: category === item}} onPress={() => setCategory(item)} style={[styles.category, category === item && styles.selected]}><Text style={styles.buttonText}>{item}</Text></Pressable>)}</ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.filters}>{visibleFilters.map(filter => {const index = filters.indexOf(filter); const favorite = favoriteFilterNames.includes(filter.name); return <Pressable key={filter.name} accessibilityRole="button" accessibilityLabel={`${filter.name}${favorite ? '，已收藏' : ''}`} accessibilityHint="長按切換收藏" accessibilityState={{selected: filterIndex === index}} onPress={() => selectFilter(index)} onLongPress={() => toggleFavoriteFilter(filter.name)} style={[styles.filterCard, filterIndex === index && styles.selected]}><Text style={styles.filterFavorite}>{favorite ? '★' : '☆'}</Text><View style={styles.filterSwatch}>{image ? <Canvas style={StyleSheet.absoluteFill}>{<SkiaImage image={image} x={0} y={0} width={50} height={36} fit="cover"><ColorMatrix matrix={filterMatrix(index, strength)} /></SkiaImage>}</Canvas> : <Text style={styles.filterPlaceholder}>{filter.name.slice(0, 1)}</Text>}</View><Text style={styles.buttonText}>{filter.name}</Text></Pressable>;})}</ScrollView>
      <View style={styles.strengthControl}>
        <Text style={styles.adjustValue}>濾鏡強度 {Math.round(strength * 100)}%</Text>
        <View
          accessibilityRole="adjustable"
          accessibilityLabel="濾鏡強度"
          accessibilityState={{disabled: filterIndex === 0}}
          accessibilityValue={{min: 0, max: 100, now: Math.round(strength * 100), text: `${Math.round(strength * 100)}%`}}
          accessibilityActions={[{name: 'increment', label: '增加 5%'}, {name: 'decrement', label: '減少 5%'}]}
          onAccessibilityAction={event => {if (filterIndex !== 0) adjustStrength(event.nativeEvent.actionName === 'increment' ? .05 : -.05);}}
          onLayout={event => setStrengthBarWidth(Math.max(1, event.nativeEvent.layout.width))}
          onStartShouldSetResponder={() => filterIndex !== 0}
          onMoveShouldSetResponder={() => filterIndex !== 0}
          onResponderGrant={event => beginStrengthDrag(event.nativeEvent.locationX)}
          onResponderMove={event => updateStrengthFromPosition(event.nativeEvent.locationX)}
          pointerEvents={filterIndex === 0 ? 'none' : 'auto'}
          style={[styles.strengthBar, filterIndex === 0 && styles.disabled]}>
          <View style={[styles.strengthFill, {width: `${strength * 100}%`}]} />
          <View style={[styles.strengthThumb, {left: `${strength * 100}%`}]} />
        </View>
      </View>
    </View> : section === 'retouch' ? <ScrollView
      style={[styles.retouchTools, {height: retouchSheetHeight, bottom: 68 + Math.max(insets.bottom, 10)}]}
      contentContainerStyle={styles.retouchToolsContent}
      showsVerticalScrollIndicator
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled">
      <View accessibilityRole="adjustable" accessibilityLabel="修容工具面板高度" accessibilityHint="上下拖曳以展開或收合" style={styles.sheetHandleArea} {...retouchSheetPan.panHandlers}>
        <View style={styles.sheetHandle} />
      </View>
      <View style={styles.retouchHeader}><View><Text style={styles.retouchEyebrow}>PORTRAIT RETOUCH</Text><Text style={styles.retouchTitle}>人像精修</Text></View><View style={[styles.faceBadge, faceAnalysis === 'ready' && styles.faceBadgeReady]}><Text style={styles.faceBadgeText}>{faceAnalysis === 'detecting' ? '分析中' : faceAnalysis === 'ready' ? `${retouchFaces.length} 張臉` : '未定位'}</Text></View></View>
      <Text style={styles.retouchMessage}>{faceAnalysis === 'detecting' ? '正在分析人臉輪廓與五官位置…' : faceAnalysis === 'ready' ? '手動工具依落點作用；一鍵美顏可選全部或目前人臉' : faceAnalysis === 'empty' ? '請使用光線充足、臉部清楚的正面照片' : '人臉分析失敗，請重拍清晰正面照片'}</Text>
      {retouchFaces.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.faceSelector}>{retouchFaces.map((_, index) => button(`臉 ${index + 1}`, () => selectRetouchFace(index), selectedFaceIndex === index))}</ScrollView>}
      {faceAnalysis === 'ready' && <Text style={styles.retouchStatus}>{retouchFaces[selectedFaceIndex]?.hasContours && retouchFaces[selectedFaceIndex]?.hasLandmarks ? '✓ 臉型與五官定位完成' : '僅取得臉部範圍，精細工具暫停使用'}</Text>}
      <View style={styles.viewportControls}><Text style={styles.viewportHint}>單指使用工具 · 雙指縮放與移動畫面</Text><View style={styles.viewportActions}>{button('1×', () => {setEditZoom(1); setEditPan({x: 0, y: 0});}, editZoom === 1)}{button('2×', () => setEditZoom(2), editZoom === 2)}{button('3×', () => setEditZoom(3), editZoom === 3)}</View></View>
      <Pressable accessibilityRole="switch" accessibilityLabel={`一鍵美顏${beautyScope === 'all' ? '所有人臉' : '目前人臉'}`} accessibilityState={{checked: edit.oneTapEnabled, disabled: faceAnalysis !== 'ready' && !edit.oneTapEnabled}} disabled={faceAnalysis !== 'ready' && !edit.oneTapEnabled} onPress={applyOneTapBeauty} style={[styles.oneTapBeauty, faceAnalysis !== 'ready' && !edit.oneTapEnabled && styles.disabled]}><View style={styles.oneTapIcon}><Sparkles size={19} color={colors.primarySoft} strokeWidth={1.9} /></View><View style={styles.oneTapCopy}><Text style={styles.oneTapTitle}>一鍵美顏</Text><Text style={styles.oneTapDescription}>{edit.oneTapEnabled ? `已套用${beautyScope === 'all' ? '全部人臉' : `臉 ${selectedFaceIndex + 1}`} · 關閉不影響手動工具` : `自然磨皮、提亮膚色與眼神，套用${beautyScope === 'all' ? '全部人臉' : `臉 ${selectedFaceIndex + 1}`}`}</Text></View><Text style={styles.oneTapAction}>{edit.oneTapEnabled ? '開啟 ●' : '關閉 ○'}</Text></Pressable>
      {retouchFaces.length > 1 && <View style={styles.beautyScopeRow}><Text style={styles.sliderLabel}>美顏範圍</Text><View style={styles.healActions}>{button('全部人臉', () => changeBeautyScope('all'), beautyScope === 'all')}{button(`目前：臉 ${selectedFaceIndex + 1}`, () => changeBeautyScope('selected'), beautyScope === 'selected')}</View></View>}
      <View style={styles.retouchSlider}><View style={styles.sliderLabelRow}><Text style={styles.sliderLabel}>自然程度</Text><Text style={styles.sliderValue}>{Math.round(edit.beautyIntensity * 100)}%</Text></View><View accessibilityRole="adjustable" accessibilityLabel="一鍵美顏自然程度" accessibilityValue={{min: 0, max: 150, now: Math.round(edit.beautyIntensity * 100)}} accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]} onAccessibilityAction={event => {const intensity = Math.max(0, Math.min(1.5, edit.beautyIntensity + (event.nativeEvent.actionName === 'increment' ? .1 : -.1))); commit({...edit, beautyIntensity: intensity, retouchByFace: edit.oneTapEnabled ? oneTapRetouchValues(beautyScope, selectedFaceIndex, intensity) : edit.retouchByFace});}} onLayout={event => setBeautyBarWidth(Math.max(1, event.nativeEvent.layout.width))} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={event => beginBeautyIntensity(event.nativeEvent.locationX)} onResponderMove={event => updateBeautyIntensity(event.nativeEvent.locationX)} style={styles.strengthBar}><View style={[styles.strengthFill, {width: `${edit.beautyIntensity / 1.5 * 100}%`}]} /><View style={[styles.strengthThumb, {left: `${edit.beautyIntensity / 1.5 * 100}%`}]} /></View></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.retouchCategoryList}>{(['膚質', '五官', '塑形', '修復'] as RetouchCategory[]).map(item => button(item, () => selectRetouchCategory(item), retouchCategory === item))}</ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.retouchToolList}>
        {retouchCategory === '修復' && <>{retouchToolCard('heal', '修復筆', '取樣後點按祛痘', Boolean(image))}{retouchToolCard('eraser', '局部橡皮擦', '擦除指定範圍效果', Boolean(image))}</>}
        {retouchCategory === '膚質' && <>{retouchToolCard('smooth', '磨皮', '手動畫膚質', Boolean(image))}{retouchToolCard('whiten', '美白', '手動提亮', Boolean(image))}{retouchToolCard('rosy', '粉嫩', '手動畫紅潤', Boolean(image))}</>}
        {retouchCategory === '五官' && <>{retouchToolCard('brightEyes', '亮眼', '手動畫眼神', Boolean(image))}{retouchToolCard('teeth', '白牙', '手動畫笑容', Boolean(image))}{retouchToolCard('darkCircle', '黑眼圈', '手動畫淡化', Boolean(image))}</>}
        {retouchCategory === '塑形' && <>{retouchToolCard('slimFace', '瘦臉', '手指推拉', Boolean(image && faceReshapeEffect))}{retouchToolCard('chin', '下巴', '手指推拉', Boolean(image && faceReshapeEffect))}{retouchToolCard('largeEyes', '大眼', '點按局部放大', Boolean(image && faceReshapeEffect))}{retouchToolCard('smallNose', '縮鼻', '點按局部縮小', Boolean(image && faceReshapeEffect))}</>}
      </ScrollView>
      {manualToolPanel}
      <View style={styles.retouchSlider}><View style={styles.sliderLabelRow}><Text style={styles.sliderLabel}>筆刷羽化</Text><Text style={styles.sliderValue}>{Math.round(edit.feather * 100)}%</Text></View><View accessibilityRole="adjustable" accessibilityLabel="筆刷羽化" accessibilityValue={{min: 0, max: 100, now: Math.round(edit.feather * 100)}} accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]} onAccessibilityAction={event => commit({...edit, feather: Math.max(0, Math.min(1, edit.feather + (event.nativeEvent.actionName === 'increment' ? .05 : -.05)))})} onLayout={event => setFeatherBarWidth(Math.max(1, event.nativeEvent.layout.width))} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={event => {setUndoStack(stack => appendEditorHistory(stack, edit)); setRedoStack([]); setEdit(current => ({...current, feather: Math.max(0, Math.min(1, event.nativeEvent.locationX / featherBarWidth))}));}} onResponderMove={event => setEdit(current => ({...current, feather: Math.max(0, Math.min(1, event.nativeEvent.locationX / featherBarWidth))}))} style={styles.strengthBar}><View style={[styles.strengthFill, {width: `${edit.feather * 100}%`}]} /><View style={[styles.strengthThumb, {left: `${edit.feather * 100}%`}]} /></View></View>
      {!faceReshapeEffect && <Text accessibilityRole="alert" style={styles.retouchWarning}>此裝置無法建立五官變形效果，其他修容工具仍可正常使用。</Text>}
      <Text style={styles.retouchHint}>手動工具不會自動抓五官；只有「一鍵美顏」使用人臉定位。</Text>
    </ScrollView> : section === 'adjust' ? <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.adjustments}>{(Object.keys(adjustmentLabels) as AdjustmentKey[]).map(key => <View key={key} style={styles.adjustmentCard}><View style={styles.sliderLabelRow}><Text style={styles.adjustmentName}>{adjustmentLabels[key]}</Text><Pressable accessibilityRole="button" accessibilityLabel={`重設${adjustmentLabels[key]}`} disabled={adjustments[key] === 0} onPress={() => changeAdjustment(key, -adjustments[key])} style={[styles.sliderReset, adjustments[key] === 0 && styles.disabled]}><Text style={styles.sliderResetText}>重設</Text></Pressable></View><Text style={styles.adjustValue}>{Math.round(adjustments[key] * 100)}%</Text><View accessibilityRole="adjustable" accessibilityLabel={adjustmentLabels[key]} accessibilityValue={{min: -100, max: 100, now: Math.round(adjustments[key] * 100)}} accessibilityActions={[{name: 'increment', label: '增加 5%'}, {name: 'decrement', label: '減少 5%'}]} onAccessibilityAction={event => changeAdjustment(key, event.nativeEvent.actionName === 'increment' ? .05 : -.05)} onLayout={event => setAdjustmentBarWidths(values => ({...values, [key]: Math.max(1, event.nativeEvent.layout.width)}))} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={event => beginAdjustmentDrag(key, event.nativeEvent.locationX)} onResponderMove={event => updateAdjustmentFromPosition(key, event.nativeEvent.locationX)} style={styles.adjustmentSlider}><View style={styles.adjustmentTrack} /><View style={[styles.adjustmentFill, adjustments[key] >= 0 ? styles.adjustmentFillPositive : undefined, adjustments[key] >= 0 ? {width: `${adjustments[key] * 50}%`} : {left: `${50 + adjustments[key] * 50}%`, width: `${-adjustments[key] * 50}%`}]} /><View style={[styles.adjustmentThumb, {left: `${(adjustments[key] + 1) * 50}%`}]} /></View></View>)}</ScrollView> : <ScrollView style={styles.cropToolsScroll} contentContainerStyle={styles.cropTools} showsVerticalScrollIndicator>
      {button('旋轉 90°', () => commit({...edit, geometry: {...geometry, rotation: ((geometry.rotation + 90) % 360) as PhotoGeometry['rotation']}}))}
      {button('水平翻轉', () => commit({...edit, geometry: {...geometry, mirrored: !geometry.mirrored}}), geometry.mirrored)}
      <Text style={styles.cropGroupLabel}>水平校正 {geometry.straighten > 0 ? '+' : ''}{geometry.straighten.toFixed(1)}°</Text>
      <View accessibilityRole="adjustable" accessibilityLabel="任意角度水平校正" accessibilityValue={{min: -15, max: 15, now: geometry.straighten, text: `${geometry.straighten.toFixed(1)} 度`}} accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]} onAccessibilityAction={event => commit({...edit, geometry: {...geometry, straighten: Math.max(-15, Math.min(15, geometry.straighten + (event.nativeEvent.actionName === 'increment' ? .5 : -.5)))}})} onLayout={event => setCropBarWidths(values => ({...values, straighten: Math.max(1, event.nativeEvent.layout.width)}))} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={event => {setUndoStack(stack => appendEditorHistory(stack, edit)); setRedoStack([]); const ratio = Math.max(0, Math.min(1, event.nativeEvent.locationX / Math.max(1, cropBarWidths.straighten ?? 1))); setEdit(current => ({...current, geometry: {...current.geometry, straighten: ratio * 30 - 15}}));}} onResponderMove={event => {const ratio = Math.max(0, Math.min(1, event.nativeEvent.locationX / Math.max(1, cropBarWidths.straighten ?? 1))); setEdit(current => ({...current, geometry: {...current.geometry, straighten: ratio * 30 - 15}}));}} style={styles.adjustmentSlider}><View style={styles.adjustmentTrack} /><View style={[styles.adjustmentFill, styles.straightenFillBase, {width: `${Math.abs(geometry.straighten) / 30 * 100}%`, transform: [{scaleX: geometry.straighten < 0 ? -1 : 1}]}]} /><View style={[styles.adjustmentThumb, {left: `${(geometry.straighten + 15) / 30 * 100}%`}]} /></View>
      {button('重設水平', () => commit({...edit, geometry: {...geometry, straighten: 0}}), geometry.straighten === 0)}
      <Text style={styles.cropGroupLabel}>透視修正</Text>
      {cropSlider('perspectiveVertical', '垂直透視', geometry.perspectiveVertical)}
      {cropSlider('perspectiveHorizontal', '水平透視', geometry.perspectiveHorizontal)}
      {button('重設透視', () => commit({...edit, geometry: {...geometry, perspectiveVertical: 0, perspectiveHorizontal: 0}}), geometry.perspectiveVertical === 0 && geometry.perspectiveHorizontal === 0)}
      {(['original', '1:1', '4:3', '3:2', '9:16'] as CropAspect[]).map(aspect => <View key={aspect}>{button(aspect === 'original' ? '原始比例' : aspect, () => commit({...edit, geometry: {...geometry, cropAspect: aspect, cropZoom: 1, cropOffsetX: 0, cropOffsetY: 0}}), geometry.cropAspect === aspect)}</View>)}
      <Text style={styles.cropGroupLabel}>自由裁切</Text>
      {cropSlider('cropZoom', '縮放', geometry.cropZoom)}
      {cropSlider('cropOffsetX', '水平位置', geometry.cropOffsetX)}
      {cropSlider('cropOffsetY', '垂直位置', geometry.cropOffsetY)}
      {button('重設裁切位置', () => commit({...edit, geometry: {...geometry, cropZoom: 1, cropOffsetX: 0, cropOffsetY: 0}}), geometry.cropZoom === 1 && geometry.cropOffsetX === 0 && geometry.cropOffsetY === 0)}
      <Text style={styles.cropGroupLabel}>輸出品質</Text>
      {([85, 95, 100] as ExportOptions['quality'][]).map(quality => <View key={quality}>{button(quality === 85 ? '省空間' : quality === 95 ? '高品質' : '最高品質', () => setExportQuality(quality), exportQuality === quality)}</View>)}
      <Text style={styles.cropGroupLabel}>輸出尺寸</Text>
      {([2048, 4096, null] as ExportOptions['maxDimension'][]).map(dimension => <View key={dimension ?? 'original'}>{button(dimension ? `長邊 ${dimension}px` : '原始尺寸', () => setExportMaxDimension(dimension), exportMaxDimension === dimension)}</View>)}
      <Text style={styles.cropGroupLabel}>儲存位置</Text>
      <View accessibilityRole="text" accessibilityLabel={saveLabel === '另存副本' ? '另存副本，保留原始照片' : '儲存到 BFCam 相簿'} style={[styles.metadataToggle, styles.metadataToggleActive]}><View><Text style={styles.metadataTitle}>{saveLabel === '另存副本' ? '另存副本' : 'BFCam 相簿'}</Text><Text style={styles.metadataDescription}>{saveLabel === '另存副本' ? '保留相簿中的原始照片，不會覆蓋' : '建立一張新的完成照片'}</Text></View><Text style={styles.metadataState}>安全儲存</Text></View>
      <Text style={styles.cropGroupLabel}>照片資訊</Text>
      <Pressable accessibilityRole="switch" accessibilityLabel="保留拍攝資訊" accessibilityHint="保留相機型號、拍攝時間與曝光參數" accessibilityState={{checked: preserveMetadata}} onPress={() => {setPreserveMetadata(value => !value); if (preserveMetadata) setIncludeLocation(false);}} style={[styles.metadataToggle, preserveMetadata && styles.metadataToggleActive]}><View><Text style={styles.metadataTitle}>保留拍攝資訊</Text><Text style={styles.metadataDescription}>相機型號、拍攝時間與曝光參數</Text></View><Text style={styles.metadataState}>{preserveMetadata ? '保留' : '移除'}</Text></Pressable>{preserveMetadata ? <Pressable accessibilityRole="switch" accessibilityLabel="包含拍攝位置" accessibilityHint="開啟後分享照片可能暴露 GPS 位置" accessibilityState={{checked: includeLocation}} onPress={() => setIncludeLocation(value => !value)} style={[styles.metadataToggle, includeLocation && styles.metadataToggleWarning]}><View><Text style={styles.metadataTitle}>包含拍攝位置</Text><Text style={styles.metadataDescription}>分享照片時可能暴露 GPS 位置</Text></View><Text style={styles.metadataState}>{includeLocation ? '包含' : '移除'}</Text></Pressable> : null}
    </ScrollView>)}
    <View style={[styles.bottomTabs, {paddingBottom: Math.max(insets.bottom, 10)}]}>
      {editorTab('濾鏡', WandSparkles, () => {setSection('filters'); setToolsExpanded(true);}, section === 'filters')}
      {editorTab('修容', Sparkles, () => {setSection('retouch'); setToolsExpanded(true);}, section === 'retouch')}
      {editorTab('調整', SlidersHorizontal, () => {setSection('adjust'); setToolsExpanded(true);}, section === 'adjust')}
      {editorTab('裁切', Crop, () => {setSection('crop'); setToolsExpanded(true);}, section === 'crop')}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: colors.background},
  preview: {overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background},
  cropPreview: {overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderRadius: radii.large, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: '#000', shadowColor: '#000', shadowOpacity: .5, shadowRadius: 18, elevation: 9},
  cropGestureOverlay: {position: 'absolute', left: 0, right: 0, top: 0, bottom: 0},
  cropCorner: {position: 'absolute', width: 28, height: 28, borderColor: '#FFF0CF'},
  cropCornerTopLeft: {top: 7, left: 7, borderTopWidth: 3, borderLeftWidth: 3},
  cropCornerTopRight: {top: 7, right: 7, borderTopWidth: 3, borderRightWidth: 3},
  cropCornerBottomLeft: {bottom: 7, left: 7, borderBottomWidth: 3, borderLeftWidth: 3},
  cropCornerBottomRight: {bottom: 7, right: 7, borderBottomWidth: 3, borderRightWidth: 3},
  cropGestureHint: {position: 'absolute', bottom: 12, alignSelf: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radii.pill, backgroundColor: 'rgba(0,0,0,.62)'},
  cropGestureHintText: {color: '#FFF', fontSize: 10, fontWeight: '700'},
  header: {height: 68, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: colors.border},
  headerActions: {flexDirection: 'row', alignItems: 'center', gap: 7},
  headerCenter: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3},
  headerTitle: {alignItems: 'center'},
  headerHistory: {flexDirection: 'row', gap: 12},
  headerIcon: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: 'rgba(255,255,255,.055)'},
  headerEyebrow: {color: colors.primary, fontSize: 8, fontWeight: '800', letterSpacing: 1.4},
  title: {color: colors.text, fontSize: 16, fontWeight: '800', letterSpacing: .3, marginTop: 1},
  button: {minHeight: 44, justifyContent: 'center', backgroundColor: colors.card, borderRadius: radii.medium, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: colors.border},
  buttonText: {color: colors.text, fontSize: 12, fontWeight: '600'},
  selected: {backgroundColor: colors.primaryMuted, borderColor: colors.primary},
  disabled: {opacity: .4},
  compareRow: {height: 48, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  compare: {paddingHorizontal: 12, paddingVertical: 7, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card},
  status: {color: colors.textSecondary, fontSize: 12},
  statusPill: {paddingHorizontal: 11, paddingVertical: 6, borderRadius: radii.pill, backgroundColor: 'rgba(255,255,255,0.055)'},
  splitCompareBar: {flex: 1, maxWidth: 120, height: 44, justifyContent: 'center', marginHorizontal: 8},
  splitCompareFill: {height: 4, borderRadius: 2, backgroundColor: colors.primary},
  splitCompareThumb: {position: 'absolute', marginLeft: -8, width: 16, height: 16, borderRadius: 8, backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primary},
  categories: {gap: 7, paddingHorizontal: 14, paddingVertical: 7},
  category: {paddingHorizontal: 12, paddingVertical: 7, borderRadius: 15, backgroundColor: '#20262C', borderWidth: 1, borderColor: '#343C43'},
  filters: {gap: 9, paddingHorizontal: 14, paddingVertical: 7},
  filterTools: {minHeight: 176},
  filterCard: {width: 76, height: 78, alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 16, backgroundColor: '#20262C', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)'},
  filterFavorite: {position: 'absolute', zIndex: 2, top: 4, right: 7, color: colors.primarySoft, fontSize: 12},
  filterSwatch: {width: 50, height: 36, borderRadius: 7, overflow: 'hidden', backgroundColor: '#3c464d'},
  filterPlaceholder: {color: '#FFF0CF', fontSize: 16, fontWeight: '700', textAlign: 'center', lineHeight: 36},
  adjustValue: {color: '#fff', textAlign: 'center', fontSize: 12, fontVariant: ['tabular-nums']},
  strengthControl: {paddingHorizontal: 18, paddingVertical: 10, gap: 8},
  strengthBar: {height: 44, justifyContent: 'center', borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.025)'},
  strengthFill: {position: 'absolute', left: 0, height: 5, borderRadius: 3, backgroundColor: '#D7B978'},
  strengthThumb: {position: 'absolute', marginLeft: -10, width: 20, height: 20, borderRadius: 10, backgroundColor: '#FFF0CF', borderWidth: 2, borderColor: '#9A7B42', shadowColor: '#D7B978', shadowOpacity: .5, shadowRadius: 5, elevation: 4},
  adjustments: {gap: 10, padding: 14},
  cropTools: {minHeight: 112, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 14},
  cropToolsScroll: {maxHeight: 300},
  cropGroupLabel: {width: '100%', color: colors.textSecondary, textAlign: 'center', fontSize: 11, marginTop: 2},
  cropSliderRow: {width: '100%', paddingHorizontal: 8, gap: 2},
  adjustmentCard: {width: 190, padding: 12, gap: 9, borderRadius: 14, backgroundColor: '#202830'},
  adjustmentSlider: {height: 44, justifyContent: 'center'},
  adjustmentTrack: {position: 'absolute', left: 0, right: 0, height: 4, borderRadius: 2, backgroundColor: '#46515A'},
  adjustmentFill: {position: 'absolute', height: 4, borderRadius: 2, backgroundColor: colors.primary},
  straightenFillBase: {left: '50%'},
  metadataToggle: {minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radii.medium, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card},
  metadataToggleActive: {borderColor: colors.primary, backgroundColor: colors.primaryMuted},
  metadataToggleWarning: {borderColor: '#E5A35E', backgroundColor: 'rgba(139,79,28,.22)'},
  metadataTitle: {color: colors.text, fontSize: 13, fontWeight: '800'},
  metadataDescription: {color: colors.textSecondary, fontSize: 11, lineHeight: 16},
  metadataState: {color: colors.primarySoft, fontSize: 12, fontWeight: '900'},
  adjustmentFillPositive: {left: '50%'},
  adjustmentThumb: {position: 'absolute', marginLeft: -10, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.primarySoft, borderWidth: 2, borderColor: colors.primary},
  retouchTools: {position: 'absolute', left: 0, right: 0, zIndex: 20, marginHorizontal: 10, flexGrow: 0, borderRadius: 22, backgroundColor: '#181D22', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', shadowColor: '#000', shadowOpacity: .55, shadowRadius: 18, elevation: 18},
  retouchToolsContent: {paddingBottom: 22, gap: 8},
  sheetHandleArea: {height: 30, alignItems: 'center', justifyContent: 'center'},
  sheetHandle: {width: 42, height: 5, borderRadius: 3, backgroundColor: '#667078'},
  retouchHeader: {paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  retouchEyebrow: {color: '#887450', fontSize: 9, fontWeight: '700', letterSpacing: 1.4},
  retouchTitle: {color: '#FFF', fontSize: 18, fontWeight: '800', marginTop: 2},
  retouchMessage: {color: '#AAB2B9', fontSize: 11, paddingHorizontal: 16},
  faceBadge: {paddingHorizontal: 10, paddingVertical: 6, borderRadius: 13, backgroundColor: '#242B31', borderWidth: 1, borderColor: '#343C43'},
  faceBadgeReady: {backgroundColor: 'rgba(215,185,120,0.12)', borderColor: 'rgba(215,185,120,0.5)'},
  faceBadgeText: {color: '#FFF0CF', fontSize: 10, fontWeight: '700'},
  retouchOptions: {gap: 8, paddingHorizontal: 14},
  faceSelector: {gap: 8, paddingHorizontal: 14},
  retouchStatus: {color: '#D7B978', fontSize: 10, paddingHorizontal: 16},
  viewportControls: {marginHorizontal: 12, paddingHorizontal: 11, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderRadius: 13, backgroundColor: 'rgba(255,255,255,.035)'},
  viewportHint: {flex: 1, color: colors.textMuted, fontSize: 10},
  viewportActions: {flexDirection: 'row', gap: 6},
  oneTapBeauty: {marginHorizontal: 12, minHeight: 66, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 17, borderWidth: 1, borderColor: 'rgba(215,185,120,.42)', backgroundColor: colors.primaryMuted},
  oneTapIcon: {width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(215,185,120,.38)', backgroundColor: 'rgba(215,185,120,.12)'},
  oneTapCopy: {flex: 1, marginHorizontal: 10},
  oneTapTitle: {color: colors.primarySoft, fontSize: 14, fontWeight: '900'},
  oneTapDescription: {color: colors.textSecondary, fontSize: 10, lineHeight: 14, marginTop: 2},
  oneTapAction: {color: colors.primary, fontSize: 12, fontWeight: '900'},
  beautyScopeRow: {marginHorizontal: 12, paddingHorizontal: 12, paddingVertical: 8, gap: 6, borderRadius: 14, backgroundColor: 'rgba(255,255,255,.035)'},
  retouchToolList: {gap: 8, paddingHorizontal: 12, paddingVertical: 3},
  retouchCategoryList: {gap: 7, paddingHorizontal: 12, paddingTop: 3},
  retouchToolCard: {width: 94, minHeight: 58, justifyContent: 'center', paddingHorizontal: 11, paddingVertical: 9, borderRadius: 15, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card},
  retouchToolCardActive: {borderColor: colors.primary, backgroundColor: colors.primaryMuted},
  retouchToolName: {color: colors.text, fontSize: 13, fontWeight: '800'},
  retouchToolNameActive: {color: colors.primarySoft},
  retouchToolDescription: {color: colors.textMuted, fontSize: 10, marginTop: 3},
  retouchSlider: {marginHorizontal: 12, paddingHorizontal: 12, paddingVertical: 7, gap: 2, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.035)'},
  healPanel: {marginHorizontal: 12, padding: 13, gap: 6, borderRadius: 15, borderWidth: 1, borderColor: 'rgba(215,185,120,.22)', backgroundColor: colors.primaryMuted},
  healActions: {flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 3},
  sliderLabelRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  sliderValueActions: {flexDirection: 'row', alignItems: 'center', gap: 9},
  sliderLabel: {color: '#E8ECEF', fontSize: 12, fontWeight: '600'},
  sliderValue: {color: '#FFF0CF', fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums']},
  sliderReset: {paddingHorizontal: 8, paddingVertical: 4, borderRadius: 9, backgroundColor: 'rgba(255,255,255,.06)'},
  sliderResetText: {color: colors.textSecondary, fontSize: 10, fontWeight: '700'},
  retouchHint: {color: '#727C84', fontSize: 10, paddingHorizontal: 16, paddingTop: 2},
  retouchWarning: {color: '#E8A0A0', fontSize: 11, lineHeight: 16, paddingHorizontal: 16},
  adjustmentName: {color: '#fff0cf', fontWeight: '700'},
  bottomTabs: {zIndex: 30, marginTop: 'auto', paddingTop: 8, flexDirection: 'row', justifyContent: 'space-evenly', borderTopWidth: 1, borderColor: 'rgba(215,185,120,0.14)', backgroundColor: colors.surface, borderTopLeftRadius: radii.large, borderTopRightRadius: radii.large, shadowColor: '#000', shadowOpacity: .45, shadowRadius: 16, elevation: 18},
  editorTab: {width: 48, height: 50, alignItems: 'center', justifyContent: 'center', gap: 3},
  editorTabLabel: {color: '#AAB2B9', fontSize: 10, fontWeight: '500'},
  editorTabLabelActive: {color: '#FFF0CF', fontWeight: '700'},
  editorIndicator: {position: 'absolute', bottom: 0, width: 20, height: 2, borderRadius: 2, backgroundColor: '#D7B978'},
  modalBackdrop: {flex: 1, justifyContent: 'flex-end', padding: 18, backgroundColor: 'rgba(0,0,0,.58)'},
  moreMenu: {gap: 10, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface},
  moreMenuTitle: {color: colors.text, fontSize: 16, fontWeight: '800'},
  moreMenuDanger: {minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: 'rgba(220,82,82,.15)', borderWidth: 1, borderColor: 'rgba(220,82,82,.45)'},
  moreMenuDangerText: {color: colors.danger, fontWeight: '800'},
  moreMenuCancel: {minHeight: 44, alignItems: 'center', justifyContent: 'center'},
  exportBackdrop: {flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,.68)'},
  exportCard: {width: '100%', maxWidth: 320, alignItems: 'center', gap: 13, padding: 24, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong},
  exportTitle: {color: colors.text, fontSize: 17, fontWeight: '900'},
  exportProgress: {color: colors.primarySoft, fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums']},
  exportTrack: {width: '100%', height: 6, overflow: 'hidden', borderRadius: 3, backgroundColor: colors.border},
  exportFill: {height: '100%', backgroundColor: colors.primary},
  exportCancel: {minHeight: 44, justifyContent: 'center', paddingHorizontal: 18, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border},
});
