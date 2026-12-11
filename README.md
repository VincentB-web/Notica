# Notica

A quiet, mobile-first notes and task app built with Expo and React Native for iOS and Android.

## Get started

Use Node.js 22.13 or newer (or 24.3 or newer); Expo SDK 58 does not support Node 23.

```sh
npm install
npx expo start
```

Scan the QR code with Expo Go, or press `a` / `i` to open an Android emulator / iOS Simulator. Building for iOS requires macOS with Xcode; Android builds require Android Studio or EAS Build.

## Accounts and Google sign-in

Authentication uses Supabase. Copy `.env.example` to `.env` and replace the placeholders with your Supabase project URL and publishable key:

```powershell
Copy-Item .env.example .env
```

In the Supabase dashboard, enable email authentication and Google under **Authentication → Sign In / Providers**. For Google, add an OAuth client ID and secret in Supabase, configure the Supabase callback URL in Google Cloud, and allow `notica://auth/callback` in the Supabase URL configuration.

After configuring Supabase, restart Expo. Email/password account creation and login are available from the profile icon. Google OAuth and email confirmation redirects need a development build with the `notica` URL scheme; Expo Go does not support testing custom OAuth redirects. Rebuild the native app after adding the scheme.

## What’s inside

- Create, edit, search, and locally save notes and tasks.
- Add photos from the device photo library, editable tables, and graph blocks to notes.
- Schedule local task deadline reminders on Android and iOS. The app requests notification permission when a reminder is created.
- A responsive, native interface with a light, minimal visual style.

Notes and tasks are stored on the device with AsyncStorage. Authentication provides a Notica account and sign-in, but note sync between devices is not implemented. Web notification support is not included.
