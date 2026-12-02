import {Alert, Pressable, Text, View} from '../../i18n/components';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {ExportOptions, PhotoGeometry, RetouchSettings} from '../../filters';
import {saveEditedPhoto} from '../../filters/saveFilteredPhoto';
import {ActivityIndicator, AppState, Animated, Vibration, Linking, StyleSheet, useWindowDimensions} from 'react-native';
import {ChevronDown, Images} from 'lucide-react-native';
import {CameraView, useCameraPermissions, useMicrophonePermissions} from 'expo-camera';
import {File} from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {LibraryPicker, QuickStart} from '../../components/Camera/LibraryAndOnboarding';
import {prepareEditorImage, removeEditorFile, cleanupEditorFiles, editorRuntime, type PreparedImage} from '../../utils/editorFiles';
import {loadEditorDraft, saveEditorDraft, clearEditorDraft, type EditorDraft} from '../../store/editorDraft';
import {markExportStarted, clearExportRecovery, consumeExportRecovery} from '../../store/exportRecovery';
import {
  Album,
  Asset,
  requestPermissionsAsync,
} from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import {CameraPreview, type ZoomCapabilities} from '../../components/Camera/CameraPreview';
import {useVideoRecording} from '../../hooks/useVideoRecording';
import {VideoControls} from '../../components/Camera/VideoControls';
import {CameraControls} from '../../components/CameraControls/CameraControls';
import {CompositionOverlay} from '../../components/CompositionOverlay/CompositionOverlay';
import {RecommendationPanel} from '../../components/RecommendationPanel/RecommendationPanel';
import {EditorScreen} from '../EditorScreen/EditorScreen';
import {useCameraZoom} from '../../hooks/useCameraZoom';
import {compositionTemplates} from '../../templates';
import {poseCatalog} from '../../silhouettes/catalog';
import {guidedScenes, guidedSceneTemplateIndex} from '../../scenarios/guidedCapture';
import {resolveScenario, type ScenarioPreset} from '../../scenarios';
import type {SilhouetteDefinition} from '../../types/composition';
import type {
  CompositionRecommendation,
  NormalizedFaceBounds,
} from '../../utils/compositionRecommender';
import {
  calculateSmartSilhouette,
  smoothSmartSilhouette,
  normalizeFaceBounds,
  recommendFaceCompositions,
} from '../../utils/compositionRecommender';
import {detectFaces} from '../../utils/faceDetection';
import {friendlyCameraError} from '../../utils/cameraErrors';
import {fallbackCameraCapabilities} from '../../utils/cameraCapabilities';
import {cameraZoomOptions, normalizeRotation} from '../../utils/zoom';
import {filters} from '../../filters';
import {
  defaultCameraPreferences,
  type RecordingResolution,
  loadCameraPreferences,
  saveCameraPreferences,
} from '../../store/cameraPreferences';
import {
  detectPose,
} from '../../utils/poseDetection';
import {detectScene, stabilizeSceneHistory, assessFoodComposition, foodSceneObjects, type SceneRecommendation, type SceneObjectBox} from '../../utils/sceneDetection';
import {stabilizeFaceHistory, assessLiveComposition, resolveSmartSubject} from '../../utils/smartComposition';
import {analyzeScene, buildLiveCompositionHint} from '../../utils/sceneAnalysis';
import {compositionPlacementForPose} from '../../utils/posePlacement';
import {foodAngleFromGravity, normalizeFoodComposition, type FoodAngle, type FoodComposition} from '../../utils/foodComposition';
import {usePremiumTrial} from '../../hooks/usePremiumTrial';
import {PremiumTrialPanel} from '../../components/PremiumTrialPanel';
import {Platform} from 'react-native';
import {createLiveComposition, updateLiveComposition} from '../../utils/liveComposition';
import {readCompositionFrame} from '../../utils/compositionFrame';
import {compositionGuidance} from '../../utils/sceneComposition';
import {detectedSkeleton, traceObjectEdges, type SmartSubjectGeometry} from '../../utils/smartSubjectGeometry';
import {buildSubjectRecommendations} from '../../utils/subjectComposition';

function toFileUri(path: string) {
  return path.startsWith('file://') ? path : `file://${path}`;
}

function deleteTemporaryPhoto(path: string | null | undefined) {
  if (!path) {
    return;
  }

  try {
    const file = new File(toFileUri(path));
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Cache cleanup must never hide the result of saving, sharing, or canceling.
  }
}

async function saveToBFCamAlbum(path: string) {
  const permission = await requestPermissionsAsync(false, ['photo']);

  if (!permission.granted) {
    throw new Error('需要相簿權限才能儲存照片。');
  }

  const asset = await Asset.create(toFileUri(path));
  const targetAlbum = await Album.get('BFCam');

  if (targetAlbum) {
    await targetAlbum.add(asset);
  } else {
    await Album.create('BFCam', [asset], true);
  }
}

