# MusickaPH Architecture & Release Rules

## Protected Components (Do Not Regress)

1. **Android Audio Focus Fix (`MediaPlaybackService.java`)**
   - `MediaPlaybackService` must **not** call `AudioManager.requestAudioFocus()` or `abandonAudioFocus()`.
   - The Android WebView `HTMLAudioElement` owns audio focus. Competing focus requests cause `AUDIOFOCUS_LOSS` and immediately pause playback.
   - `MediaPlaybackService` only handles `MediaSession` controls, `Notification.MediaStyle`, `PARTIAL_WAKE_LOCK`, and the `LruCache<String, Bitmap>` cover art cache.

2. **Beta Invite Gate (`/api/verify-invite` & `InviteGateModal.tsx`)**
   - Valid invite codes are read strictly from `process.env.INVITE_CODES` (comma-separated, trimmed, **case-sensitive**).
   - No hardcoded or fallback invite codes are allowed in client or server code.
   - Usage limit is controlled by `process.env.INVITE_MAX_USES` (default `150`), using atomic `INCR` / rollback `DECR` when Upstash/Vercel KV is configured.

3. **Force-Update Modal (`UpdateModal.tsx` & `public/version.json`)**
   - Required updates (`forceUpdate: true` / `mandatory: true` / `current.versionCode < minVersionCode`) must remain non-dismissible: no "Later" button, no backdrop close, no Escape close, and Android back button blocked.
   - Users must only see the primary **Update Now** action pointing to `apkUrl`.

## Release Pipeline

1. Bump version atomically across `public/version.json` and `android/app/build.gradle`:
   ```powershell
   node scripts/bump-version.mjs 1.2.2 5
   ```
2. Build web bundle, sync Capacitor, and build the Android APK:
   ```powershell
   npm run build
   npx cap sync android
   cd android
   .\gradlew.bat assembleDebug
   cd ..
   Copy-Item "android\app\build\outputs\apk\debug\app-debug.apk" "android\app\build\outputs\apk\debug\MusickaPH-v1.2.2.apk" -Force
   ```
   > Note: Do not add `applicationVariants.all` to `android/app/build.gradle` (unsupported on AGP / Gradle 10).
3. Upload `MusickaPH-vX.Y.Z.apk` to the matching GitHub Release tag (`vX.Y.Z`).
4. Commit and push to `origin/main` so Vercel serves the updated `version.json`.
