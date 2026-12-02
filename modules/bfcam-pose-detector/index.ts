// Re-export the native module. On web, it will be resolved to BFCamPoseDetectorModule.web.ts
// and on native platforms to BFCamPoseDetectorModule.ts
export { default } from './src/BFCamPoseDetectorModule';
export * from './src/BFCamPoseDetector.types';

export {isBFCamNativeAvailable} from './src/BFCamPoseDetectorModule';