export function CameraScreen() {
  const premium = usePremiumTrial();
  const photoAccess = useRef({photoId: '', usedSmartComposition: false});
  const premiumPanel = <PremiumTrialPanel bannerVisible={false} remaining={premium.remaining} status={premium.status} billing={premium.billing} visible={premium.plansVisible} onOpen={() => premium.setPlansVisible(true)} onClose={() => premium.setPlansVisible(false)} onRetry={premium.reload} />;
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [videoDockHeight, setVideoDockHeight] = useState(0);
  const [photoDockHeight, setPhotoDockHeight] = useState(0);
  const [preferencesHydrated, setPreferencesHydrated] = useState(false);

  const readyRef = useRef(false);
  const captureLock = useRef(false);
  const permissionRequestedRef = useRef(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraSession, setCameraSession] = useState(0);
  const [selectedLens, setSelectedLens] = useState<string | undefined>();
  const [cameraError, setCameraError] = useState('');
  const [zoomCapabilities, setZoomCapabilities] = useState<ZoomCapabilities>(fallbackCameraCapabilities);
  const cameraRef = useRef<CameraView>(null);
  const [recordingResolution, setRecordingResolution] = useState(defaultCameraPreferences.recordingResolution);
  const [videoMode, setVideoMode] = useState(false);
  const [videoGuides, setVideoGuides] = useState(true);
  const guidesEnabled = useRef(true);
  const [videoHint, setVideoHint] = useState('');
  const microphoneRequest = useRef(false);
  const [videoAudio, setVideoAudio] = useState(false);
  const [microphone, requestMicrophone] = useMicrophonePermissions();
  const video = useVideoRecording(cameraRef, captureLock, appActive && videoMode);

  const markStopped = useCallback(() => {
    readyRef.current = false;
    setCameraReady(false);
  }, []);

  const markConfigured = useCallback(() => {
    readyRef.current = true;
    setCameraReady(true);
    setCameraError('');
  }, []);

  const handleCameraError = useCallback((error: Error) => {
    readyRef.current = false;
    setCameraReady(false);
    const message = error.message ?? '';
    if (selectedLens) {
      setSelectedLens(undefined);
      setCameraSession(value => value + 1);
      setFlashEnabled(false);
      Alert.alert('鏡頭切換失敗', '已切回預設鏡頭，請等畫面就緒後再拍攝。');
      return;
    }
    setFlashEnabled(false);
    setCameraError(
      message.includes('Camera is disabled') || message.includes('device policy')
        ? '相機目前被系統停用，請確認相機權限、隱私開關，並關閉其他正在使用相機的 App。'
        : message.split('\n')[0],
    );
  }, [selectedLens]);

  const [filterIndex, setFilterIndex] = useState(0);
  const [activeScenarioId, setActiveScenarioId] =
    useState<string | null>(null);

  const [filterStrength, setFilterStrength] = useState(1);
  const [position, setPosition] =
    useState<'back' | 'front'>('back');

  const [flashEnabled, setFlashEnabled] = useState(false);

  const [guideVisible, setGuideVisible] = useState(true);
  const [silhouetteVisible, setSilhouetteVisible] = useState(true);
  const [silhouetteLocked, setSilhouetteLocked] = useState(true);

  const [followZoom, setFollowZoom] = useState(false);

  const [pose, setPose] =
    useState<SilhouetteDefinition['variant']>('full-body');
  const [poseSelectionRevision, setPoseSelectionRevision] = useState(0);
  const [foodComposition, setFoodComposition] = useState<FoodComposition | null>(null);

  const [
    silhouetteRotationOffset,
    setSilhouetteRotationOffset,
  ] = useState(0);

  const [silhouetteResetKey, setSilhouetteResetKey] = useState(0);
  const [overlayOpacity, setOverlayOpacity] = useState(0.4);
  const [templateIndex, setTemplateIndex] = useState(0);
  const currentTemplateIndex = useRef(templateIndex);
  useEffect(() => {currentTemplateIndex.current = templateIndex;}, [templateIndex]);
  const [silhouetteAnchor, setSilhouetteAnchor] = useState(() => ({
    x: compositionTemplates[0].silhouette.x,
    y: compositionTemplates[0].silhouette.y,
  }));
  const [autoSilhouetteSize, setAutoSilhouetteSize] = useState<{
    width: number;
    height: number;
  } | null>(null);

  const [isCapturing, setIsCapturing] = useState(false);
  const [isDetecting, setIsDetecting] = useState(false);

  /**
   * 是否目前正在使用「智慧構圖」。
   *
   * 不直接用 guideVisible / silhouetteVisible 判斷，
   * 因為使用者也可能手動使用構圖或輪廓。
   */
  const [smartCompositionActive, setSmartCompositionActive] =
    useState(false);
  const [smartHint, setSmartHint] = useState('');
  const [trackPeople, setTrackPeople] = useState(false);
  const [smartScene, setSmartScene] = useState('unknown');
  const [foodObjects, setFoodObjects] = useState<SceneObjectBox[]>([]);
  const [smartReady, setSmartReady] = useState(false);
  const [autoCaptureEnabled, setAutoCaptureEnabled] = useState(false);
  const [captureDelaySeconds, setCaptureDelaySeconds] = useState<0 | 3 | 10>(0);
  const [countdown, setCountdown] = useState(0);
  const [levelAngle, setLevelAngle] = useState<number | null>(null);
  const [foodAngle, setFoodAngle] = useState<FoodAngle>();
  const levelRef = useRef<number | null>(null);
  const readyStreak = useRef(0);
  const [analysisRevision, setAnalysisRevision] = useState(0);
  const shutterOpacity = useRef(new Animated.Value(0)).current;
  const wasReady = useRef(false);
  useEffect(() => {
    if (smartReady && !wasReady.current) Vibration.vibrate(24);
    wasReady.current=smartReady;
  }, [smartReady]);
  useEffect(() => () => {shutterOpacity.stopAnimation();}, [shutterOpacity]);
  const manualRecommendation = useRef(false);
  const smartRecommendation = useRef<CompositionRecommendation | null>(null);
  const smartPersonCount = useRef(0);
  const lastAnalysisAt = useRef(0);
  const lastAutoAt = useRef(0);
  const countdownTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const captureRequest = useRef<() => void>(() => undefined);


  const [detectedFaces, setDetectedFaces] =
    useState<NormalizedFaceBounds[]>([]);

  const [subjectGeometry, setSubjectGeometry] =
    useState<SmartSubjectGeometry | null>(null);

  const [recommendations, setRecommendations] =
    useState<CompositionRecommendation[]>([]);

  const [pendingPhotoPath, setPendingPhotoPath] =
    useState<string | null>(null);

  const [preparedImage, setPreparedImage] = useState<PreparedImage | null>(null);
  const [restoredDraft, setRestoredDraft] = useState<EditorDraft | null>(null);
  const [sourceKind, setSourceKind] = useState<'camera' | 'library' | 'draft'>('camera');
  const [libraryVisible, setLibraryVisible] = useState(false);
  const [onboardingVisible, setOnboardingVisible] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const exportLock = useRef(false);
  const exportAbort = useRef<AbortController | null>(null);
  const openEditor = useCallback(async (uri: string, kind: 'camera' | 'library') => {
    const prepared = await prepareEditorImage(uri);
    photoAccess.current = {photoId: prepared.path, usedSmartComposition: kind === 'camera' && photoAccess.current.usedSmartComposition};
    setPreparedImage(prepared); setRestoredDraft(null); setSourceKind(kind);
    markStopped(); setPendingPhotoPath(prepared.path);
  }, [markStopped]);
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem('@bfcam/onboarding/v1').then(value => {if (active && !value) setOnboardingVisible(true);});
    void Promise.all([loadEditorDraft(), consumeExportRecovery()]).then(async ([draft, recovery]) => {
      if (!active) return;
      if (draft) {
        if (new File(toFileUri(draft.path)).exists) {
          const prepared = await prepareEditorImage(toFileUri(draft.path));
          if (!active) {removeEditorFile(prepared.path);removeEditorFile(prepared.previewPath);return;}
          // Keep the restored draft and source referring to the same owned file.
          await saveEditorDraft({...draft, path: prepared.path});
          setPreparedImage(prepared); setRestoredDraft({...draft, path: prepared.path});
          photoAccess.current = {photoId: draft.photoId ?? draft.path, usedSmartComposition: draft.usedSmartComposition === true};
          setSourceKind('draft'); setPendingPhotoPath(prepared.path);
          removeEditorFile(draft.path);
          if (recovery?.sourcePath === draft.path) Alert.alert('已恢復編輯', '上次輸出未完成，請重新儲存或分享。');
        } else await clearEditorDraft();
      }
      cleanupEditorFiles(draft?.path);
    }).catch(() => {if (active) Alert.alert('草稿無法恢復', '請重新開啟照片。');});
    return () => {active = false;};
  }, []);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isSharingEdit, setIsSharingEdit] = useState(false);

  const [permission, requestPermission] = useCameraPermissions();

  useEffect(() => {
    setZoomCapabilities(fallbackCameraCapabilities);
  }, [position]);

  /**
   * 載入相機設定
   */
  useEffect(() => {
    let active = true;

    loadCameraPreferences()
      .then(preferences => {
        if (!active) {
          return;
        }

        const nextTemplateIndex =
          compositionTemplates.findIndex(
            item => item.id === preferences.templateId,
          );

        const nextFilterIndex = filters.findIndex(
          item => item.name === preferences.filterName,
        );

        setTemplateIndex(
          nextTemplateIndex >= 0 ? nextTemplateIndex : 0,
        );
        const hydratedTemplate = compositionTemplates[nextTemplateIndex >= 0 ? nextTemplateIndex : 0];
        const guidedScene = guidedScenes.find(scene => scene.id === preferences.activeScenarioId);
        const guidedPose = guidedScene && poseCatalog.find(item => item.id === preferences.pose);
        setSilhouetteAnchor(guidedPose
          ? compositionPlacementForPose(guidedPose, hydratedTemplate.silhouette)
          : {x: hydratedTemplate.silhouette.x, y: hydratedTemplate.silhouette.y});

        setPose(preferences.pose);
        setRecordingResolution(preferences.recordingResolution);
        setFoodComposition(preferences.foodComposition ?? null);

        setFilterIndex(
          nextFilterIndex >= 0 ? nextFilterIndex : 0,
        );

        setFilterStrength(preferences.filterStrength);

        setGuideVisible(preferences.guideVisible);
        setSilhouetteVisible(preferences.silhouetteVisible);

        setOverlayOpacity(preferences.overlayOpacity);
        setFollowZoom(preferences.followZoom);

        setActiveScenarioId(preferences.activeScenarioId);

        /**
         * 智慧構圖狀態不保存。
         * 每次重新進相機，都視為沒有正在使用智慧構圖。
         */
        setSmartCompositionActive(false);
        setDetectedFaces([]);
        setSubjectGeometry(null);
        setRecommendations([]);

        setSilhouetteResetKey(value => value + 1);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) {
          setPreferencesHydrated(true);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  /**
   * 儲存相機設定
   */
  useEffect(() => {
    if (!preferencesHydrated) {
      return;
    }

    saveCameraPreferences({
      version: 1,
      recordingResolution,

      templateId:
        compositionTemplates[templateIndex].id,

      pose,

      filterName:
        filters[filterIndex]?.name ?? filters[0].name,

      filterStrength,

      guideVisible,
      silhouetteVisible,
      overlayOpacity,
      followZoom,
      activeScenarioId,
      foodComposition,
    }).catch(() => undefined);
  }, [
    foodComposition,
    activeScenarioId,
    filterIndex,
    filterStrength,
    followZoom,
    guideVisible,
    overlayOpacity,
    pose,
    preferencesHydrated,
    recordingResolution,
    silhouetteVisible,
    templateIndex,
  ]);

  /**
   * 相機權限
   */
  useEffect(() => {
    if (
      permission &&
      !permission.granted &&
      permission.canAskAgain &&
      !permissionRequestedRef.current
    ) {
      permissionRequestedRef.current = true;
      requestPermission().catch(() => undefined);
    }
  }, [permission, requestPermission]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      const active = state === 'active';
      setAppActive(active);
      if (!active && !videoMode) {
        readyRef.current = false;
        setCameraReady(false);
        setFlashEnabled(false);
      }
    });
    return () => subscription.remove();
  }, [videoMode]);

  const minimumZoom = zoomCapabilities.minimum;
  const maximumZoom = zoomCapabilities.maximum;
  const zoomDisplayFactor = zoomCapabilities.displayFactor;

  const initialZoom = Math.min(
    Math.max(1, minimumZoom),
    maximumZoom,
  );

  const {pinchGesture, setZoom, zoom, zoomLevel} = useCameraZoom(
    minimumZoom,
    maximumZoom,
    initialZoom,
  );

  const zoomOptions = useMemo(() => {
    if (!zoomCapabilities.nativeControls) return [];
    return cameraZoomOptions(minimumZoom, maximumZoom, zoomDisplayFactor);
  }, [maximumZoom, minimumZoom, zoomDisplayFactor, zoomCapabilities.nativeControls]);

  useEffect(() => {
    if (videoMode || !smartCompositionActive || !appActive || pendingPhotoPath || libraryVisible || onboardingVisible || (flashEnabled && !zoomCapabilities.previewFrames)) {setSmartReady(false);readyStreak.current=0;if(flashEnabled&&!zoomCapabilities.previewFrames)setSmartHint('此鏡頭使用照片分析，開啟閃光燈時請手動拍攝，或關閉閃光燈恢復分析。');return;}
    let cancelled=false, analyzing=false;
    const faceHistory: NormalizedFaceBounds[][]=[];
    const sceneHistory: SceneRecommendation[]=[];
    let lastPerson=0;
    let subjectBefore: string | undefined;
    const analyze=async () => {
      if (!readyRef.current || captureLock.current || analyzing) return;
      analyzing=true; let snapshotLocked=false; let uri: string|undefined;
      try {
        if (zoomCapabilities.previewFrames) {
          uri=await cameraRef.current?.previewBFCamAsync() ?? undefined;
        } else {
          captureLock.current=true;snapshotLocked=true;
          const photo=await cameraRef.current?.takePictureAsync({quality:.4,shutterSound:false});uri=photo?.uri;
          captureLock.current=false;snapshotLocked=false;
        }
        if (!uri || cancelled)return;
        const [faceResult,poseResult,sceneResult]=await Promise.allSettled([detectFaces(uri),detectPose(uri),detectScene(uri)]);
        if(cancelled)return;
        const result=faceResult.status==='fulfilled'?faceResult.value:null;
        const nextPose=poseResult.status==='fulfilled'?poseResult.value:null;
        const scene=sceneResult.status==='fulfilled'?sceneResult.value:null;
        const raw=result?normalizeFaceBounds(result.faces.map(face=>face.bounds),result.width,result.height):[];
        faceHistory.push(raw);if(faceHistory.length>3)faceHistory.shift();
        const faces=stabilizeFaceHistory(faceHistory)??raw;
        if(faces.length)lastPerson=Date.now();
        const subject=resolveSmartSubject(faces.length>0,Boolean(nextPose?.complete),scene);
        let nextReady=false;
        if(subject==='person' || (Date.now()-lastPerson<3000 && subjectBefore==='person')) {
          const enteringPerson=subjectBefore!=='person';
          if (enteringPerson) {
            sceneHistory.length = 0;
            readyStreak.current = 0;
            setFoodObjects([]);
          }
          setSmartScene('person');subjectBefore='person';
          setDetectedFaces(faces);
          const skeleton = detectedSkeleton(nextPose);
          const width = result?.width ?? scene?.imageWidth ?? 0;
          const height = result?.height ?? scene?.imageHeight ?? 0;
          setSubjectGeometry(skeleton && width > 0 && height > 0 ? {pose: skeleton, width, height, edges: []} : null);
          const personCount = Math.max(1, faces.length);
          if((enteringPerson || smartPersonCount.current !== personCount) && !manualRecommendation.current){
            if (enteringPerson || smartPersonCount.current !== personCount) smartRecommendation.current = null;
            smartPersonCount.current = personCount;
            const proposed=smartRecommendation.current ? [smartRecommendation.current] : buildSubjectRecommendations({faces:result?.faces.map(face=>face.bounds)??[],width:result?.width??scene?.imageWidth??0,height:result?.height??scene?.imageHeight??0,pose:nextPose,labels:scene?.labels??[],objects:scene?.objects??[],mirrored:false});
            setRecommendations(proposed);
            const best=proposed[0];
            if(best){
              smartRecommendation.current = best;
              const target=best.silhouette??compositionTemplates[best.templateIndex].silhouette;
              setSilhouetteAnchor({x:target.x,y:target.y});
              if(best.templateIndex!==currentTemplateIndex.current)setTemplateIndex(best.templateIndex);
            }
          }
          const assessment=assessLiveComposition(faces,compositionTemplates[currentTemplateIndex.current]);
          nextReady=assessment.status==='ready';
          setSmartHint(compositionGuidance(faces, skeleton, smartRecommendation.current?.silhouette));
        } else if (scene) {
          sceneHistory.push(scene);
          if (sceneHistory.length > 3) sceneHistory.shift();
          const stable = stabilizeSceneHistory(sceneHistory);
          const candidate = stable ?? scene;
          const sceneChanged = subjectBefore !== candidate.scene;
          const frame = await readCompositionFrame(uri);
          if (cancelled) return;
          if (sceneChanged) {
            faceHistory.length = 0;
            readyStreak.current = 0;
            setDetectedFaces([]);
            if (!manualRecommendation.current) smartRecommendation.current = null;
          }
          subjectBefore = candidate.scene;
          setSmartScene(candidate.scene);
          const edges = frame ? traceObjectEdges(frame, scene.objects ?? []) : [];
          setSubjectGeometry(frame && edges.length ? {width: frame.width, height: frame.height, pose: null, edges} : null);
          if (!manualRecommendation.current && (sceneChanged || !smartRecommendation.current)) {
            const proposed = buildSubjectRecommendations({
              faces: [], width: scene.imageWidth ?? 0, height: scene.imageHeight ?? 0,
              pose: null, labels: scene.labels ?? [], objects: scene.objects ?? [], mirrored: false,
              geometryImage: frame,
            });
            if (!proposed.length && (edges.length || candidate.templateId)) {
              const templateIndex = compositionTemplates.findIndex(item => item.id === candidate.templateId);
              const fallbackIndex = templateIndex >= 0 ? templateIndex : 1;
              proposed.push({templateIndex: fallbackIndex, pose: candidate.pose ?? 'full-body',
                title: compositionTemplates[fallbackIndex].name, reason: candidate.hint, showSilhouette: false});
            }
            const best = proposed[0];
            smartRecommendation.current = best ?? null;
            setRecommendations(proposed);
            if (best && best.templateIndex !== currentTemplateIndex.current) setTemplateIndex(best.templateIndex);
          }
          setFoodObjects(candidate.scene === 'food' ? foodSceneObjects(candidate.objects ?? []) : []);
          const assessment = stable?.scene === 'food' ? assessFoodComposition(stable) : null;
          nextReady = assessment?.status === 'ready' ||
            (stable?.scene === 'landscape' && levelRef.current !== null && Math.abs(levelRef.current) <= 2);
          setSmartHint(assessment?.hint ?? (smartRecommendation.current
            ? '請依構圖參考線調整取景'
            : candidate.hint));
        }
        lastAnalysisAt.current=Date.now();
        readyStreak.current=nextReady?readyStreak.current+1:0;
        setSmartReady(readyStreak.current>=2);
      } catch {if(!cancelled){if(zoomCapabilities.previewFrames)setZoomCapabilities(value=>({...value,previewFrames:false}));setSmartReady(false);readyStreak.current=0;setSmartHint('分析暫停，請重新分析或使用手動構圖。');}}
      finally {deleteTemporaryPhoto(uri);if(snapshotLocked)captureLock.current=false;analyzing=false;if(!cancelled)setIsDetecting(false);}
    };
    void analyze();const timer=setInterval(()=>{void analyze();},zoomCapabilities.previewFrames?500:2000);
    return()=>{cancelled=true;clearInterval(timer);void cameraRef.current?.stopPreviewBFCamAsync().catch(()=>undefined);};
  }, [videoMode, smartCompositionActive, appActive, pendingPhotoPath, position, flashEnabled, libraryVisible, onboardingVisible, analysisRevision, zoomCapabilities.previewFrames]);
  useEffect(()=>{
    const levelActive = smartCompositionActive && smartScene === 'landscape' && appActive;
    const foodActive = !smartCompositionActive && foodComposition?.angle === 'auto' && appActive && !videoMode && !pendingPhotoPath;
    if (!levelActive && !foodActive) {
      levelRef.current = null;
      setLevelAngle(null);
      setFoodAngle(undefined);
      return;
    }
    let cancelled = false;
    const timer = setInterval(() => {
      if (levelActive) void editorRuntime?.levelAngle?.().then(angle => {
        if (!cancelled) {levelRef.current = angle; setLevelAngle(angle);}
      }).catch(() => undefined);
      if (foodActive) void editorRuntime?.foodGravityZ?.().then(z => {
        if (!cancelled && z !== null) setFoodAngle(previous => foodAngleFromGravity(z, position, previous));
      }).catch(() => undefined);
    }, 250);
    return () => {
      cancelled = true;
      clearInterval(timer);
      void editorRuntime?.stopLevel?.().catch(() => undefined);
    };
  }, [smartCompositionActive, smartScene, appActive, foodComposition?.angle, position, videoMode, pendingPhotoPath]);

  useEffect(() => {
    setVideoHint('');
    if (!videoMode || !cameraReady || !appActive || !zoomCapabilities.previewFrames) return;
    const view = cameraRef.current;
    const tracking = createLiveComposition();
    let cancelled = false;
    let running = false;
    let unavailable = false;
    const sample = async (warmup = false) => {
      if (running || unavailable || !view || (!warmup && !guidesEnabled.current)) return;
      running = true;
      let uri: string | null = null;
      try {
        uri = await view.previewBFCamAsync();
        if (!uri || cancelled || !guidesEnabled.current) return;
        const frame = await detectFaces(uri);
        if (cancelled || !guidesEnabled.current) return;
        const faces = normalizeFaceBounds(frame.faces.map(face => face.bounds), frame.width, frame.height);
        const now = Date.now();
        const result = updateLiveComposition(tracking, faces, now, compositionTemplates[0].silhouette);
        setVideoHint(result.confidence >= .6 && now - result.hintTime < 1500 ? result.hint : '');
      } catch {
        unavailable = !uri;
        if (!cancelled) setVideoHint('');
      } finally {
        deleteTemporaryPhoto(uri);
        running = false;
      }
    };
    void sample(true);
    const timer = setInterval(() => {void sample();}, 300);
    return () => {
      cancelled = true;
      clearInterval(timer);
      void view?.stopPreviewBFCamAsync().catch(() => undefined);
    };
  }, [appActive, cameraReady, videoMode, zoomCapabilities.previewFrames]);

  useEffect(()=>{
    if(!smartCompositionActive){setSmartReady(false);setFoodObjects([]);setSmartScene('unknown');readyStreak.current=0;}
  },[smartCompositionActive]);
  useEffect(()=>{
    if(!autoCaptureEnabled||!smartCompositionActive||!smartReady||!appActive||pendingPhotoPath||countdown>0||libraryVisible||onboardingVisible||(flashEnabled&&!zoomCapabilities.previewFrames))return;
    const timer=setInterval(()=>{
      if(readyRef.current&&!captureLock.current&&Date.now()-lastAnalysisAt.current<5000&&Date.now()-lastAutoAt.current>=6000){lastAutoAt.current=Date.now();captureRequest.current();}
    },800);
    return()=>clearInterval(timer);
  },[autoCaptureEnabled,smartCompositionActive,smartReady,appActive,pendingPhotoPath,countdown,libraryVisible,onboardingVisible,flashEnabled,zoomCapabilities.previewFrames]);
  useEffect(()=>{
    if(countdownTimer.current)clearInterval(countdownTimer.current);countdownTimer.current=null;setCountdown(0);
    if(!appActive||pendingPhotoPath||libraryVisible||onboardingVisible){if(countdownTimer.current)clearInterval(countdownTimer.current);countdownTimer.current=null;setCountdown(0);}
    return()=>{if(countdownTimer.current)clearInterval(countdownTimer.current);};
  },[appActive,pendingPhotoPath,libraryVisible,onboardingVisible,position,selectedLens,cameraSession]);

  const baseTemplate =
    compositionTemplates[templateIndex];

  const selectedPose =
    poseCatalog.find(item => item.id === pose) ??
    poseCatalog[0];

  const template = {
    ...baseTemplate,

    silhouette: {
      ...baseTemplate.silhouette,

      id: pose,
      variant: pose,
      x: silhouetteAnchor.x,
      y: silhouetteAnchor.y,

      height: autoSilhouetteSize?.height ?? selectedPose.height * (baseTemplate.subjectScale ?? 1),
      width: autoSilhouetteSize?.width ?? selectedPose.width * (baseTemplate.subjectScale ?? 1),

      rotation: normalizeRotation(
        (baseTemplate.silhouette.rotation ?? 0) +
          silhouetteRotationOffset,
      ),
    },

    description: `${baseTemplate.description} ${selectedPose.hint}`,
  };

  /**
   * 拍照
   */
  const capture = useCallback(async () => {
    if (!readyRef.current || captureLock.current) {
      return;
    }

    captureLock.current = true;
    photoAccess.current.usedSmartComposition = smartCompositionActive;
    setIsCapturing(true);
    Vibration.vibrate(12);
    shutterOpacity.stopAnimation();shutterOpacity.setValue(.6);
    Animated.timing(shutterOpacity,{toValue:0,duration:180,useNativeDriver:true}).start();
    setSmartCompositionActive(false);
    setSmartHint('');
    setDetectedFaces([]);
    setSubjectGeometry(null);
    setRecommendations([]);

    try {
      const photo = await cameraRef.current?.takePictureAsync({
        quality: 1,
      });

      if (!photo?.uri) {
        throw new Error('相機尚未準備完成，請稍後再試。');
      }

      try {await openEditor(photo.uri, 'camera');} finally {deleteTemporaryPhoto(photo.uri);}
    } catch (error) {
      Alert.alert(
        '無法拍照',
        friendlyCameraError(error, '請稍後再試。'),
      );
    } finally {
      captureLock.current = false;
      setIsCapturing(false);
    }
  }, [openEditor, smartCompositionActive]);

  /**
   * 儲存編輯完成照片
   */
  const requestCapture = useCallback(() => {
    if(countdownTimer.current){clearInterval(countdownTimer.current);countdownTimer.current=null;setCountdown(0);return;}
    if(!readyRef.current||captureLock.current)return;
    if(!captureDelaySeconds){void capture();return;}
    let remaining=captureDelaySeconds;setCountdown(remaining);Vibration.vibrate(18);
    countdownTimer.current=setInterval(()=>{
      remaining-=1;setCountdown(remaining);if(remaining>0)Vibration.vibrate(18);
      if(remaining<=0){if(countdownTimer.current)clearInterval(countdownTimer.current);countdownTimer.current=null;void capture();}
    },1000);
  },[capture,captureDelaySeconds]);
  useEffect(()=>{captureRequest.current=requestCapture;},[requestCapture]);
  const exportEdit = useCallback(async (operation: 'save' | 'share', edit: number[], geometry: PhotoGeometry, retouch: RetouchSettings, options: ExportOptions) => {
    if (!pendingPhotoPath || exportLock.current) return;
    const usesPremium = photoAccess.current.usedSmartComposition || retouch.faces.length > 0;
    if (usesPremium && !premium.requireAccess(photoAccess.current.photoId)) return;
    exportLock.current = true; exportAbort.current = new AbortController(); setExportProgress(0);
    const setBusy = operation === 'save' ? setIsSavingEdit : setIsSharingEdit;
    setBusy(true); let output: string | null = null;
    try {
      await markExportStarted(operation, pendingPhotoPath);
      if (!await editorRuntime?.beginExport?.(operation === 'save' ? '正在儲存照片' : '正在準備分享')) throw new Error('無法啟動輸出保護，請更新 App 並在前景重試。');
      output = await saveEditedPhoto(pendingPhotoPath, edit, geometry, retouch, options, {onProgress: setExportProgress, signal: exportAbort.current.signal});
      if (exportAbort.current.signal.aborted) throw new Error('已取消輸出');
      if (operation === 'save') {
        await saveToBFCamAlbum(output);
        if (usesPremium) await premium.recordExport(photoAccess.current.photoId).catch(() => Alert.alert('照片已儲存，體驗紀錄未完成', '請重新讀取體驗紀錄後再使用 Pro 功能。'));
        await clearEditorDraft(); removeEditorFile(pendingPhotoPath); removeEditorFile(preparedImage?.previewPath);
        setPendingPhotoPath(null); setPreparedImage(null); setRestoredDraft(null);
        Alert.alert('已儲存', '照片已另存至 BFCam 相簿，原始相簿照片保持不變。');
      } else {
        if (!await Sharing.isAvailableAsync()) throw new Error('這台裝置目前無法開啟分享功能。');
        if (Platform.OS === 'ios') {
          if (!editorRuntime?.sharePhoto) throw new Error('請重新建置 iOS App 以使用分享。');
          const completed = await editorRuntime.sharePhoto(toFileUri(output));
          if (completed && usesPremium) await premium.recordExport(photoAccess.current.photoId).catch(() => Alert.alert('分享已完成，體驗紀錄未完成', '請重新讀取體驗紀錄。'));
        } else {
          await Sharing.shareAsync(toFileUri(output), {mimeType: 'image/jpeg', dialogTitle: '分享 BFCam 照片'});
          // Android's chooser reports handoff, not delivery to the other app.
          if (usesPremium) await premium.recordExport(photoAccess.current.photoId).catch(() => Alert.alert('分享已開啟，體驗紀錄未完成', '請重新讀取體驗紀錄。'));
        }
      }
    } catch (error) {
      if (!exportAbort.current?.signal.aborted) Alert.alert(operation === 'save' ? '無法儲存' : '無法分享', friendlyCameraError(error, '編輯內容已保留，請再試一次。'), [{text:'稍後再試',style:'cancel'},{text:'立即重試',onPress:()=>{void exportEdit(operation,edit,geometry,retouch,options);}}]);
    } finally {
      removeEditorFile(output); await editorRuntime?.endExport?.().catch(() => false); await clearExportRecovery().catch(() => undefined);
      exportAbort.current = null; exportLock.current = false; setBusy(false);
    }
  }, [pendingPhotoPath, preparedImage, premium.requireAccess, premium.recordExport]);
  const saveEdit = useCallback((edit: number[], geometry: PhotoGeometry, retouch: RetouchSettings, options: ExportOptions) => exportEdit('save', edit, geometry, retouch, options), [exportEdit]);
  const shareEdit = useCallback((edit: number[], geometry: PhotoGeometry, retouch: RetouchSettings, options: ExportOptions) => exportEdit('share', edit, geometry, retouch, options), [exportEdit]);

  /**
   * 智慧構圖偵測
   */
  const detectComposition = useCallback(() => {
    if(!readyRef.current||captureLock.current)return;
    if (!premium.requireAccess()) return;
    setFoodComposition(null);
    smartRecommendation.current = null;
    smartPersonCount.current = 0;
    setDetectedFaces([]);setSubjectGeometry(null);setFoodObjects([]);setRecommendations([]);setSmartReady(false);readyStreak.current=0;
    setAnalysisRevision(value=>value+1);
    manualRecommendation.current=false;
    setGuideVisible(true);setSilhouetteVisible(true);setSilhouetteLocked(true);setSmartHint('正在分析拍攝主體…');
    setSmartCompositionActive(true);setIsDetecting(true);
  }, [premium.requireAccess]);

  const clearSmartComposition = useCallback(() => {
    smartRecommendation.current = null;
    smartPersonCount.current = 0;
    setSmartCompositionActive(false);setSmartReady(false);setSmartHint('');setDetectedFaces([]);setSubjectGeometry(null);setFoodObjects([]);setRecommendations([]);setIsDetecting(false);
  }, []);
  const selectPose = useCallback((value: SilhouetteDefinition['variant']) => {
    const selected = poseCatalog.find(item => item.id === value);
    if (!selected) return;
    clearSmartComposition();
    setPose(value);
    setFoodComposition(null);
    setSilhouetteVisible(true);
    setSilhouetteAnchor(compositionPlacementForPose(selected, compositionTemplates[templateIndex].silhouette));
    setAutoSilhouetteSize(null);
    setSilhouetteRotationOffset(0);
    setSilhouetteResetKey(key => key + 1);
    setPoseSelectionRevision(revision => revision + 1);
    setActiveScenarioId(null);
  }, [clearSmartComposition, templateIndex]);

  const applyScenario = useCallback(
    (scenario: ScenarioPreset) => {
      setFoodComposition(null);
      const resolved =
        resolveScenario(scenario);

      setTemplateIndex(
        resolved.templateIndex,
      );
      const scenarioTemplate = compositionTemplates[resolved.templateIndex];
      setSilhouetteAnchor({x: scenarioTemplate.silhouette.x, y: scenarioTemplate.silhouette.y});
      setAutoSilhouetteSize(null);

      setPose(resolved.pose);

      setSilhouetteRotationOffset(0);

      setFilterIndex(
        resolved.filterIndex,
      );

      setFilterStrength(
        scenario.filterStrength,
      );

      setFollowZoom(
        scenario.followZoom,
      );

      setActiveScenarioId(
        scenario.id,
      );

      setGuideVisible(true);
      setSilhouetteVisible(true);

      // 手動選情境 = 離開智慧構圖
      setSmartCompositionActive(false);
      setSmartHint('');

      setDetectedFaces([]);
      setSubjectGeometry(null);
      setRecommendations([]);

      setSilhouetteResetKey(
        value => value + 1,
      );
    },
    [],
  );

  /**
   * 手動選擇構圖
   */
  const selectTemplate = useCallback(
    (index: number) => {
      const nextIndex = Math.max(
        0,
        Math.min(
          compositionTemplates.length - 1,
          index,
        ),
      );

      setTemplateIndex(nextIndex);
      setFoodComposition(null);
      setGuideVisible(true);
      const selectedTemplate = compositionTemplates[nextIndex];
      setSilhouetteAnchor({x: selectedTemplate.silhouette.x, y: selectedTemplate.silhouette.y});
      setAutoSilhouetteSize(null);

      setActiveScenarioId(null);

      /**
       * 手動切換構圖後，
       * 不再視為智慧構圖。
       */
      setSmartCompositionActive(false);
      setSmartHint('');

      setDetectedFaces([]);
      setSubjectGeometry(null);
      setRecommendations([]);

    },
    [],
  );

  // All analysis and capture paths share the same lock. Never sample while
  // the app is inactive, a picker is visible, or the shutter is counting down.
  const checkCoachingPose = useCallback(async () => {
    if (videoMode || !appActive || pendingPhotoPath || libraryVisible || onboardingVisible || countdown > 0 ||
        smartCompositionActive || !readyRef.current || captureLock.current) return undefined;
    captureLock.current = true;
    let uri: string | undefined;
    try {
      if (zoomCapabilities.previewFrames) {
        uri = await cameraRef.current?.previewBFCamAsync() ?? undefined;
      } else {
        if (flashEnabled) return undefined;
        const sample = await cameraRef.current?.takePictureAsync({quality: .35, skipProcessing: false, shutterSound: false});
        uri = sample?.uri;
      }
      return uri ? await detectPose(uri) : undefined;
    } finally {
      deleteTemporaryPhoto(uri);
      captureLock.current = false;
    }
  }, [videoMode, appActive, pendingPhotoPath, libraryVisible, onboardingVisible, countdown, smartCompositionActive, zoomCapabilities.previewFrames, flashEnabled]);
  const stopCoachingPose = useCallback(() => {
    void cameraRef.current?.stopPreviewBFCamAsync().catch(() => undefined);
  }, []);

  /**
   * 編輯頁
   */
  if (pendingPhotoPath) {
    return (
      <>
      <EditorScreen
        photoId={photoAccess.current.photoId}
        usedSmartComposition={photoAccess.current.usedSmartComposition}
        requirePremiumAccess={premium.requireAccess}
        path={pendingPhotoPath}
        previewPath={preparedImage?.previewPath}
        sourceWidth={preparedImage?.width}
        sourceHeight={preparedImage?.height}
        initialDraft={restoredDraft}
        exportProgress={exportProgress}
        onCancelExport={() => exportAbort.current?.abort()}
        saveLabel={sourceKind === 'camera' ? '儲存' : '另存副本'}
        saving={isSavingEdit}
        sharing={isSharingEdit}
        initialFilterIndex={filterIndex}
        initialFilterStrength={
          filterStrength
        }
        onCancel={() => {
          void clearEditorDraft(); removeEditorFile(pendingPhotoPath); removeEditorFile(preparedImage?.previewPath);
          setPendingPhotoPath(null); setPreparedImage(null); setRestoredDraft(null);
        }}
        onSave={saveEdit}
        onShare={shareEdit}
      />
      {premiumPanel}
      </>
    );
  }

  /**
   * 權限畫面
   */
  if (!permission) {
    return (
      <View style={styles.message}>
        <ActivityIndicator color="#fff" />
        <Text style={styles.body}>
          正在確認相機權限…
        </Text>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.message}>
        <Text style={styles.title}>
          需要相機權限
        </Text>

        <Text style={styles.body}>
          請允許 BFCam 使用相機，才能顯示預覽並拍照。
        </Text>

        {permission.canAskAgain ? (
          <Text
            style={styles.link}
            onPress={() =>
              requestPermission().catch(() => undefined)
            }>
            允許相機權限
          </Text>
        ) : (
          <Text
            style={styles.link}
            onPress={() =>
              Linking.openSettings()
            }>
            開啟系統設定
          </Text>
        )}
      </View>
    );
  }

  function changeCaptureMode(recordVideo: boolean) {
    if (captureLock.current || countdownTimer.current || microphoneRequest.current) return;
    markStopped();
    setCameraError('');
    setFlashEnabled(false);
    setSmartCompositionActive(false);
    setSmartHint('');
    setRecommendations([]);
    setDetectedFaces([]);
    setSubjectGeometry(null);
    setFoodObjects([]);
    setVideoMode(recordVideo);
  }

  function chooseRecordingResolution() {
    if (captureLock.current || microphoneRequest.current) return;
    const choices: RecordingResolution[] = ['1080p', '720p'];
    Alert.alert('錄影解析度', undefined, [
      ...choices.map(resolution => ({
        text: resolution === recordingResolution ? `✓ ${resolution}` : resolution,
        onPress: () => {
          if (captureLock.current || resolution === recordingResolution) return;
          markStopped();
          setRecordingResolution(resolution);
        },
      })),
      {text: '取消', style: 'cancel'},
    ]);
  }

  const headerBottom = insets.top + 58;
  const modeLocked = isCapturing || isDetecting || countdown > 0 || ['recording', 'stopping', 'saving'].includes(video.state);
  const videoAspect = window.width > window.height ? 16 / 9 : 9 / 16;
  const videoWidth = Math.max(1, Math.min(
    window.width - insets.left - insets.right,
    (window.height - headerBottom - Math.max(videoDockHeight, insets.bottom)) * videoAspect,
  ));
  return (
    <View style={styles.container}>
      <View pointerEvents="box-none" style={videoMode
        ? [styles.videoViewfinder, {top: headerBottom, bottom: videoDockHeight, left: insets.left, right: insets.right}]
        : StyleSheet.absoluteFill}>
        <View pointerEvents="box-none" style={videoMode
          ? {width: videoWidth, height: videoWidth / videoAspect}
          : StyleSheet.absoluteFill}>
        <View
          style={styles.container}
          pointerEvents={
            !videoMode && !silhouetteLocked &&
            silhouetteVisible
              ? 'none'
              : 'auto'
          }>
          <CameraPreview
            key={`${position}-${cameraSession}-${selectedLens ?? "default"}-${videoMode ? "video" : appActive}-${videoAudio && videoMode}-${videoMode ? recordingResolution : ""}`}
            cameraRef={cameraRef}
            videoQuality={videoMode ? recordingResolution : undefined}
            mode={videoMode ? 'video' : 'picture'}
            mute={videoMode && !(videoAudio && microphone?.granted)}
            onConfigured={markConfigured}
            onStopped={markStopped}
            onError={handleCameraError}
            onZoomCapabilities={setZoomCapabilities}
            position={position}
            selectedLens={selectedLens}
            pinchGesture={pinchGesture}
            torchEnabled={flashEnabled}
            zoom={zoom}
            isActive={(appActive || videoMode) && !libraryVisible && !onboardingVisible}
          />
        </View>

        <CompositionOverlay
          foodComposition={videoMode || smartCompositionActive || !foodComposition ? null : {...foodComposition, angle: foodComposition.angle === 'auto' ? foodAngle ?? 'overhead' : foodComposition.angle}}
          template={videoMode ? compositionTemplates[0] : smartCompositionActive ? compositionTemplates[templateIndex] : template}
          showScore={!videoMode && (!smartCompositionActive || smartScene === 'person')}
          guidesVisible={videoMode ? videoGuides : guideVisible || smartCompositionActive}
          silhouetteVisible={!videoMode && silhouetteVisible}
          silhouetteOpacity={
            overlayOpacity
          }
          silhouetteLocked={
            silhouetteLocked
          }
          silhouetteResetKey={
            silhouetteResetKey
          }
          detectedFaces={
            detectedFaces
          }
          smartCompositionActive={!videoMode && (smartCompositionActive || isDetecting)}
          subjectGeometry={
            subjectGeometry
          }
          mirrored={false}
          cameraZoom={zoom}
          followZoom={followZoom}
        />
        </View>
      </View>

      {smartCompositionActive && !!smartHint && <View pointerEvents="none"
        style={[styles.smartHintBubble, {bottom: photoDockHeight + 14}]}>
        <Text accessibilityLiveRegion="polite" style={{color: smartReady ? '#9af0b8' : '#FFF0CF', textAlign: 'center', fontWeight: '700'}}>
          {smartHint}
        </Text>
      </View>}
      {smartCompositionActive && !recommendations.length && <View style={{position:'absolute',top:insets.top+70,left:14,right:14,zIndex:35,gap:8,padding:12,borderRadius:14,backgroundColor:'#14202ddd'}}>
        <Pressable accessibilityRole="button" disabled={isDetecting} onPress={detectComposition} style={{padding:12}}><Text style={{color:'#ffe49a'}}>重新分析</Text></Pressable>
        <Pressable accessibilityRole="switch" accessibilityState={{checked:autoCaptureEnabled}} onPress={()=>setAutoCaptureEnabled(value=>!value)} style={{padding:12}}><Text style={{color:'#ffe49a'}}>穩定後自動拍攝：{autoCaptureEnabled?'開':'關'}</Text></Pressable>
        {smartScene==='landscape'&&<Text style={{color:'white'}}>水平儀：{levelAngle===null?'此裝置尚無水平資料':`${levelAngle.toFixed(1)}°`}</Text>}
      </View>}
      {foodObjects.map((box,index)=><View pointerEvents="none" key={index} style={{position:'absolute',left:`${box.x*100}%`,top:`${box.y*100}%`,width:`${box.width*100}%`,height:`${box.height*100}%`,borderColor:'#9af0b8',borderWidth:2,borderRadius:12}} />)}
      {countdown>0&&<Text accessibilityLiveRegion="assertive" style={{position:'absolute',top:'40%',alignSelf:'center',fontSize:64,color:'white'}}>{countdown}</Text>}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:"white",opacity:shutterOpacity,zIndex:60}]} />
      <RecommendationPanel
        recommendations={recommendations}
        personCount={Math.max(detectedFaces.length, subjectGeometry?.pose ? 1 : 0)}
        templateId={template.id}
        onSelectPose={selectPose}
        onDismiss={clearSmartComposition}
        onApply={recommendation => {
          manualRecommendation.current = true;
          smartRecommendation.current = recommendation;
          setTemplateIndex(recommendation.templateIndex);
          setGuideVisible(true);
          setSilhouetteLocked(true);
          setDetectedFaces([]);
          setRecommendations([]);
          setSmartHint('請依構圖參考線調整取景');
        }}
      />

      <LibraryPicker visible={libraryVisible} onClose={() => setLibraryVisible(false)} onPick={uri => openEditor(uri, 'library')} />
      <QuickStart visible={onboardingVisible} onClose={() => {setOnboardingVisible(false);void AsyncStorage.setItem('@bfcam/onboarding/v1', '1');}} />
      <View pointerEvents="box-none" style={[styles.captureHeader, {top: insets.top + 6, left: insets.left + 14, right: insets.right + 14}]}>
        <View style={styles.headerSide}>
          {!videoMode && <Pressable style={styles.headerIcon} accessibilityRole="button" accessibilityLabel="從相簿匯入照片"
            disabled={isCapturing || isDetecting} onPress={() => setLibraryVisible(true)}>
            <Images size={21} strokeWidth={1.7} color="#F7F8F9" />
          </Pressable>}
        </View>
        {Platform.OS === 'ios' && <View style={styles.modePicker}>
          <Pressable accessibilityRole="tab" accessibilityState={{selected: !videoMode, disabled: modeLocked}}
            disabled={modeLocked || !videoMode} onPress={() => changeCaptureMode(false)} style={[styles.mode, !videoMode && styles.modeSelected]}>
            <Text style={[styles.modeLabel, !videoMode && styles.modeLabelSelected]}>拍照</Text>
          </Pressable>
          <Pressable accessibilityRole="tab" accessibilityState={{selected: videoMode, disabled: modeLocked}}
            disabled={modeLocked || videoMode} onPress={() => changeCaptureMode(true)} style={[styles.mode, videoMode && styles.modeSelected]}>
            <Text style={[styles.modeLabel, videoMode && styles.modeLabelSelected]}>錄影</Text>
          </Pressable>
        </View>}
        <View style={[styles.headerSide, styles.headerEnd]}>
          {videoMode && <Pressable accessibilityRole="button" accessibilityLabel={`錄影解析度 ${recordingResolution}`}
            disabled={modeLocked} onPress={chooseRecordingResolution} style={styles.resolutionButton}>
            <Text style={styles.resolutionLabel}>{recordingResolution}</Text>
            <ChevronDown size={13} color="#D7B978" />
          </Pressable>}
        </View>
      </View>
      {videoMode ? <VideoControls
        state={video.state}
        ready={cameraReady && appActive}
        audio={Boolean(videoAudio && microphone?.granted)}
        guides={videoGuides}
        hint={videoHint}
        error={video.error || cameraError}
        notice={video.notice}
        cameraError={Boolean(cameraError)}
        bottom={insets.bottom}
        onLayout={setVideoDockHeight}
        onCapture={() => {
          if (microphoneRequest.current) return;
          if (video.state === 'saveFailed') void video.save();
          else if (video.state === 'recording') video.stop();
          else if (readyRef.current) void video.start();
        }}
        onToggleGuides={() => {
          guidesEnabled.current = !guidesEnabled.current;
          setVideoGuides(guidesEnabled.current);
          setVideoHint('');
        }}
        onToggleAudio={async () => {
          if (captureLock.current || microphoneRequest.current) return;
          microphoneRequest.current = true;
          try {
            const enable = !videoAudio && (microphone?.granted || (await requestMicrophone()).granted);
            if (!enable && !videoAudio) {
              Alert.alert('無聲錄影', '請至系統設定允許麥克風權限。');
              return;
            }
            markStopped();
            setVideoAudio(Boolean(enable));
          } catch {
            Alert.alert('無聲錄影', '請至系統設定允許麥克風權限。');
          } finally {
            microphoneRequest.current = false;
          }
        }}
        onRetryCamera={() => {markStopped(); setCameraError(''); setCameraSession(value => value + 1);}}
        onFlip={() => {
          if (captureLock.current) return;
          markStopped();
          setZoom(1);
          setSelectedLens(undefined);
          setPosition(value => value === 'back' ? 'front' : 'back');
        }}
      /> : <CameraControls
        onDockHeight={setPhotoDockHeight}
        onApplyGuidedScene={(scene, poseId) => {
          const index = guidedSceneTemplateIndex(scene);
          const selected = poseCatalog.find(item => item.id === poseId);
          if (index < 0 || !selected) return;
          selectTemplate(index);
          setPose(poseId);
          setSilhouetteAnchor(compositionPlacementForPose(selected, compositionTemplates[index].silhouette));
          setSilhouetteVisible(true);
          setSilhouetteLocked(true);
          setSilhouetteRotationOffset(0);
          setSilhouetteResetKey(value => value + 1);
          setPoseSelectionRevision(value => value + 1);
          setActiveScenarioId(scene.id);
        }}
        onOpenPlans={() => premium.setPlansVisible(true)}
        coachingKey={`${pose}-${position}-${selectedLens}-${cameraSession}-${poseSelectionRevision}-${silhouetteResetKey}`}
        checkPose={checkCoachingPose}
        stopPoseCheck={stopCoachingPose}
        foodComposition={foodComposition}
        detectedFoodAngle={foodAngle}
        onFoodComposition={value => {
          setFoodComposition(normalizeFoodComposition(value));
          setPose('food-plate');
          setAutoSilhouetteSize(null);
          setActiveScenarioId(null);
          setSilhouetteAnchor({x: .5, y: .5});
          setSilhouetteRotationOffset(0);
          setSilhouetteResetKey(key => key + 1);
          setSmartCompositionActive(false);
          setSmartHint('');
          setDetectedFaces([]); setSubjectGeometry(null); setRecommendations([]);
          setGuideVisible(false); setSilhouetteVisible(true); setSilhouetteLocked(true);
          setPoseSelectionRevision(value => value + 1);
        }}
        onShowOnboarding={() => setOnboardingVisible(true)}
        activeScenarioId={
          activeScenarioId
        }
        cameraReady={cameraReady}
        cameraError={cameraError}
        onRetryCamera={() => {
          if (captureLock.current) return;
          markStopped();
          setFlashEnabled(false);
          setCameraError('');
          setSelectedLens(undefined);
          setSmartCompositionActive(false);
          setSmartHint('');
          setDetectedFaces([]);
          setSubjectGeometry(null);
          setRecommendations([]);
          setCameraSession(value => value + 1);
        }}
        filterIndex={filterIndex}
        filterStrength={
          filterStrength
        }
        onSelectFilter={index => {
          setFilterIndex(index);
          setActiveScenarioId(null);
        }}
        onFilterStrength={value => {
          setFilterStrength(value);
          setActiveScenarioId(null);
        }}
        canUseFlash={position === 'front' || zoomCapabilities.hasFlash}
        flashEnabled={flashEnabled}
        guideVisible={guideVisible}
        isCapturing={isCapturing}
        isDetecting={isDetecting}
        overlayOpacity={
          overlayOpacity
        }
        silhouetteLocked={
          silhouetteLocked
        }
        silhouetteVisible={
          silhouetteVisible
        }
        followZoom={followZoom}
        ultraWideActive={Boolean(selectedLens && selectedLens === zoomCapabilities.ultraWideLens)}
        onToggleUltraWide={position === 'back' && zoomCapabilities.ultraWideLens ? () => {
          if (captureLock.current) return;
          markStopped();
          setFlashEnabled(false);
          setSmartCompositionActive(false);
          setSmartHint('');
          setDetectedFaces([]);
          setSubjectGeometry(null);
          setRecommendations([]);
          setZoom(1);
          setSelectedLens(selectedLens === zoomCapabilities.ultraWideLens ? zoomCapabilities.mainLens : zoomCapabilities.ultraWideLens);
        } : undefined}
        zoomLevel={zoomLevel}
        zoomOptions={zoomOptions}
        zoomDisplayFactor={zoomDisplayFactor}
        onZoom={setZoom}
        template={template}

        /**
         * 智慧構圖新增
         */
        smartCompositionActive={
          smartCompositionActive
        }
        smartHint={smartHint}
        onDetectComposition={
          detectComposition
        }
        onClearComposition={
          clearSmartComposition
        }

        onCapture={requestCapture}
        captureDelaySeconds={captureDelaySeconds}
        onCycleCaptureDelay={() => setCaptureDelaySeconds(value => value === 0 ? 3 : value === 3 ? 10 : 0)}
        smartCompositionReady={smartReady}
        onSelectTemplate={
          selectTemplate
        }
        onSelectPose={selectPose}
        onApplyScenario={
          applyScenario
        }
        onCycleOpacity={() =>
          setOverlayOpacity(value =>
            value >= 0.8
              ? 0.2
              : value + 0.2,
          )
        }
        onFlip={() => {
          if (captureLock.current) {
            return;
          }

          markStopped();

          /**
           * 翻轉鏡頭後清除智慧偵測。
           */
          setSmartCompositionActive(false);
          setSmartHint('');
          setDetectedFaces([]);
          setSubjectGeometry(null);
          setRecommendations([]);

          setZoom(1);
          setSelectedLens(undefined);
          setPosition(value =>
            value === 'back'
              ? 'front'
              : 'back',
          );

          setFlashEnabled(false);
        }}
        onNextTemplate={() =>
          selectTemplate(
            (templateIndex + 1) %
              compositionTemplates.length,
          )
        }
        onResetSilhouette={() => {
          setSilhouetteRotationOffset(
            0,
          );

          setSilhouetteResetKey(
            value => value + 1,
          );
        }}
        onRotateSilhouette={degrees =>
          setSilhouetteRotationOffset(
            value =>
              normalizeRotation(
                value + degrees,
              ),
          )
        }
        onToggleFlash={() => {
          if (!readyRef.current) return;
          setFlashEnabled(value => !value);
        }}
        onToggleGuide={() =>
          setGuideVisible(
            value => !value,
          )
        }
        onToggleSilhouette={() =>
          setSilhouetteVisible(
            value => !value,
          )
        }
        onToggleSilhouetteLock={() => {
          if (silhouetteLocked) clearSmartComposition();
          setSilhouetteLocked(
            value => !value,
          );
        }}
        onToggleFollowZoom={() =>
          setFollowZoom(
            value => !value,
          )
        }
      />}
      {premiumPanel}
    </View>
  );
}

