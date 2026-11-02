export type PoseLandmarkName =
  | 'nose'
  | 'leftShoulder'
  | 'rightShoulder'
  | 'leftElbow'
  | 'rightElbow'
  | 'leftWrist'
  | 'rightWrist'
  | 'leftHip'
  | 'rightHip'
  | 'leftKnee'
  | 'rightKnee'
  | 'leftAnkle'
  | 'rightAnkle';

export type NativePoseLandmark = {
  name: PoseLandmarkName;
  x: number;
  y: number;
  z: number;
  confidence: number;
};

export type NativePoseResult = {
  width: number;
  height: number;
  landmarks: NativePoseLandmark[];
};

export type NativeFacePoint = {x: number; y: number};
export type NativeDetectedFace = {
  bounds: {x: number; y: number; width: number; height: number};
  landmarks: Record<string, NativeFacePoint>;
  contours: Record<string, NativeFacePoint[]>;
};
export type NativeFaceResult = {
  width: number;
  height: number;
  faces: NativeDetectedFace[];
};

export type NativeImageLabel = {
  text: string;
  confidence: number;
  index: number;
};

export type NativeImageLabelResult = {
  width: number;
  height: number;
  labels: NativeImageLabel[];
};
