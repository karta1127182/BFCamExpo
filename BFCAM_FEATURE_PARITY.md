# BFCam 功能同步紀錄

## 2026-11-02 重新複查：尚未跟齊的新版功能

本次直接讀取兩份 BFCam 原始碼。`C:\Workspace\BFCam` 的改善文件日期為 2026-09-21；`C:\Users\karta\.codex\worktrees\a7d6\BFCam` 的改善文件已更新至 2026-10-30，且下列功能可在其原始碼找到。以後者作為本次較新的本機比對基準；這不代表已查證遠端分支或商店版本。

| 優先 | 尚缺項目 | Expo 現況與影響 | 新版 BFCam 來源證據 |
| --- | --- | --- | --- |
| P0 | 推拉分批渲染 | EditorScreen:281 仍限制總計 48 筆；manualRetouch:71 只取前 48 筆。新版將每批 48 筆串接，不限制總筆數。 | filters/manualRetouch.ts:5、filters/faceReshape.ts:90 |
| P0 | 變形後觸控反算 | EditorScreen:209 的 screenToSource 處理縮放、旋轉及翻轉，但未反算既有臉部／局部變形；先推拉再畫筆或修復有落點偏移風險。 | filters/faceReshapeModel.ts:40、screens/EditorScreen/EditorScreen.tsx:388 |
| P0 | 草稿與離開保護 | 沒有 editorDraft 儲存、恢復、v1→v2→v3 migration；重拍直接刪除來源，未提供未儲存修改確認，也沒有編輯頁 Android 返回攔截。 | store/editorDraft.ts、screens/EditorScreen/EditorScreen.tsx:254、262、268 |
| P1 | 相簿匯入 | 目前只能把拍攝照片送入編輯器，沒有選圖入口、限定相片授權及 content://／iOS 相簿資產轉換流程。 | screens/CameraScreen/CameraScreen.tsx:283、316、800；原生 GalleryImportModule |
| P1 | 高解析預覽與輸出保護 | 目前直接載入原圖編輯；缺少 >2048px 編輯預覽、輸出百分比／取消、背景輸出保護、程序中斷恢復與七天暫存清理。既有輸出中狀態與 finally 釋放不等於上述功能。 | screens/CameraScreen/CameraScreen.tsx:281、295、457、471、846；utils/backgroundExport.ts、store/exportRecovery.ts |
| P1 | 進階精細修圖 | 缺可調羽化、局部橡皮擦、修復取樣放大小窗，以及新版 10 層 smoothstep 修復融合。 | screens/EditorScreen/EditorScreen.tsx:178、240、615；filters/manualRetouch.ts |
| P1 | 多人美顏範圍與強度 | 缺全部／目前人臉選擇及 0～150% 自然程度。 | screens/EditorScreen/EditorScreen.tsx:611、612 |
| P1 | 編輯操作介面 | 缺三段修容面板、膚質／五官／塑形／修復分組、可拖曳前後分割比較；一般調整仍用 ±10% 按鈕，缺連續滑桿與單項重設。 | screens/EditorScreen/EditorScreen.tsx；Expo 對應位置為 410、454 |
| P1 | 新版智慧構圖 | 目前人物每兩秒照片分析；缺新版多人空間配對歷史、人物／場景歷史穩定化、依模板可拍判定、穩定後自動拍攝、美食物件框、Android 風景水平儀、分析能力狀態提示。已有基本人物／美食／風景分類，不能將整項說成沒有。 | utils/smartComposition.ts；screens/CameraScreen/CameraScreen.tsx:224、239、749、1124、1163、1483 |
| P1 | AE/AF 鎖定及曝光補償 | 已有點按對焦；尚缺長按鎖定／點按解除、上下滑動曝光補償及 EV 提示。 | components/Camera/CameraPreview.tsx:135、156、208 |
| P2 | 進階裁切與輸出選項 | 目前只有比例置中裁切、90° 旋轉與翻轉，JPEG 固定品質 95；缺拖曳／縮放裁切、±15° 水平校正、水平／垂直透視、長邊／JPEG 品質選擇、EXIF／GPS 明確開關。 | filters/index.ts、utils/perspective.ts、screens/EditorScreen/EditorScreen.tsx；Expo filters/index.ts:98、saveFilteredPhoto.ts 尾段 |
| P2 | 收藏與引導 | 缺濾鏡／姿勢收藏與最近使用、首次四步快速上手與設定頁重開入口；新版無障礙補強也未完整同步。 | components/CameraControls/CameraControls.tsx:31、129；screens/EditorScreen/EditorScreen.tsx:18；screens/CameraScreen/CameraScreen.tsx:453 |

