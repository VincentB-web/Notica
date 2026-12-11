# Notica

A quiet, mobile-first notes and task app built with Expo and React Native for iOS and Android.

## Get started

Use Node.js 22.13 or newer (or 24.3 or newer); Expo SDK 58 does not support Node 23.

```sh
npm install
npx expo start
```

Scan the QR code with Expo Go, or press `a` / `i` to open an Android emulator / iOS Simulator. Building for iOS requires macOS with Xcode; Android builds require Android Studio or EAS Build.

## What’s inside

- Create, edit, search, and locally save notes and tasks.
- Add photos from the device photo library, editable tables, and graph blocks to notes.
- Schedule local task deadline reminders on Android and iOS. The app requests notification permission when a reminder is created.
- A responsive, native interface with a light, minimal visual style.

Data is stored on the device with AsyncStorage. There is no account, cloud sync, or web notification support in this version.
