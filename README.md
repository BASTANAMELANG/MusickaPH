# MusickaPH

A dark OLED music streaming and library app built with **Vite + React** for web/PWA and **Capacitor** for Android.

## Features

- **Streaming & Offline Library** — Full-length audio playback with multi-provider resolution (`/api/resolve-stream`), queue management, Local Music offline caching, equalizer, and optional Supabase cloud sync.
- **Synchronized Lyrics** — LRC/timestamped lyrics parsing with active-line highlighting, smooth auto-scroll, manual scroll pause/resume, timing offset nudge, and plain-lyrics fallback.
- **Android Native Experience** — Edge-to-edge display with safe-area insets, Android back button and swipe-back gesture support, background audio playback, and media notification / lockscreen controls (`play`, `pause`, `next`, `prev`, `seek`).
- **In-App Update Checker** — Native Capacitor builds check `https://musicka-ph.vercel.app/version.json` on launch (comparing `versionCode`) and prompt users with release notes and a direct APK download button.
- **Dedicated `/download` Page** — Platform-aware landing page (Android, iOS, Desktop) featuring release notes, Android APK sideload guide, PWA install prompt, and copyable release/SHA-256 links.

## Local Development

```powershell
# Install dependencies
npm install

# Run dev server
npm run dev

# Type-check and run resolver tests
npm run lint
npm run test:resolver

# Production web build (also used by Vercel)
npm run build
```

## Android Build (Capacitor)

```powershell
# 1. Build web bundle and sync into Android
npm run build
npx cap sync android

# 2. Build debug APK
cd android
.\gradlew.bat assembleDebug
cd ..

# 3. Copy/rename output APK
Copy-Item "android\app\build\outputs\apk\debug\app-debug.apk" "android\app\build\outputs\apk\debug\MusickaPH-v1.1.0.apk" -Force
```

To release a new Android version, bump `versionCode` and `versionName` in `android/app/build.gradle`, upload the APK to GitHub Releases, update `public/version.json`, and redeploy Vercel.