來源證據欄的路徑相對於較新的 a7d6 BFCam 工作目錄。這是原始碼審查結果，本次沒有執行功能移植、重建 APK 或真機測試。建議依 P0 修圖與資料安全 → 相簿／輸出 → 精細操作 → 智慧構圖／拍攝控制 → P2 的順序補齊。

另列為驗收缺口，而非未實作：目前 Expo 原生超廣角、點按對焦與倍率已有 Android 建置紀錄，但尚無本輪實機安裝、操作或成像驗收，iOS 尚未建置。會員／購買在較新的 BFCam 本身也尚未接入，不列為 Expo 漏移植功能。此前 9 項檢查只涵蓋局部推薦／能力解析，不能當作整體功能同等的證據。

日期：2026-11-02。比對來源：`C:\Workspace\BFCam\src` 的目前檔案（包含未提交內容），目標：本專案目前檔案。沒有修改來源專案，也沒有提交或推送。

## 本輪同步

| 功能 | 本輪結果 |
| --- | --- |
| 修容筆刷 | 單指筆觸先暫存，放開才寫入復原紀錄；加入第二指或手勢中斷會取消暫存筆觸 |
| 筆刷範圍 | 加入磨皮、美白、推拉、修復筆的範圍游標 |
| 輪廓選單 | 接上既有男、女、多人、通用人物與其他分類，沿用 BFCam 相機面板樣式 |
| 智慧人像構圖 | 同步依人數、臉大小及身體關節選擇輪廓的演算法；推薦包含實際位置與尺寸，套用時保留 |
| 人物追蹤 | 智慧人物構圖開啟後，每 2 秒以 Expo 照片分析更新位置、平滑輪廓與中文提示；離開、背景、開閃光燈時停止。非人物場景保留原有一次分析 |
| 相機恢復 | 啟動失敗顯示重新啟動按鈕，不再靜默忽略未啟動錯誤 |
| 暫存清理 | 初次分析、追蹤分析的照片在成功、失敗及取消後清理 |
| 視覺 | 同步推薦面板、偵測框、構圖評分的共用色彩 |

