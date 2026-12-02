import {requireOptionalNativeModule} from 'expo';

// Native build constant only: never persist this exemption across app updates.
export const closedTesting = requireOptionalNativeModule<{closedTesting?: boolean}>('BFCamPoseDetector')?.closedTesting === true;
