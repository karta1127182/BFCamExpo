import {Text, View} from '../../i18n/components';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {StyleSheet} from 'react-native';
import {CameraView, type CameraType, type VideoQuality} from 'expo-camera';
import {Gesture, GestureDetector, type GestureType} from 'react-native-gesture-handler';
import {runOnJS, useAnimatedReaction, type SharedValue} from 'react-native-reanimated';
import {fallbackCameraCapabilities, parseCameraCapabilities, type BFCamCamera, type CameraCapabilities} from '../../utils/cameraCapabilities';

export type ZoomCapabilities = CameraCapabilities;
type Props = {
  mode?: 'picture' | 'video';
  mute?: boolean;
  videoQuality?: VideoQuality;
  cameraRef: React.RefObject<CameraView | null>;
  onConfigured: () => void;
  onStopped: () => void;
  onError: (error: Error) => void;
  onZoomCapabilities: (capabilities: ZoomCapabilities) => void;
  position: CameraType;
  selectedLens?: string;
  pinchGesture: GestureType;
  torchEnabled: boolean;
  zoom: SharedValue<number>;
  isActive: boolean;
};

export function CameraPreview({cameraRef, onConfigured, onStopped, onError, onZoomCapabilities, position, selectedLens, pinchGesture, torchEnabled, zoom, isActive, mode = 'picture', mute = false, videoQuality}: Props) {
  const [cameraStarted, setCameraStarted] = useState(false);
  const [capabilities, setCapabilities] = useState(fallbackCameraCapabilities);
  const [expoZoom, setExpoZoom] = useState(0);
  const [focusPoint, setFocusPoint] = useState<{x: number; y: number} | null>(null);
  const [focusMessage, setFocusMessage] = useState('');
  const [meteringLocked, setMeteringLocked] = useState(false);
  const [exposure, setExposure] = useState(0);
  const exposureStart = useRef(0);
  const exposureTarget = useRef<number | null>(null);
  const exposureBusy = useRef(false);
  const applyExposure = useCallback((value: number) => {
    exposureTarget.current=value;
    if (exposureBusy.current) return;
    exposureBusy.current=true;
    void (async () => {
      try {while (mounted.current && exposureTarget.current !== null) {
        const next=exposureTarget.current; exposureTarget.current=null;
        if (!await cameraRef.current?.exposureBFCamAsync(next)) throw new Error('unsupported');
      }} catch {if(mounted.current)setFocusMessage('目前無法調整曝光。');}
      finally {exposureBusy.current=false;}
    })();
  }, [cameraRef]);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusRequest = useRef(0);
  const layout = useRef({width: 0, height: 0});
  const mounted = useRef(true);
  const zoomTarget = useRef<number | null>(null);
  const zoomBusy = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      focusRequest.current += 1;
      if (focusTimer.current) clearTimeout(focusTimer.current);
    };
  }, []);

  const syncZoom = useCallback((value: number) => {
    if (!cameraStarted) return;
    if (!capabilities.nativeControls) {
      setExpoZoom(Math.max(0, Math.min(1, (value - 1) / 4)));
      return;
    }
    zoomTarget.current = Math.max(capabilities.minimum, Math.min(capabilities.maximum, value));
    if (zoomBusy.current) return;
    zoomBusy.current = true;
    void (async () => {
      try {
        while (mounted.current && zoomTarget.current !== null) {
          const next = zoomTarget.current;
          zoomTarget.current = null;
          await (cameraRef.current as BFCamCamera | null)?.setBFCamZoomAsync?.(next);
        }
      } catch {
        if (mounted.current) setFocusMessage('倍率調整失敗，請再試一次。');
      } finally {zoomBusy.current = false;}
    })();
  }, [cameraStarted, capabilities, cameraRef]);
  useAnimatedReaction(() => zoom.value, (current, previous) => {
    if (current !== previous) runOnJS(syncZoom)(current);
  }, [syncZoom]);
  useEffect(() => {syncZoom(zoom.get());}, [syncZoom, zoom]);

  const handleStarted = useCallback(async () => {
    try {
      const raw = await (cameraRef.current as BFCamCamera | null)?.getBFCamCapabilitiesAsync?.();
      if (!mounted.current) return;
      const next = parseCameraCapabilities(raw ?? null);
      if (selectedLens && !next.nativeControls) {
        onError(new Error('無法讀取所選鏡頭的能力。'));
        return;
      }
      if (__DEV__) console.info('[BFCam camera capabilities]', next);
      setCapabilities(next);
      onZoomCapabilities(next);
      setCameraStarted(true);
      onConfigured();
    } catch {
      if (!mounted.current) return;
      if (selectedLens) {onError(new Error('無法讀取所選鏡頭的能力。')); return;}
      setCapabilities(fallbackCameraCapabilities);
      onZoomCapabilities(fallbackCameraCapabilities);
      setCameraStarted(true);
      onConfigured();
    }
  }, [cameraRef, onConfigured, onZoomCapabilities, onError, selectedLens]);

  useEffect(() => {
    if (!isActive) {
      setCameraStarted(false);
      focusRequest.current += 1;
      setFocusPoint(null);
      setFocusMessage('');
      zoomTarget.current = null;
      onStopped();
    }
  }, [isActive, onStopped]);

  const tapGesture = useMemo(() => Gesture.Tap().runOnJS(true).onEnd((event, success) => {
    if (!success || !cameraStarted) return;
    if (focusTimer.current) clearTimeout(focusTimer.current);
    if (!capabilities.focusSupported || !layout.current.width || !layout.current.height) {
      setFocusMessage('目前無法使用點按對焦。');
      focusTimer.current = setTimeout(() => setFocusMessage(''), 1800);
      return;
    }
    const point = {x: event.x, y: event.y};
    const request = ++focusRequest.current;
    setFocusPoint(point);
    setFocusMessage('對焦中…');
    const focus = meteringLocked
      ? cameraRef.current?.lockBFCamAsync(point.x / layout.current.width, point.y / layout.current.height, false)
      : (cameraRef.current as BFCamCamera | null)?.focusBFCamAsync?.(point.x / layout.current.width, point.y / layout.current.height);
    void focus?.then(accepted => {
      if (accepted) setMeteringLocked(false);
      if (!mounted.current || request !== focusRequest.current) return;
      if (__DEV__) console.info('[BFCam point focus]', {accepted});
      setFocusMessage(accepted ? '' : '未能完成對焦，請再點一次。');
    }).catch(() => {
      if (mounted.current && request === focusRequest.current) setFocusMessage('對焦中斷，請再點一次。');
    }).finally(() => {
      if (!mounted.current || request !== focusRequest.current) return;
      focusTimer.current = setTimeout(() => {setFocusPoint(null); setFocusMessage('');}, 1500);
    });
  }), [cameraRef, cameraStarted, capabilities.focusSupported, meteringLocked]);
  const lockGesture = useMemo(() => Gesture.LongPress().minDuration(550).runOnJS(true).onStart(event => {
    if (!cameraStarted || !capabilities.focusSupported || !layout.current.width || !layout.current.height) return;
    const request=++focusRequest.current;
    void cameraRef.current?.lockBFCamAsync(event.x/layout.current.width,event.y/layout.current.height,true).then(accepted => {
      if (mounted.current && request===focusRequest.current) {setMeteringLocked(accepted);setFocusMessage(accepted ? '' : '無法鎖定對焦與曝光。');}
    }).catch(() => {if(mounted.current)setFocusMessage('無法鎖定對焦與曝光。');});
  }), [cameraRef,cameraStarted,capabilities.focusSupported]);
  const exposureGesture = useMemo(() => Gesture.Pan().minPointers(1).maxPointers(1).minDistance(12).runOnJS(true)
    .onStart(() => {exposureStart.current=exposure;})
    .onUpdate(event => {
      if(!cameraStarted || !isActive) return;
      const low=capabilities.minimumExposure??0, high=capabilities.maximumExposure??0;
      if(high<=low)return;
      const next=Math.max(low,Math.min(high,exposureStart.current-event.translationY/120));
      setExposure(next); applyExposure(next);
    }), [applyExposure,cameraStarted,isActive,capabilities,exposure]);
  const focusGesture=useMemo(()=>Gesture.Exclusive(lockGesture,tapGesture),[lockGesture,tapGesture]);
  const cameraGesture=useMemo(()=>Gesture.Simultaneous(pinchGesture,focusGesture,exposureGesture),[pinchGesture,focusGesture,exposureGesture]);

  return <GestureDetector gesture={cameraGesture}>
    <View style={styles.fill} onLayout={event => {layout.current = event.nativeEvent.layout;}}>
      {isActive && <CameraView ref={cameraRef} style={styles.fill} facing={position} selectedLens={selectedLens}
        mode={mode} mute={mute} videoQuality={videoQuality} animateShutter={false} autofocus="on" mirror={position === 'front'}
        zoom={capabilities.nativeControls ? undefined : expoZoom}
        enableTorch={cameraStarted && position === 'back' && capabilities.hasFlash && torchEnabled}
        flash={mode === 'picture' && torchEnabled ? position === 'front' ? 'screen' : capabilities.hasFlash ? 'on' : 'off' : 'off'}
        onCameraReady={handleStarted}
        onMountError={event => {setCameraStarted(false); onError(new Error(event.message));}} />}
      {focusPoint && <View pointerEvents="none" style={[styles.focusRing, {left: focusPoint.x - 24, top: focusPoint.y - 24}]} />}
      {meteringLocked && <Text pointerEvents="none" style={styles.focusMessage}>AE/AF 鎖定 · 點一下解除</Text>}
      {exposure !== 0 && <Text pointerEvents="none" style={[styles.focusMessage,{top: '55%'}]}>EV {exposure > 0 ? '+' : ''}{exposure.toFixed(1)}</Text>}
      {!!focusMessage && <Text pointerEvents="none" style={styles.focusMessage}>{focusMessage}</Text>}
    </View>
  </GestureDetector>;
}
const styles = StyleSheet.create({
  fill: {flex: 1},
  focusRing: {position: 'absolute', width: 48, height: 48, borderRadius: 8, borderWidth: 2, borderColor: '#ffe49a', backgroundColor: 'rgba(255,228,154,.05)'},
  focusMessage: {position: 'absolute', top: '45%', alignSelf: 'center', color: '#fff0cf', backgroundColor: 'rgba(0,0,0,.65)', padding: 8, borderRadius: 8},
});
