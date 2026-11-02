import BFCamPoseDetector, {
  type NativeDetectedFace,
  type NativeFacePoint,
} from '../../modules/bfcam-pose-detector';

export type DetectedFace = NativeDetectedFace;
export type FacePoint = NativeFacePoint;
export type FaceDetectionResult = {
  width: number;
  height: number;
  faces: DetectedFace[];
};

export async function detectFaces(uri: string): Promise<FaceDetectionResult> {
  return BFCamPoseDetector.detectFaces(uri);
}
