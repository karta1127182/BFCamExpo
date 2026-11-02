import {NativeModule, requireNativeModule} from 'expo';
import type {NativeFaceResult, NativeImageLabelResult, NativePoseResult} from './BFCamPoseDetector.types';

declare class BFCamPoseDetectorModule extends NativeModule<{}> {
  detect(uri: string): Promise<NativePoseResult>;
  detectFaces(uri: string): Promise<NativeFaceResult>;
  detectLabels(uri: string): Promise<NativeImageLabelResult>;
}

export default requireNativeModule<BFCamPoseDetectorModule>('BFCamPoseDetector');
