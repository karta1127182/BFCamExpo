import {useEffect, useRef, useState, type RefObject} from 'react';
import type {CameraView} from 'expo-camera';
import {requireOptionalNativeModule} from 'expo';
import {requestPermissionsAsync} from 'expo-media-library';
import {saveToLibraryAsync} from 'expo-media-library/legacy';
import {File} from 'expo-file-system';

type State = 'idle' | 'recording' | 'stopping' | 'saving' | 'saveFailed';
const videoLibrary = requireOptionalNativeModule<{
  prepareVideoForPhotos?: (uri: string) => Promise<string | null>;
  saveVideoToAlbum?: (uri: string) => Promise<boolean>;
}>('BFCamPoseDetector');

function removeVideoFile(uri: string) {
  try {new File(uri).delete();} catch {}
}

async function saveVideo(uri: string) {
  if (videoLibrary?.saveVideoToAlbum) {
    const permission = await requestPermissionsAsync(false, ['video']);
    if (permission.granted && permission.accessPrivileges !== 'limited') {
      await videoLibrary.saveVideoToAlbum(uri);
      return 'album';
    }
  }
  await saveToLibraryAsync(uri);
  return 'library';
}

const recordingError = '錄影失敗，請再試一次。';

export function useVideoRecording(camera: RefObject<CameraView | null>, lock: RefObject<boolean>, active: boolean) {
  const [state, setState] = useState<State>('idle');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const recording = useRef<CameraView | null>(null);
  const stopTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const pending = useRef<string | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    if (!active) recording.current?.stopRecording();
  }, [active]);
  useEffect(() => () => {
    recording.current?.stopRecording();
    if (stopTimer.current) clearInterval(stopTimer.current);
  }, []);

  async function save() {
    const uri = pending.current;
    if (!uri || saving.current) return;
    saving.current = true;
    lock.current = true;
    setState('saving');
    setError('');
    let converted: string | null | undefined;
    try {
      converted = await videoLibrary?.prepareVideoForPhotos?.(uri).catch(() => null);
      const destination = await saveVideo(converted ?? uri);
      setNotice(destination === 'album' ? '影片已儲存至 BFCam 相簿。' : '影片已儲存至照片圖庫。');
      pending.current = null;
      setState('idle');
      removeVideoFile(uri);
    } catch {
      setState('saveFailed');
      setError('影片儲存失敗，請確認相簿權限後重試。');
    } finally {
      if (converted && converted !== uri) removeVideoFile(converted);
      saving.current = false;
      lock.current = false;
    }
  }

  async function start() {
    const view = camera.current;
    if (!view || !active || lock.current || pending.current) return;
    lock.current = true;
    recording.current = view;
    setState('recording');
    setError('');
    setNotice('');
    try {
      const result = await view.recordAsync({codec: 'avc1'});
      if (!result?.uri) throw new Error(recordingError);
      pending.current = result.uri;
    } catch {
      setState('idle');
      setError(recordingError);
    } finally {
      if (stopTimer.current) clearInterval(stopTimer.current);
      stopTimer.current = null;
      recording.current = null;
      lock.current = false;
    }
    if (pending.current) await save();
  }

  function stop() {
    if (!recording.current || stopTimer.current) return;
    setState('stopping');
    recording.current.stopRecording();
    // Expo resolves recordAsync on completion. A tap during native setup may
    // arrive before the file output starts, so keep the stop request pending.
    stopTimer.current = setInterval(() => recording.current?.stopRecording(), 250);
  }

  return {state, error, notice, start, stop, save};
}
