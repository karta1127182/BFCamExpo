import AsyncStorage from '@react-native-async-storage/async-storage';
import {initialGeometry, type ExportOptions, type HealSpot, type ManualBrushStroke, type ManualWarpStroke, type PhotoAdjustments, type PhotoGeometry} from '../filters';

export const EDITOR_DRAFT_KEY = '@bfcam/editor-draft/v3';
export const LEGACY_EDITOR_DRAFT_KEYS = ['@bfcam/editor-draft/v2', '@bfcam/editor-draft/v1'] as const;
export const LEGACY_EDITOR_DRAFT_KEY = LEGACY_EDITOR_DRAFT_KEYS[1];
export const CURRENT_EDITOR_DRAFT_VERSION = 3;

export type EditorFaceValues = {smoothing: number; whitening: number; rosy: number; brightEyes: number; teethWhitening: number; darkCircle: number; slimFace: number; chin: number; largeEyes: number; smallNose: number};
export type EditorEditState = {filterIndex: number; strength: number; adjustments: PhotoAdjustments; geometry: PhotoGeometry; oneTapEnabled: boolean; beautyIntensity: number; feather: number; retouchByFace: Record<number, EditorFaceValues>; healSpots: HealSpot[]; brushStrokes: ManualBrushStroke[]; warpStrokes: ManualWarpStroke[]};
export type EditorDraft = {version: 3; path: string; edit: EditorEditState; exportQuality: ExportOptions['quality']; exportMaxDimension: ExportOptions['maxDimension']; preserveMetadata: boolean; includeLocation: boolean; updatedAt: number};

type DraftRecord = Record<string, unknown> & {version?: unknown; edit?: unknown};

function migrateV1ToV2(draft: DraftRecord): DraftRecord {
  const edit = draft.edit && typeof draft.edit === 'object' ? draft.edit as Record<string, unknown> : {};
  const geometry = edit.geometry && typeof edit.geometry === 'object' ? edit.geometry as Partial<PhotoGeometry> : {};
  return {
    ...draft,
    version: 2,
    edit: {
      ...edit,
      beautyIntensity: 1,
      feather: 1,
      geometry: {...initialGeometry, ...geometry},
    },
  };
}

function migrateV2ToV3(draft: DraftRecord): DraftRecord {
  return {...draft, version: 3, preserveMetadata: false, includeLocation: false};
}

export function migrateEditorDraft(value: unknown): DraftRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  let draft = value as DraftRecord;
  if (draft.version === 1) draft = migrateV1ToV2(draft);
  if (draft.version === 2) draft = migrateV2ToV3(draft);
  if (draft.version !== CURRENT_EDITOR_DRAFT_VERSION) return null;
  return draft;
}

export function parseEditorDraft(value: unknown): EditorDraft | null {
  const migrated = migrateEditorDraft(value);
  if (!migrated) return null;
  const draft = migrated as Partial<Omit<EditorDraft, 'version'>> & {version?: number};
  const edit = draft.edit as Partial<EditorEditState> | undefined;
  if (typeof draft.path !== 'string' || !draft.path || !edit || typeof edit.filterIndex !== 'number' || typeof edit.strength !== 'number' || !edit.adjustments || !edit.geometry || !Array.isArray(edit.healSpots) || !Array.isArray(edit.brushStrokes) || !Array.isArray(edit.warpStrokes)) return null;
  return {
    version: 3,
    path: draft.path,
    edit: {
      ...(edit as EditorEditState),
      beautyIntensity: Math.max(0, Math.min(1.5, Number.isFinite(edit.beautyIntensity) ? edit.beautyIntensity! : 1)),
      feather: Math.max(0, Math.min(1, Number.isFinite(edit.feather) ? edit.feather! : 1)),
      geometry: {
        ...initialGeometry,
        ...edit.geometry,
        straighten: Math.max(-15, Math.min(15, Number.isFinite(edit.geometry.straighten) ? edit.geometry.straighten! : 0)),
        perspectiveVertical: Math.max(-1, Math.min(1, Number.isFinite(edit.geometry.perspectiveVertical) ? edit.geometry.perspectiveVertical! : 0)),
        perspectiveHorizontal: Math.max(-1, Math.min(1, Number.isFinite(edit.geometry.perspectiveHorizontal) ? edit.geometry.perspectiveHorizontal! : 0)),
        cropZoom: Math.max(1, Math.min(3, Number.isFinite(edit.geometry.cropZoom) ? edit.geometry.cropZoom! : 1)),
        cropOffsetX: Math.max(-1, Math.min(1, Number.isFinite(edit.geometry.cropOffsetX) ? edit.geometry.cropOffsetX! : 0)),
        cropOffsetY: Math.max(-1, Math.min(1, Number.isFinite(edit.geometry.cropOffsetY) ? edit.geometry.cropOffsetY! : 0)),
      },
    },
    exportQuality: draft.exportQuality === 85 || draft.exportQuality === 100 ? draft.exportQuality : 95,
    exportMaxDimension: draft.exportMaxDimension === 2048 || draft.exportMaxDimension === 4096 ? draft.exportMaxDimension : null,
    preserveMetadata: draft.preserveMetadata === true,
    includeLocation: draft.preserveMetadata === true && draft.includeLocation === true,
    updatedAt: typeof draft.updatedAt === 'number' ? draft.updatedAt : Date.now(),
  };
}

export async function loadEditorDraft() {
  const current = await AsyncStorage.getItem(EDITOR_DRAFT_KEY);
  let stored = current;
  if (!stored) {
    for (const key of LEGACY_EDITOR_DRAFT_KEYS) {
      stored = await AsyncStorage.getItem(key);
      if (stored) break;
    }
  }
  if (!stored) return null;
  try {
    const parsed = parseEditorDraft(JSON.parse(stored));
    if (!parsed) {
      await clearEditorDraft();
      return null;
    }
    if (!current) {await AsyncStorage.setItem(EDITOR_DRAFT_KEY, JSON.stringify(parsed)); await Promise.all(LEGACY_EDITOR_DRAFT_KEYS.map(key => AsyncStorage.removeItem(key)));}
    return parsed;
  }
  catch {
    await clearEditorDraft();
    return null;
  }
}

export async function saveEditorDraft(draft: EditorDraft) {
  await AsyncStorage.setItem(EDITOR_DRAFT_KEY, JSON.stringify(draft));
}

export async function clearEditorDraft() {
  await Promise.all([EDITOR_DRAFT_KEY, ...LEGACY_EDITOR_DRAFT_KEYS].map(key => AsyncStorage.removeItem(key)));
}