const styles = StyleSheet.create({
  smartHintBubble: {position: 'absolute', zIndex: 25, alignSelf: 'center', maxWidth: '92%', backgroundColor: 'rgba(12,16,20,.88)', borderWidth: 1, borderColor: '#D7B978', borderRadius: 22, paddingHorizontal: 16, paddingVertical: 9},
  captureHeader: {position: 'absolute', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', zIndex: 40},
  headerSide: {width: 82, minHeight: 44, justifyContent: 'center'},
  headerEnd: {alignItems: 'flex-end'},
  headerIcon: {width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(14,17,20,.86)', borderWidth: 1, borderColor: 'rgba(255,255,255,.15)'},
  modePicker: {flexDirection: 'row', borderRadius: 24, padding: 3, backgroundColor: 'rgba(14,17,20,.88)', borderWidth: 1, borderColor: 'rgba(255,255,255,.16)'},
  mode: {minWidth: 60, minHeight: 38, justifyContent: 'center', alignItems: 'center', borderRadius: 20},
  modeSelected: {backgroundColor: '#E8CC94'},
  modeLabel: {fontSize: 13, fontWeight: '600', color: '#E4E5E7'},
  modeLabelSelected: {color: '#212019', fontWeight: '800'},
  resolutionButton: {minHeight: 44, paddingHorizontal: 10, gap: 3, flexDirection: 'row', alignItems: 'center', borderRadius: 15, backgroundColor: '#1B1E22', borderWidth: 1, borderColor: '#38322A'},
  resolutionLabel: {color: '#FFF0CF', fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums']},
  videoViewfinder: {position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center'},
  container: {
    flex: 1,
    backgroundColor: '#000',
  },

  message: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#101010',
    padding: 28,
    gap: 12,
  },

  title: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '700',
  },

  body: {
    color: '#ccc',
    fontSize: 15,
    textAlign: 'center',
  },

  link: {
    color: '#78b7ff',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 8,
  },
});
