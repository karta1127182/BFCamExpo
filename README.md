## 2026-11-17 BFCam／iOS 功能同步

目前依 BFCam 最新工作區同步姿勢素材、場景／姿態篩選、教學與基本動作判定、美食構圖、構圖分類、Pro 額度與方案、多語系，並補 iOS 水平儀、通知及分享完成回報。

固定功能編號與差異：[FEATURE_CATALOG.md](FEATURE_CATALOG.md)。建置、驗證狀態及 iPhone 驗收：[IOS_VALIDATION.md](IOS_VALIDATION.md)。下面的舊 SDK 57 紀錄保留為歷史，不能代表目前 SDK 58 已通過原生或真機驗收。

# BFCamExpo 測試

安裝依賴後，在專案根目錄執行 `npm test`。
執行型別檢查與全部邏輯測試：`npm run check`。
兩個入口會先套用目前 SDK 對應的相機擴充，失敗會回傳非零結束碼。
邏輯測試不需要模擬器或 Metro，不代表實機拍攝與手勢驗收完成。

本專案包含自訂原生模組，App 測試請使用 `npm run android:dev` 建立開發版，再使用 `npm run start:dev`；Expo Go 無法完整測試。
目前原始碼依賴為 SDK 58；先前 SDK 57 APK 的驗證不代表目前原始碼已完成原生建置驗收。

---

# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.

## iOS 啟動時找不到 BFCamPoseDetector

這代表目前 App 二進位檔未包含本地原生模組。Expo Go 無法動態載入它；路由的 default export 與 ErrorBoundary 錯誤可能是原生模組匯入失敗後的連帶訊息。
缺少模組時首頁會顯示開發版安裝指引，不會假裝可使用完整功能。
在 Mac 上安裝依賴後執行 `npm run ios -- --device` 建置並安裝，再使用 `npm run start:dev` 連線。Windows 無法本機編譯 iOS，可改用 EAS 雲端建置；本次未執行雲端建置或 iOS 安裝驗收。
