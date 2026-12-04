# FLOSS Radio

FLOSS Radio is a radio player for discovering and listening to local broadcast stations and internet radio. The repository contains two app builds: a Windows desktop app and an Android app.

Enter a US ZIP code to find nearby licensed AM, FM, low-power FM, and translator stations alongside internet streams. Explore streams worldwide by station, genre, country, or popularity, then listen in the built-in player.

## Features

### Discover

- Find US broadcast stations and internet streams by ZIP code and radius, including a nationwide search.
- Browse stations on a map and filter by broadcast band or stream.
- Explore internet radio worldwide by name, genre, country, and ranking.

### Listen and organize

- Play stations in the app, save favorites, and revisit recent listening.
- Record streams, set a sleep timer or wake-up alarm, and export station or history lists as CSV.
- On Windows, manage a local music library and use the optional YouTube → MP3 downloader.

## Install and run

### Windows desktop app

1. Install Python 3.10 or newer and ensure `python` and `pip` are on your PATH.
2. From the project folder, run:

   ```bat
   launch.bat
   ```

   The launcher installs the Python dependencies from `requirements.txt` when they are missing, then starts the app.

3. Enter a five-digit US ZIP code, choose a search radius, and select **Search**. Double-click a station to play it.

To build a standalone Windows executable, run `build.bat`. It creates `application\FLOSS Radio.exe`; PyInstaller is installed by the script if needed. The optional YouTube audio feature requires FFmpeg on PATH for audio conversion.

### Android app

1. Open the `android` folder in Android Studio with Android SDK Platform 35 installed, or install a Java 17 JDK and Android SDK command-line/build tools.
2. Build a debug APK from the project root:

   ```bat
   cd android
   .\gradlew.bat assembleDebug
   ```

3. Find the APK at `android\app\build\outputs\apk\debug\app-debug.apk`, then install it on an Android 7.0 (API 24) or newer device.

The app needs internet access to look up stations and play streams. Android may ask for notification permission so playback can continue with media controls in the notification shade.

## Technical notes

- **Windows desktop:** Python, PySide6, NumPy, and yt-dlp; launched from `floss_radio.py`.
- **Android:** Kotlin, Jetpack Compose, AndroidX Media3, and OkHttp; application ID `com.flossradio`.
- **Station data:** US broadcast station records from the FCC; internet streams from Radio Browser. ZIP coordinates use Zippopotam.us with OpenStreetMap Nominatim as a fallback.
- **Local data:** Station data caches are refreshed after 24 hours. Android saves preferences, favorites, and history in app storage; Windows stores its configuration and caches under `%APPDATA%\FLOSS Radio`.
- **Android build:** Gradle wrapper, Java 17 compatibility, minimum Android API 24, compile/target API 35.
- **Repository layout:** Android source is in `android/`; the Windows app and shared radio lookup code are `floss_radio.py` and `radio_core.py`; the optional audio downloader is in `ytmp3/`.

