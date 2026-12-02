import { registerWebModule, NativeModule } from 'expo';

// BFCamPoseDetectorModule is not available on the web platform.
class BFCamPoseDetectorModule extends NativeModule<{}> {
  async detect(): Promise<never> {
    throw new Error('Pose detection requires an Android or iOS Development Build.');
  }

  async detectFaces(): Promise<never> {
    throw new Error('Face detection requires an Android or iOS Development Build.');
  }

  async detectLabels(): Promise<never> {
    throw new Error('Scene detection requires an Android or iOS Development Build.');
  }
}

export default registerWebModule(BFCamPoseDetectorModule, 'BFCamPoseDetectorModule');

export const isBFCamNativeAvailable = false;
