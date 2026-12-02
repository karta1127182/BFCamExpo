import type {CameraView} from 'expo-camera';

export type CameraCapabilities = {
  previewFrames?: boolean;
  minimumExposure?: number;
  maximumExposure?: number;
  minimum: number;
  maximum: number;
  displayFactor: number;
  mainLens?: string;
  ultraWideLens?: string;
  hasFlash: boolean;
  focusSupported: boolean;
  nativeControls: boolean;
};
export const fallbackCameraCapabilities: CameraCapabilities = {
  minimum: 1, maximum: 5, displayFactor: 1,
  hasFlash: false, focusSupported: false, nativeControls: false,
};
export function parseCameraCapabilities(value: Record<string, unknown> | null): CameraCapabilities {
  if (!value || typeof value.minimum !== 'number' || typeof value.maximum !== 'number' ||
      typeof value.displayFactor !== 'number' || !Number.isFinite(value.minimum) ||
      !Number.isFinite(value.maximum) || !Number.isFinite(value.displayFactor) ||
      value.minimum <= 0 || value.maximum < value.minimum || value.displayFactor <= 0) {
    return {...fallbackCameraCapabilities};
  }
  return {
    previewFrames: value.previewFrames === true,
    minimumExposure: typeof value.minimumExposure === 'number' && Number.isFinite(value.minimumExposure) ? value.minimumExposure : 0,
    maximumExposure: typeof value.maximumExposure === 'number' && Number.isFinite(value.maximumExposure) ? value.maximumExposure : 0,
    minimum: value.minimum, maximum: value.maximum, displayFactor: value.displayFactor,
    mainLens: typeof value.mainLens === 'string' ? value.mainLens : undefined,
    ultraWideLens: typeof value.ultraWideLens === 'string' && value.ultraWideLens !== value.mainLens ? value.ultraWideLens : undefined,
    hasFlash: value.hasFlash === true, focusSupported: value.focusSupported === true, nativeControls: true,
  };
}
// Optional methods keep an older installed development build usable until it is rebuilt.
export type BFCamCamera = CameraView & {
  getBFCamCapabilitiesAsync?: () => Promise<Record<string, unknown> | null>;
  focusBFCamAsync?: (x: number, y: number) => Promise<boolean>;
  setBFCamZoomAsync?: (ratio: number) => Promise<boolean>;
};
