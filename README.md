# FLOSS Radio

FLOSS Radio is a radio player for discovering and listening to local broadcast stations and internet radio. The repository contains three app builds: the Windows desktop app (version 2, in `desktop/`), the original Python desktop app, and an Android app.

Enter a US ZIP code to find nearby licensed AM, FM, low-power FM, and translator stations alongside internet streams. Explore streams worldwide by station, genre, country, or popularity, then listen in the built-in player.

## Features

### Discover

- Find US broadcast stations and internet streams by ZIP code and radius, including a nationwide search.
- Browse stations on a map and filter by broadcast band or stream.
- Explore internet radio worldwide by name, genre, country, and ranking.

### Listen and organize

- Play stations in the app, save favorites, and revisit recent listening.
- Record streams, set a sleep timer or wake-up alarm, and export station or history lists as CSV.
- On Windows, play your local music library. The original Python app also has the optional YouTube → MP3 downloader, which version 2 does not include.

### Song Radar (desktop version 2)

Pick the song and let the radio find it. The Radar tab shows what about 2,000 stations are playing right now.

- **Search** for an artist or song to see every station on the radar playing it, on a list and on the map. Click a song to tune in. The app first asks the station whether the song is still on, and tries the others if it has ended.
- **Browse** the songs on the most stations, the ones that just started, or the nearest.
- **Tell me when it's on** watches for an artist or song. You get a message and a flashing taskbar button, at most one a minute, or turn on **Tune in for me** to switch to it automatically. Watching works while the app is open, including in the tray.
- **Keep it going** hops to another station playing a match when your song ends. Recording pauses the hopping.

What to expect:

- Not every station takes part. In random samples, roughly 55 to 70% announced a song; the rest send nothing, a slogan or a show name, or use a stream type (HLS) the radar can't read.
- You usually join a song partway through. Times left are shown only for stations that publish them.
- The radar uses data while its tab is open, while alerts are on, or while following: about 20 KB per check as the app counts it. A station with a song on is checked every 2½ minutes, or every 5 in the background (every 30 seconds for songs at the top of the page), so 2,000 stations can use several hundred MB an hour. It stops when none of those are in use. Untick **Alerts** to stop background checks.

### New in desktop version 2

- A working FM/AM dial for your area: drag the needle, click a station, or seek with the arrow keys.
- Most licensed FM stations near a city are playable. Streams are matched by call sign and frequency, and stations missing from the lists are checked directly.
- Stations play as the needle passes them. Scan, scroll, type a frequency, or step through stations that share one.
- Streams start in about a second, reconnect when they drop, and fall back to a station's other streams.
- Search by ZIP code or by city and state, on a real map that works offline.
- Presets on keys 1 to 8, light and dark modes, four radio colours, and an adjustable display size.
- A Christmas theme with a string of lights on the dial, one bulb per station. The tree button in the header turns it on and off from December 1 to January 6; Settings has it all year. Its Christmas tab gathers Christmas stations by mood, including the FM stations playing Christmas music now, nearest first.
- A blocky 3D village lives above the player in the Christmas theme, and its people run their own lives.
  - Each villager has a name, a family, a home, a character, needs, moods, friendships and memories. They choose what to do from what the village offers: skate, sing, get cocoa, keep a stall, build a snowman (or knock one down), throw snowballs, play tag, give presents, help someone who fell, or go home to rest.
  - They talk and pass on news, so what one person does changes what others think of them. Friendships and a few memories are kept between runs.
  - Click someone to meet them and see what they are doing and why. They dance to the beat of the radio and look towards the mouse.
  - A steam train and Santa's sleigh pass by now and then, and the clock towers show the real time. Settings can hide the village or hold it still (it starts still if animations are off in Windows, with a button to wake it), and it hides itself in very short windows.
- Keeps working when the FCC service is down, using saved or bundled station data (Settings shows its date).

Keyboard: Space plays or stops, ← and → seek, 1 to 8 play presets, M mutes, / or Ctrl+F filters.

### Make a theme

Themes live in `desktop/src/themes`. Add a plain colour theme to `everyday.ts`, or make a folder with an `index.ts` that exports a `Theme`; the app finds it by itself. `theme.ts` describes everything a theme can set: colours, bulb colours, a speaker picture, scenery, and a season with its own header button and tab of stations. `christmas` is a full example. Its village is drawn with WebGL: `voxel.ts` draws boxes, `people.ts` makes the bodies, `town.ts` the buildings and `plan.ts` the layout. `brain.ts` holds the villagers' minds and needs no window, so it can be simulated on its own; `life.ts` turns what they do and feel into how they move.

## Install and run

### Windows desktop app (version 2)

Needs [Node.js](https://nodejs.org) 22 or newer, [Rust](https://rustup.rs) with the Visual Studio C++ build tools, and the WebView2 runtime that Windows 11 includes.

```bat
cd desktop
npm install
npm run exe
```

This creates `desktop\src-tauri\target\release\floss-radio.exe`, a single file you can copy anywhere. Use `npm start` for a development build, `npm test` for the tests, `npm run check` for type checks, and `npm run installer` for a setup program.

On first run, version 2 copies your location, favorites, history and alarm from the Python app and leaves its settings unchanged.

### Original Python desktop app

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

- **Windows desktop, version 2:** Rust and Tauri 2 for the window, station data and audio; Svelte 5 and TypeScript for the interface. The window loads its interface from a server on `127.0.0.1` behind a random address. That server also relays each stream, which is how song titles, recording and the spectrum work from one connection.
- **Song Radar:** `radar.rs` picks stations from your presets, your area and the popular ones in each directory. It opens a stream just long enough to read the title sent with the audio (ICY metadata), then hangs up. Triton Digital stations are asked through Triton's now-playing service first, which also gives start times and lengths. It makes at most 24 background checks at once and 6 per streaming service. `radar.svelte.ts` groups the songs and handles search, alerts and following. Searches and watched artists stay on your computer.
- **Original Windows desktop:** Python, PySide6, NumPy, and yt-dlp; launched from `floss_radio.py`.
- **Android:** Kotlin, Jetpack Compose, AndroidX Media3, and OkHttp; application ID `com.flossradio`.
- **Station data:** US broadcast station records from the FCC; internet streams from Radio Browser. Version 2 also uses iHeart's public station directory (unofficial, so it could change) and the call-sign addresses of the Triton Digital and AmperWave networks. ZIP coordinates use Zippopotam.us with OpenStreetMap Nominatim as a fallback.
- **Local data:** Station data caches are refreshed after 24 hours. Android saves preferences, favorites, and history in app storage; both Windows apps use `%APPDATA%\FLOSS Radio` (`state.json` for version 2, `config.json` for the Python app) and share the station caches there.
- **Android build:** Gradle wrapper, Java 17 compatibility, minimum Android API 24, compile/target API 35.
- **Repository layout:** Android source is in `android/`; version 2 of the Windows app is in `desktop/`; the original Windows app is `floss_radio.py` and `radio_core.py`; the optional audio downloader is in `ytmp3/`.

## License

FLOSS Radio is free software under the [GNU General Public License v3.0](LICENSE). Station data and third-party libraries keep their own terms.
