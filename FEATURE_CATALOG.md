# BFCamExpo 功能分類與同步狀態

更新：2026-12-02。新版以本機 BFCam 1.1.4（`64f632c`）為同步基準。功能編號沿用 BFCam 的 FEATURE_CATALOG.md。

這份表記錄程式位置與差異，不代表 iOS 已完成實機或商店驗收。編號只用於文件，不加入 App；新增續編、不重排、不重用。輪廓調整 OVL-001 與照片參數 EDT-003 分開處理。

| 編號 | 功能 | Expo 程式位置 | 同步狀態與限制 |
|---|---|---|---|
| CAM-001 | 相機預覽與權限 | [src/components/Camera/CameraPreview.tsx](src/components/Camera/CameraPreview.tsx) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| CAM-002 | 相機錯誤恢復 | [src/utils/cameraErrors.ts](src/utils/cameraErrors.ts) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| CAM-003 | 快門與照片取得 | [src/screens/CameraScreen/CameraScreen.tsx](src/screens/CameraScreen/CameraScreen.tsx) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| CAM-004 | 倍率與超廣角切換 | [src/hooks/useCameraZoom.ts](src/hooks/useCameraZoom.ts) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| CAM-005 | 前後鏡頭與閃光燈 | [src/screens/CameraScreen/CameraScreen.tsx](src/screens/CameraScreen/CameraScreen.tsx) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| CAM-006 | 主畫面工具列與面板 | [src/components/CameraControls/CameraControls.tsx](src/components/CameraControls/CameraControls.tsx) | 本次同步：獨立主畫面輪廓調整、旋轉／重設；保留濾鏡入口，選單可垂直捲動。 |
| CAM-007 | 相機偏好保存 | [src/store/cameraPreferences.ts](src/store/cameraPreferences.ts) | 保留舊偏好格式，加入美食盤杯、角度、排列。 |
| CAM-008 | 工具面板收合 | [CameraControls.tsx](src/components/CameraControls/CameraControls.tsx) | 收合工具與倍率後可繼續拍攝、翻轉及調整閃光。 |
| CAM-009 | iOS 錄影與構圖引導 | [useVideoRecording.ts](src/hooks/useVideoRecording.ts) | H.264 錄影預設 1080p，可切換為 720p 並保留選擇。取景與三分線對齊 16:9。儲存時優先無轉碼封裝為 MP4，完整照片權限下寫入 BFCam 相簿。 |
| CMP-001 | 拍攝情境預設 | [src/scenarios/index.ts](src/scenarios/index.ts) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| CMP-002 | 構圖模板與線條顯示 | [src/templates/index.ts](src/templates/index.ts) | 保留 Expo 額外模板，追加來源最新五種模板；subjectScale 支援手動輪廓縮放。 |
| CMP-003 | 人物智慧構圖推薦 | [src/utils/compositionRecommender.ts](src/utils/compositionRecommender.ts) | 同步參考輪廓選擇：站／坐姿、排除自拍與對鏡；不依骨架斷言性別。 |
| CMP-004 | 景物與背景分析 | [src/utils/sceneComposition.ts](src/utils/sceneComposition.ts) | 同步背景構圖策略；原生回傳全部物件框而非僅美食。 |
| CMP-005 | 寵物與人物合照推薦 | [src/utils/subjectComposition.ts](src/utils/subjectComposition.ts) | 同步人物／寵物策略；原生 cat／dog 物件標籤是否可用須實機確認，不足時退回基本推薦。 |
| CMP-006 | 美食構圖 | [src/components/FoodComposition/FoodCompositionPicker.tsx](src/components/FoodComposition/FoodCompositionPicker.tsx) | 盤杯各 0～4、五種排列、三種角度及 iOS CoreMotion 自動角度；可拖曳縮放與旋轉的 SVG 輪廓。 |
| CMP-007 | 構圖評分與提示 | [src/utils/compositionScore.ts](src/utils/compositionScore.ts) | 同步上下提示修正；構圖評分與姿勢判定分離。 |
| CMP-008 | 智慧構圖狀態與清除 | [src/screens/CameraScreen/CameraScreen.tsx](src/screens/CameraScreen/CameraScreen.tsx) | 使用 Expo 分析取消旗標與重新分析 revision；未直接移入舊 RN 相機狀態實作。 |
| CMP-009 | 構圖分類瀏覽 | [src/templates/categories.ts](src/templates/categories.ts) | 新增靠牆、樓梯構圖分類；篩選保留原陣列索引，並補上 Expo 額外模板的分類。 |
| CMP-010 | 人物骨架選構圖 | [geometryComposition.ts](src/utils/geometryComposition.ts) | 依肩、髖與肢體關節決定推薦模板。 |
| CMP-011 | 背景主線條 | [compositionFrame.ts](src/utils/compositionFrame.ts) | 以低解析灰階畫面辨識風景、建築或未分類畫面的主要線條。 |
| CMP-012 | 實際主體輪廓與骨架 | [smartSubjectGeometry.ts](src/utils/smartSubjectGeometry.ts) | 顯示偵測骨架或可信的物件像素邊界。 |
| CMP-013 | 主體追蹤與穩定提示 | [liveComposition.ts](src/utils/liveComposition.ts) | 錄影以預覽快照維持主要人臉與提示，拍照沿用 Expo 的歷史穩定流程。 |
| CMP-014 | 構圖推薦姿勢 | [poseSuggestions.ts](src/templates/poseSuggestions.ts) | 來源的 17 種模板可搭配單人或雙人姿勢；保留 Expo 額外模板。 |
| CMP-015 | 場景快速搭配 | [guidedCapture.ts](src/scenarios/guidedCapture.ts) | 靠牆、樓梯、咖啡廳可一次套用模板與姿勢，重開 App 後保留搭配與位置。 |
| OVL-001 | 輪廓調整入口與鎖定 | [src/components/CameraControls/CameraControls.tsx](src/components/CameraControls/CameraControls.tsx) | 主畫面獨立調整輪廓／完成調整，開始時收合面板並停止智慧追蹤。 |
| OVL-002 | 輪廓拖曳與雙指縮放 | [src/components/CompositionOverlay/CompositionOverlay.tsx](src/components/CompositionOverlay/CompositionOverlay.tsx) | 參考 PNG 與美食 SVG 共用手勢；iPhone 手感待驗收。 |
| OVL-003 | 輪廓旋轉與重設 | [src/components/CameraControls/CameraControls.tsx](src/components/CameraControls/CameraControls.tsx) | 調整中直接顯示左右旋轉與重設。 |
| OVL-004 | 輪廓分類、選擇與素材 | [src/silhouettes/catalog.ts](src/silhouettes/catalog.ts) | 同步來源參考姿勢與透明 PNG；保留舊姿勢 ID 的讀取。 |
| OVL-005 | 輪廓透明度、顯示及跟隨倍率 | [src/components/CameraControls/CameraControls.tsx](src/components/CameraControls/CameraControls.tsx) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| OVL-006 | 新輪廓初始位置 | [src/utils/posePlacement.ts](src/utils/posePlacement.ts) | 同步安全區位置，選取新姿勢時重設手勢與旋轉。 |
| OVL-007 | 姿勢場景交叉篩選 | [src/silhouettes/poseScenes.ts](src/silhouettes/poseScenes.ts) | 支援九種場景、姿態、人物分類交叉篩選；含結果數、清除、無結果提示。 |
| POS-001 | 分步姿勢教學 | [src/components/PoseCoaching/PoseCoaching.tsx](src/components/PoseCoaching/PoseCoaching.tsx) | 同步分步教學；選姿勢、換鏡頭、重設後重啟。 |
| POS-002 | 基本動作自動判定 | [src/utils/poseReadiness.ts](src/utils/poseReadiness.ts) | 同步基本動作判定；連續兩次符合才到位；坐姿／多人／對鏡等不支援項目請自行確認。 |
| POS-003 | 原生關節、標籤與物件辨識 | [src/utils/poseDetection.ts](src/utils/poseDetection.ts) | 已有 Expo ML Kit 原生辨識；本次擴充分享、提醒與 iOS CoreMotion 水平儀。 |
| POS-004 | 姿勢教學收合與展開 | [src/components/PoseCoaching/PoseCoaching.tsx](src/components/PoseCoaching/PoseCoaching.tsx) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| EDT-001 | 編輯器分頁與互動 | [src/screens/EditorScreen/EditorScreen.tsx](src/screens/EditorScreen/EditorScreen.tsx) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| EDT-002 | 濾鏡與強度 | [src/filters/index.ts](src/filters/index.ts) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| EDT-003 | 照片色彩參數調整 | [src/filters/index.ts](src/filters/index.ts) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| EDT-004 | 裁切與幾何變換 | [src/filters/index.ts](src/filters/index.ts) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| EDT-005 | 一鍵美顏 | [src/utils/oneTapBeauty.ts](src/utils/oneTapBeauty.ts) | 接上免費額度檢查與來源美顏參數；缺少詳細膚質輪廓時降低強度。 |
| EDT-006 | 磨皮與膚色處理 | [src/filters/skinSmoothing.ts](src/filters/skinSmoothing.ts) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| EDT-007 | 五官與臉型調整 | [src/filters/faceReshape.ts](src/filters/faceReshape.ts) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| EDT-008 | 黑眼圈與局部修飾 | [src/filters/manualRetouch.ts](src/filters/manualRetouch.ts) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| EDT-009 | 手動筆刷與局部變形 | [src/filters/manualRetouch.ts](src/filters/manualRetouch.ts) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| EDT-010 | 編輯畫面縮放與平移 | [src/utils/editorViewport.ts](src/utils/editorViewport.ts) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| EDT-011 | 復原、重做與重設 | [src/screens/EditorScreen/EditorScreen.tsx](src/screens/EditorScreen/EditorScreen.tsx) | 保留既有 Expo 實作；程式存在不代表與來源行為完全一致，iOS 操作與輸出品質仍需實機逐項驗收。 |
| OUT-001 | 輸出渲染與照片儲存 | [src/filters/saveFilteredPhoto.ts](src/filters/saveFilteredPhoto.ts) | 成功相簿保存才計次；若體驗紀錄保存失敗，單獨提示，避免誤報照片儲存失敗。 |
| OUT-002 | 系統分享 | [src/screens/CameraScreen/CameraScreen.tsx](src/screens/CameraScreen/CameraScreen.tsx) | iOS 原生完成回報：取消不扣次。Android 分享面板正常交接後計次，系統不回報收件 App 的實際完成。 |
| PRO-001 | 體驗額度與輸出計次 | [src/hooks/usePremiumTrial.ts](src/hooks/usePremiumTrial.ts) | 同步 20 張、單張去重；草稿保留照片識別與智慧構圖使用狀態。 |
| PRO-002 | 方案、購買與恢復 | [src/hooks/useStoreBilling.ts](src/hooks/useStoreBilling.ts) | 同步 RevenueCat 月／年／買斷、恢復／管理／退款／兌換；來源公鑰為空，商店尚未開通／驗收。 |
| PRO-003 | 體驗提醒與通知 | [src/services/trialNotifications.ts](src/services/trialNotifications.ts) | 以 Expo 自訂原生模組提供 iOS UserNotifications、Android AlarmManager；系統權限與送達未驗收。 |
| PRO-004 | 測試存取與版本資格 | [src/store/testingAccess.ts](src/store/testingAccess.ts) | 以原生編譯旗標決定不限張數；預設與 production 為 false；closedTesting profile 明確啟用。 |
| SYS-001 | 多語系與文字元件 | [src/i18n/index.ts](src/i18n/index.ts) | 同步繁中／英／日／韓字典與顯示邊界；不翻譯儲存 ID。 |
| SYS-002 | 主題與共用視覺 | [src/theme.ts](src/theme.ts) | 保留 Expo 共用主題，新功能沿用其配色。 |
| REL-001 | Android APK 建置 | [android/app/build.gradle](android/app/build.gradle) | 本次 Android Kotlin 編譯受全域 Gradle lock 寫入權限阻擋；未產新 APK。 |
| REL-002 | Google Play AAB 與版本 | [android/app/build.gradle](android/app/build.gradle) | 保留 EAS production，新增 closedTesting；本次未產 AAB、未上傳／送審。 |
| REL-003 | 簽章與安裝相容性 | [android/app/build.gradle](android/app/build.gradle) | 保留 com.bfcam.expo 測試識別與既有簽章；未更換金鑰或卸載 App。 |

## iOS 建置追蹤

此專案已接上共用功能與 Swift 原生入口；JS／Hermes 匯出、Xcode 編譯、簽章安裝、實機操作與商店驗收分開記錄，見 [IOS_VALIDATION.md](IOS_VALIDATION.md)。Windows 環境未執行 Swift 編譯。

## 本次修改

主要：OVL-001～007、POS-001～003、CMP-002～009。相關：CAM-006／007、EDT-002／005、OUT-001／002、PRO-001～004、SYS-001。

同步姿勢素材、交叉篩選、教學與基本動作判定、美食與構圖分類；補 iOS 水平儀、分享結果與提醒。既有工作區修改保留，來源 BFCam 未修改。尚未提交、安裝、上傳或送審。

最終程式驗證：TypeScript、41 項 Node 測試、iOS Hermes／素材匯出通過。這些結果不取代 Swift／Xcode 與 iPhone／商店驗收。
