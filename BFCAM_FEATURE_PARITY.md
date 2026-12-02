## 2026-12-02 BFCam 1.1.4 同步

- 新增 iOS 錄影、可選錄音、三分線與人物方向提示，支援影片儲存重試。錄影使用 16:9 取景，完成後優先封裝為 MP4，完整照片權限下存入 BFCam 相簿。
- 新增 28 款寵物、靠牆、樓梯與街拍姿勢，加入構圖推薦姿勢與場景快速搭配，並保留上次選定的場景與姿勢。
- 智慧構圖加入骨架與背景線條分析、物件邊界及高信心物件分類；美食擺盤加入 iOS 自動角度。
- 相機和修圖工具可收合，並補上照片預覽縮放與平移。
- 驗證結果見 [IOS_VALIDATION.md](IOS_VALIDATION.md)。

## 2026-11-17 BFCam／iOS 功能同步

目前依 BFCam 最新工作區同步姿勢素材、場景／姿態篩選、教學與基本動作判定、美食構圖、構圖分類、Pro 額度與方案、多語系，並補 iOS 水平儀、通知及分享完成回報。

固定功能編號與差異：[FEATURE_CATALOG.md](FEATURE_CATALOG.md)。建置、驗證狀態及 iPhone 驗收：[IOS_VALIDATION.md](IOS_VALIDATION.md)。下面的舊 SDK 57 紀錄保留為歷史，不能代表目前 SDK 58 已通過原生或真機驗收。

# BFCam 功能同步紀錄

## 2026-11-02 剩餘差距收尾

- 已把寵物、商品、建築分類接回實際 `detectScene` 流程，沿用場景歷史穩定化；低信心標籤不會僅因其他無關標籤信心高就誤觸發。
- 已新增獨立「重新分析」，清除舊結果並重新啟動分析週期。
- 已加入構圖就緒、倒數與拍攝震動，拍攝白色淡出回饋，以及儲存／分享失敗視窗的「立即重試」。
- 已加入依硬體倍率範圍過濾的 10× 快捷鍵，超出鏡頭範圍時不顯示。
- 新原生版本提供預覽取樣：Android 讀取 PreviewView 畫面，iOS 從 AVCaptureVideoDataOutput 保存縮小後影格；JS 每 500ms 嘗試分析一次，分析中跳過下一次，避免堆積。它不觸發拍照快門、不佔用照片擷取鎖，也不因開啟閃光燈就停止分析。
- 預覽取樣與 VisionCamera 逐幀偵測不是同一條管線，不宣稱達到相同 FPS。舊安裝版或不支援預覽取樣的鏡頭仍安全回退為兩秒照片分析；回退時保留閃光燈保護。效能與前後鏡頭方向仍需裝置驗收。
- TypeScript 與 22 項邏輯檢查通過；增加分類實際入口、場景穩定化、硬體 10× 範圍與舊安裝版預覽能力檢查。
- 已完成內含 JS／資源、不需 Metro 的 ARM64 Release 側載 APK：`dist/BFCamExpo-parity-arm64-release.apk`，67,070,692 bytes；SHA-256：`2619E82D10692C9DA0DC6CF6902AF683A39D8CE2D7DFF7AEB8046DA9C3A29533`。簽署採專案現有 debug keystore，供側載測試，非商店正式簽署。
- 最終 Android 建置成功（`.expo/parity-release-delivery.log`）；Pixel_8 Android 37.1 x86_64／ARM64 轉譯模擬器在 Wi-Fi、行動數據關閉且無 ADB reverse 時冷啟動成功（12,225ms），可拍照、載入編輯器並儲存。最終儲存顯示「已儲存」，MediaStore 只有一筆本次輸出：`Pictures/BFCam/bfcam-edited-1793606920676.jpg`，1080×2400，23,784 bytes。證據：`.expo/parity-release-evidence.json`、`.expo/final-result.xml`、`.expo/final-media-result.txt`。
- 已修正原生模型每次分析重新載入，改為重用並於卸載時釋放；修正相機頁安全邊界與提示重疊；使用可重建保留的設定外掛啟用安裝時解壓原生程式庫，解決上述模擬器的獨立版啟動問題；首次建立相簿使用 SDK 57 的移動參數，避免複製出兩筆輸出。
- 模擬器驗證不等於實機成像、手勢、限定照片權限、長時間效能／記憶體驗收；iOS 尚未編譯。相機切換編輯器時記錄到非致命 Reanimated 同步更新警告，流程仍可完成，保留實機轉場檢查。未提交或推送。

## 2026-11-02 缺口補齊實作

