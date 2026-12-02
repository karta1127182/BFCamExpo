# iOS 功能同步與驗收

更新：2026-11-17。功能編號對照見 [FEATURE_CATALOG.md](FEATURE_CATALOG.md)。

## 已落地的程式

- 主畫面直接調整輪廓、拖曳／雙指縮放、左右旋轉與重設。
- BFCam 參考姿勢 PNG、人物／姿態／七種場景交叉篩選、收藏與最近使用。
- 分步姿勢教學、連續兩次符合才提示基本動作到位。切換／重新選擇姿勢或鏡頭會重設；不支援多人、坐姿、對鏡及細節動作時明確提示自行確認。
- 人物與背景構圖策略、新參考輪廓、七種構圖分類，以及大景小人、視線留白、倒影、填滿畫面、黃金分割模板。保留 Expo 原有額外模板。
- 美食盤杯數、五種排列、俯拍／斜拍／平拍，並可調整輪廓。
- iOS CoreMotion 水平儀，退出風景分析／背景時停止取樣。
- 既有修圖、原圖輸出、草稿恢復與相簿流程；一鍵美顏接上來源參數及體驗資格。
- iOS 原生系統分享完成回報；取消不扣體驗張數。Android 分享面板只回報正常交接，無法證明收件 App 的操作完成。
- 20 張免費體驗、同張去重、草稿保留計次識別、方案／恢復／管理／退款／兌換，以及 iOS／Android 原生到期提醒。
- 繁中、英文、日文、韓文顯示字典；ID 不翻譯。

## 驗證狀態

| 層次 | 結果 |
|---|---|
| TypeScript 與 Node 邏輯測試 | `npm run check` 通過：TypeScript 與 41 項 Node 測試，0 失敗。 |
| iOS JavaScript／Hermes 與圖片匯出 | 最終程式已成功匯出至 `dist/ios-parity`；含新姿勢圖片與 23 種模板。 |
| Android 原生 Kotlin 編譯 | 已嘗試，受 `C:\Users\karta\.gradle\wrapper\dists\gradle-9.3.1-bin\…zip.lck` 的寫入權限阻擋；不是 Kotlin 編譯成功證明。 |
| iOS Swift／CocoaPods／Xcode | 本機 Windows 未編譯；尚未取得 IPA。 |
| iPhone 真機相機、手勢、權限、相簿、分享 | 未驗收。 |
| App Store／RevenueCat 購買、恢復、到期與通知 | 未驗收；來源專案的商店公鑰目前為空，未自行填入或申請金鑰。 |
| 發行 | 未產新版 APK／AAB／IPA、未安裝、未上傳或送審。 |

## Mac 開發版

本專案目前實際依賴 Expo SDK 58。不能把歷史 SDK 57 APK 的測試當成本次 iOS 原生驗收。

```sh
npm ci
npm run check
npm run ios -- --device
npm run start:dev
```

新加入 RevenueCat 原生套件、分享／提醒／水平儀與編譯旗標後，必須重建原生 App；只重載 JavaScript 不會加入這些功能。Expo Go 不包含本專案的 ML Kit／原生相機擴充。

來源使用的 `react-native-purchases@11.0.0` 與三個 RevenueCat 相依套件已沿用同一組 lockfile integrity。由於本次 npm DNS 無法解析，當前 node_modules 從本機 BFCam 已安裝的相同套件取得；未假稱 `npm install` 成功。連網後請用上述 `npm ci` 確認乾淨安裝。

## EAS 與測試額度

```sh
# 一般內測，保留 20 張額度，可用來驗證計次
npx eas-cli build --platform ios --profile preview

# 明確開放不限張數的封閉測試二進位
npx eas-cli build --platform ios --profile closedTesting
```

需有可用的 Apple 開發者帳號、簽章與內測裝置設定，本次未啟動雲端建置。

- 一般開發、preview、production 預設不免額度。
- iOS `closedTesting` profile 在 CocoaPods 安裝時以 `BFCAM_CLOSED_TESTING=true` 編入原生常數。
- Android 使用 `-PbfcamClosedTesting=true` 編入原生常數。
- production 明確設定 `BFCAM_CLOSED_TESTING=false`。不得把不限額度的測試二進位提升為正式發行。
- JS 更新與本機儲存不能把正式版本改為不限額度版。
- 保留既有 `com.bfcam.expo` 測試 Bundle ID；未改為正式商店 App 或變更簽章。

## iPhone 必測清單

1. 允許／拒絕相機與相簿權限，背景切回、鎖屏、換鏡頭、連續拍照，確認能恢復預覽。
2. 前／後／可用超廣角、實際倍率範圍、對焦及曝光；能力依 iPhone 型號驗證。
3. 主畫面直接調整輪廓；小螢幕、大字體、安全區、鎖定、縮放、旋轉、重設。
4. 人物、姿態、場景交叉篩選，不因篩選改變已選姿勢；清除與空結果；收藏／最近重新開啟。
5. 教學換姿勢即重設；自動判定關閉時不取樣；缺關節不成功；不支援姿勢不誤報到位。
6. 智慧構圖：人物進出、多人變化、站／坐姿、新輪廓、重新分析、前鏡像、背景、寵物。ML Kit 無法提供細分類物件標籤時保留退回，不宣稱已準確辨識人寵關係。
7. 新模板分類與各模板尺寸；美食三種角度、盤杯數、排列及回到人物輪廓；水平儀與背景停止。
8. 相簿匯入、大圖修圖、多人臉、一鍵美顏、黑眼圈、筆刷與復原；對比畫質、原尺寸輸出、草稿與中斷恢復。
9. 儲存成功計一次；同張再儲存／分享不重扣；分享取消不扣；失敗不扣；額度用完可基本拍照與手動修圖。
10. 商店設定完成後使用 sandbox 帳號驗證價格、試用資格、購買、恢復、取消／到期、退款與兌換；通知允許／拒絕／取消排程。
11. VoiceOver、繁中／英／日／韓、iPad 分享 popover（如納入 iPad 支援）。

未取得上述驗收證據前，不將「程式同步」標示為「iOS 全功能已通過」。

本次最終執行紀錄：`.expo/ios-parity-check.log`、`.expo/ios-parity-export.log`、`.expo/ios-parity-evidence.json`。程式差異格式檢查通過；原生與實機狀態如上。
