import {Alert, Pressable, Text, View} from '../../i18n/components';
import React, {useRef, useState} from 'react';
import {ActivityIndicator, FlatList, Modal} from 'react-native';
import {Image} from 'expo-image';
import * as Library from 'expo-media-library/legacy';

export function LibraryPicker({visible, onClose, onPick}: {visible: boolean; onClose: () => void; onPick: (uri: string) => Promise<void>}) {
 const [assets, setAssets] = useState<Library.Asset[]>([]);
 const [busy, setBusy] = useState(false);
 const [cursor, setCursor] = useState<string>();
 const [hasNext, setHasNext] = useState(true);
 const loading = useRef(false);
 const load = async (reset = false) => {
  if (loading.current || (!reset && !hasNext)) return;
  loading.current = true; setBusy(true);
  try {
   const permission = await Library.requestPermissionsAsync(false, ['photo']);
   if (!permission.granted) throw new Error('需要相簿權限；也可只授權選取的照片。');
   const page = await Library.getAssetsAsync({first: 60, after: reset ? undefined : cursor, mediaType: Library.MediaType.photo, sortBy: [Library.SortBy.creationTime]});
   setAssets(previous => reset ? page.assets : [...previous, ...page.assets.filter(asset => !previous.some(item => item.id === asset.id))]);
   setCursor(page.endCursor); setHasNext(page.hasNextPage);
  } catch (error) {Alert.alert('無法開啟相簿', String(error));}
  finally {loading.current = false; setBusy(false);}
 };
 return <Modal visible={visible} onShow={() => {void load(true);}} onRequestClose={onClose} animationType="slide">
  <View style={{flex: 1, paddingTop: 48, paddingHorizontal: 14, backgroundColor: '#10151b'}}>
   <Text style={{color: 'white', fontSize: 22}}>選擇照片 · 編輯後另存副本</Text>
   <Pressable accessibilityRole="button" onPress={onClose} disabled={busy} style={{padding: 14}}><Text style={{color: '#ffe49a'}}>返回相機</Text></Pressable>
   <FlatList data={assets} numColumns={3} keyExtractor={item => item.id} onEndReached={() => {void load();}} onEndReachedThreshold={.4} ListEmptyComponent={!busy ? <Text style={{color: 'white'}}>目前沒有可存取的照片，可到系統設定調整授權。</Text> : undefined} renderItem={({item}) => <Pressable accessibilityRole="button" accessibilityLabel={`編輯 ${item.filename}`} disabled={busy} style={{width: '33.33%', aspectRatio: 1, padding: 3}} onPress={() => {
    if (loading.current) return; loading.current = true; setBusy(true);
    void Library.getAssetInfoAsync(item, {shouldDownloadFromNetwork: true}).then(info => onPick(info.localUri ?? info.uri)).then(onClose).catch(error => Alert.alert('無法匯入', String(error))).finally(() => {loading.current = false; setBusy(false);});
   }}><Image source={{uri: item.uri}} style={{width: '100%', height: '100%'}} contentFit="cover" /></Pressable>} />
   {busy && <ActivityIndicator accessibilityLabel="正在讀取照片" color="#ffe49a" />}
  </View>
 </Modal>;
}

const steps = [
 ['相簿', '左上角「相簿」可以匯入舊照片，編輯後另存副本，保留原圖。'],
 ['智慧構圖', '下方開啟智慧構圖，依畫面提示調整站位；穩定後可選擇自動拍攝。'],
 ['取景與拍攝', '雙指調整倍率，點按對焦，長按鎖定 AE/AF，上下滑動調整曝光。鏡頭能力依手機提供。'],
 ['編輯照片', '拍照後使用濾鏡、修容與裁切。修改會保存草稿；設定裡可重開這份導覽。'],
];
export function QuickStart({visible, onClose}: {visible: boolean; onClose: () => void}) {
 const [step, setStep] = useState(0);
 return <Modal visible={visible} transparent onShow={() => setStep(0)} onRequestClose={onClose} animationType="fade"><View style={{flex: 1, justifyContent: 'center', backgroundColor: '#000b', padding: 24}}><View accessibilityViewIsModal style={{backgroundColor: '#19212b', padding: 22, borderRadius: 20, gap: 18}}>
  <Text accessibilityRole="header" style={{color: '#ffe49a', fontSize: 23}}>{step + 1}/4 · {steps[step][0]}</Text><Text style={{color: 'white', fontSize: 17}}>{steps[step][1]}</Text>
  <View style={{flexDirection: 'row', justifyContent: 'space-between'}}>{step > 0 && <Pressable accessibilityRole="button" onPress={() => setStep(value => value - 1)} style={{padding: 14}}><Text style={{color: 'white'}}>上一步</Text></Pressable>}<Pressable accessibilityRole="button" onPress={onClose} style={{padding: 14}}><Text style={{color: 'white'}}>略過</Text></Pressable><Pressable accessibilityRole="button" onPress={() => step === 3 ? onClose() : setStep(value => value + 1)} style={{padding: 14}}><Text style={{color: '#ffe49a'}}>{step === 3 ? '開始使用' : '下一步'}</Text></Pressable></View>
 </View></View></Modal>;
}
