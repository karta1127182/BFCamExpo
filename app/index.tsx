import React from 'react';
import {ScrollView, Text, View} from 'react-native';
import {isBFCamNativeAvailable} from '../modules/bfcam-pose-detector';
import {CameraScreen} from '../src/screens/CameraScreen/CameraScreen';

export default function Index() {
  if (!isBFCamNativeAvailable) {
    return <View style={{flex: 1, backgroundColor: '#101820', justifyContent: 'center', padding: 24}}>
      <ScrollView contentContainerStyle={{flexGrow: 1, justifyContent: 'center', gap: 16, paddingVertical: 48}}>
        <Text accessibilityRole="header" style={{color: '#fff', fontSize: 24, fontWeight: '700'}}>請使用 BFCam 開發版</Text>
        <Text style={{color: '#ddd', fontSize: 17, lineHeight: 27}}>目前安裝的 App 缺少 BFCam 必要元件，無法啟動拍攝與修圖。Expo Go 不包含這些元件，重新整理不會補上。</Text>
        <Text selectable style={{color: '#ddd', fontSize: 16, lineHeight: 26}}>iPhone：請安裝包含 BFCam 原生模組的 iOS 開發版，再連線到本專案。可在 Mac 使用 Xcode 建置，或使用 EAS 雲端建置。</Text>
        <Text selectable style={{color: '#ddd', fontSize: 16, lineHeight: 26}}>已安裝開發版仍看到此頁時，請重新建置並安裝目前版本，再使用 npm run start:dev 連線。</Text>
      </ScrollView>
    </View>;
  }
  return <CameraScreen />;
}