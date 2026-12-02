import {NativeModule, requireOptionalNativeModule} from 'expo';
import type {NativeFaceResult, NativeImageLabelResult, NativePoseResult} from './BFCamPoseDetector.types';

declare class BFCamPoseDetectorModule extends NativeModule<{}> {
  detect(uri: string): Promise<NativePoseResult>;
  detectFaces(uri: string): Promise<NativeFaceResult>;
  detectLabels(uri: string): Promise<NativeImageLabelResult>;
}

const nativeModule = requireOptionalNativeModule<BFCamPoseDetectorModule>('BFCamPoseDetector');
export const isBFCamNativeAvailable = nativeModule !== null;
const unavailable = async (): Promise<never> => {
  throw new Error('此安裝版本缺少 BFCam 原生模組，請使用 BFCam 開發版，Expo Go 無法提供完整功能。');
};
// Keep route imports safe, but never report a successful detection without native support.
export default nativeModule ?? {detect: unavailable, detectFaces: unavailable, detectLabels: unavailable};