下方「重新複查」表保留當時發現的缺口，並非本輪完成後的現況。本輪已將較新的 a7d6 BFCam 共用編輯核心移入 Expo，保留 Expo SDK 57 相機、非同步 ML 分析與相簿整合，沒有引入 VisionCamera／Nitro Image。

| 項目 | 本輪結果 |
| --- | --- |
| 推拉與座標 | 每批 48 筆串接渲染，可超過 48 筆；筆刷／推拉起終點反算既有變形；保持一次筆觸一次歷史及雙指取消 |
| 草稿 | v1→v2→v3 migration、損壞資料檢查、離開確認、Android 返回攔截、背景保存、重新開啟恢復；輸出前先保存最新編輯 |
| 相簿 | 分頁選圖、限定照片授權、content URI／iOS 資產轉成本機私有副本、方向正規化、編輯後另存副本 |
| 高解析與輸出 | 最長 2048px 編輯預覽，原圖座標及全尺寸輸出；尺寸／JPEG 品質、百分比／取消、互斥輸出鎖、失敗保留編輯 |
| 背景與清理 | Android dataSync 前景服務、iOS background task、輸出中斷標記與恢復提示、私有暫存及七天過期清理；不保證程序被終止後仍繼續渲染 |
| 精細修圖 | 羽化、局部橡皮擦、十層 smoothstep 修復融合、來源取樣放大窗、全部／目前人臉及 0～150% 美顏自然程度 |
| 編輯介面 | 三段面板、修容分組、分割比較、連續調整滑桿與單項重設、收藏／最近使用、相關無障礙操作 |
| 智慧構圖 | 多人空間配對與歷史穩定化、依模板可拍判定、連續穩定後選擇自動拍攝、場景歷史、美食物件框、Android 水平儀及分析能力狀態 |
| 拍攝控制 | 倒數、長按 AE/AF 鎖定／點按解除、曝光補償與 EV 提示；沿用硬體能力決定超廣角、倍率和對焦可用性 |
| 裁切與資訊 | 拖曳／縮放裁切、±15° 水平校正、水平／垂直透視、EXIF 保留與 GPS 獨立開關，預設移除 |
| 引導 | 首次四步快速上手、略過／前後步驟、設定重新開啟 |

此階段原先採約兩秒一次照片分析；目前已由上方「剩餘差距收尾」的預覽取樣取代，僅舊原生版本回退照片分析並保留閃光燈保護。iOS 水平儀未另增，與此次來源 Android 水平儀範圍一致。

驗證分層：TypeScript 與 19 項 Node 檢查已通過；涵蓋六十筆推拉、雙指取消、修復合成強度、旋轉裁切、透視反算、草稿升級／損壞清理、輸出恢復、多人配對、場景優先順序及場景建議能找到對應模板。新增的黃金螺旋、留白、層次風景、地平線、俯拍與餐桌模板也已同步。Android 原生編譯與 Hermes 匯出已各通過，最終交付資訊見下方。iOS 原生程式與依賴已同步，尚未在 macOS/Xcode 編譯。

此階段檢查時 ADB 裝置清單為空；後續模擬器驗證見上方收尾紀錄，仍未宣稱實機安裝、拍攝、限定授權、手勢、成像品質或背景輸出驗收完成；12MP／48MP 記憶體與連續輸出仍需裝置量測。TalkBack、大字體與小螢幕排版也保留為人工驗收。未操作提交或推送。

### Android 交付

- APK：`dist/BFCamExpo-feature-completion-64bit-debug.apk`，286,513,256 bytes，支援 arm64-v8a／x86_64。
- SHA-256：`76AAD247894454A91505A4AFAC762F62E9EFDB06CE2BEAFCD9F1CB5F1D90C88F`。
- 這是需要 Metro 的原生開發版，安裝後以 `npm run start:dev` 提供目前工作目錄程式；不是不依賴電腦的離線 Release APK。
- 原生交付建置：`.expo/feature-completion-delivery.log`，`BUILD SUCCESSFUL in 1m 2s`，578 tasks。
- APK DEX 已核對包含影像準備、物件辨識、輸出服務、水平儀停止、AE/AF 鎖定與曝光控制方法，詳見 `.expo/feature-completion-evidence.json`。
- 型別／邏輯檢查：`node node_modules/typescript/bin/tsc --noEmit`、`node --test scripts/check-editor-completion.cjs scripts/check-feature-parity.cjs`。
- Hermes 匯出使用專案內 `.expo/parity-temp` 作 TEMP／TMP；系統 sandbox 暫存路徑第一次匯出遭拒寫入，改用專案內暫存後已成功。最終日誌：`.expo/feature-completion-export-delivery.log`。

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