Expo 的人臉與關節原生模組、相簿儲存、分享、檔案輸出及照片尺寸換算均保留。文件依據：[Expo 57](https://docs.expo.dev/versions/v57.0.0/)、[Camera](https://docs.expo.dev/versions/v57.0.0/sdk/camera/)。

## 平台差異與待驗收

- Expo 的追蹤為定期照片分析，不是 VisionCamera 的逐幀處理；照片分析期間短暫共用拍照鎖，需真機量測更新速度與快門手感。
- 後續已加入超廣角選擇及指定座標對焦的原生擴充，見下方「原生相機擴充」。手機是否開放超廣角鏡頭、對焦能力及實際視野仍需真機確認。
- 前述比對僅涵蓋 `C:\Workspace\BFCam`，不能代表所有 BFCam 工作目錄的最新版。2026-11-02 複查發現 `C:\Users\karta\.codex\worktrees\a7d6\BFCam` 已有草稿與進階裁切；先前將草稿概括為來源尚未實作不正確。詳見下方複查。
- 待 Android/iOS 真機測試：單指轉雙指不留筆跡、正常筆觸一次復原、游標隨旋轉與縮放、多人輪廓、前鏡頭方向、追蹤後立即拍照、背景返回、重試、儲存與分享。
- 沒有把 TypeScript、測試或 JavaScript 打包視為原生建置與真機驗收。

## 重現檢查

```powershell
node node_modules/typescript/bin/tsc --noEmit
node --test scripts/check-feature-parity.cjs
# 若 Hermes 無法寫入系統暫存目錄，僅在此命令所在程序設定：
New-Item -ItemType Directory -Force .expo/parity-temp | Out-Null
$env:TEMP = (Resolve-Path .expo/parity-temp).Path
$env:TMP = $env:TEMP
node node_modules/expo/bin/cli export --platform android --output-dir dist/feature-parity
```

原生開發版沿用 `npm run android:dev`、`npm run start:dev`；iOS 建置需要 macOS/Xcode。自訂原生模組需要 development build。

## 前一輪驗證結果

- TypeScript：通過。
- `check-feature-parity.cjs`：6 項測試通過，涵蓋人數輪廓、人像尺寸、無臉關節辨識、前鏡頭座標、平滑處理及分類。
- Android Hermes 匯出：通過，產物位於 `dist/feature-parity`。首次使用系統暫存目錄失敗，改用 `.expo/parity-temp` 後通過。
- `git diff --check`：通過（僅涵蓋 Git 已追蹤內容；主要應用程式檔案在本輪開始前即為未追蹤狀態）。
- 本輪未建置或安裝 APK、未執行 iOS 建置、未完成真機驗收。


## 原生相機擴充（續作）

- Android：透過 CameraX 列舉同方向可綁定的鏡頭，依焦距／感光元件寬度比較視野，僅在存在較廣鏡頭時提供入口。選取的 ID 綁定至 Expo 原本的預覽與拍照流程。失敗時卸載該預覽並退回預設鏡頭。
- iOS：列舉系統廣角／超廣角鏡頭，沿用 Expo 的 selectedLens，使用實際 localizedName，避免依英文名稱猜鏡頭。
- 點按對焦：Android 使用 PreviewView.meteringPointFactory 轉換位置，交由 FocusMeteringAction 執行 AF/AE；iOS 使用預覽層的座標轉換設定原生對焦點。不支援點按對焦時顯示說明。
- 縮放：取得目前鏡頭的原生最小／最大倍率，直接設定實際 zoom ratio。未取得能力時不顯示猜測的倍率按鈕；切換鏡頭時歸回 1 倍。
- 舊開發版未含擴充時，保留基本拍照與捏合縮放。超廣角與點按對焦需要重新安裝本輪原生建置，不會只靠更新 JavaScript 生效。

### 可重現性

擴充固定搭配 expo-camera 57.0.5，安裝後由 postinstall 執行 scripts/patch-expo-camera.cjs；原生程式位於 scripts/native-camera。腳本先驗證全部修改位置再寫入，可重複執行。版本或來源不符時會停止，避免升版後誤套修改。package.json 要求 Android／iOS 的 expo-camera 從原始碼建置；既有 CameraX／ListenableFuture 相容處理也納入安裝腳本，以保留乾淨安裝後的建置條件。

檢查與建置：

```powershell
node scripts/patch-expo-camera.cjs
node node_modules/typescript/bin/tsc --noEmit
node --test scripts/check-feature-parity.cjs
cd android
.\gradlew.bat :expo-camera:compileDebugKotlin --offline --console=plain
.\gradlew.bat :app:assembleDebug '-PreactNativeArchitectures=arm64-v8a,x86_64' --offline --max-workers=2 --console=plain
```

驗收需包含：不支援超廣角的手機不顯示入口；前後鏡頭、主鏡頭與超廣角連切 20 次後仍可拍照；視野確實變寬；各方向點按畫面角落可正確對焦；切換失敗退回主鏡頭；背景返回；儲存與分享方向正常。iOS 的對焦 Promise 表示系統接受設定，不能代表對焦清晰度已通過驗收。


## 續作驗證結果

- 最新 TypeScript 檢查通過。
- 9 項回歸測試通過。
- 最新 Android Hermes 匯出通過：`dist/feature-parity`。
- 最後版 Android 相機 Kotlin 擴充編譯通過；對焦能力判斷使用硬體能力，不等待預覽首幀的座標轉換。
- Android APK：建置通過（arm64-v8a／x86_64）。檔案：`dist/BFCamExpo-camera-controls-64bit-debug.apk`，279,094,861 bytes。已檢查 DEX，確認包含原生擴充類別與能力讀取、點按對焦、實際倍率指令。
- APK SHA-256：`E4E84B269803DB67C297100435AEC13C0AAD56F7E2E94FD934A4A6CA45E7BDD8`。
- 此為 development build；使用時先啟動 `npm run start:dev` 並連接裝置。
- 建置完成後再次檢查 ADB，目前沒有連線裝置。本輪 APK 尚未安裝或啟動驗證。
- iOS 原生程式已加入，未在 macOS／Xcode 建置。真機超廣角視野及對焦清晰度均未驗收。
