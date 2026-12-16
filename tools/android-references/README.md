# Android references for phase E (decision D-08)

`RenderReferencesTest.kt` draws Android MotionTV's own TV composables, from FluxTV at `69d97c83`,
on the JVM with Robolectric's native graphics: 960 × 540 dp at xhdpi, so 1920 × 1080 px at 2 px per
dp, as the Play AVD would draw them, in the `play` build (MotionTV). The Live TV overlays are drawn
by themselves; Settings and the quick setup are the app's own `AdminScreen` and `WelcomeScreen`
with a real `AppViewModel`, the journeys' settings and channels given as the state, and each page
reached with the remote's keys (▼, ▶, OK, Back, digits) sent to the activity. The channels, programmes and states are the Tizen journeys'
(`dev/journeys.js`), so each picture has a Tizen capture to compare with
([doc 04 §4.1](../../docs/parity/04-JOURNEYS-AND-VALIDATION.md#phase-e-measured-against-android)).

It replaces the AVD capture that D-08 planned: the build machine has no KVM, so no Android
emulator. What it draws is the composables' own drawing (layout, text, colours, focus); what it
does not have is the device around them: the system bars (the TV app has none), the video plane,
and the TV's own fonts, which Robolectric replaces by Roboto 2.138 (Android 12 and later TVs have
Roboto 3; the Tizen package bundles 3.015). A capture on an Android TV can confirm it later.

## Make them again

FluxTV is never modified: work in a scratch clone and throw it away.

1. Clone FluxTV and check out `69d97c83`.
2. Copy `RenderReferencesTest.kt` to `app/src/test/java/com/fluxtv/app/render/`.
3. Add the lines of `build.gradle.kts.snippet` to `app/build.gradle.kts`.
4. With the Android SDK (platform 35) installed:

   ```bash
   RENDER_OUT=/path/to/android-refs ./gradlew :app:testPlayUnitTest --tests 'com.fluxtv.app.render.RenderReferencesTest'
   ```

   Each test writes `android-<R>-<screen>.png` and `.json` (every text on screen and its box).

5. Capture the Tizen screens with their text boxes:

   ```bash
   npm run build && PARITY_DUMP=1 node dev/journeys.js /path/to/tizen-captures
   ```

6. Measure a pair: ink position, height, width and colour of each text, Android against Tizen,
   `!` past the tolerance (4 px):

   ```bash
   python3 tools/parity-measure.py /path/to/android-refs/android-R19-list-programmes.png /path/to/tizen-captures/tizen-D01-list-programmes.png
   ```

## Settings the pictures need

- `application = android.app.Application::class`: FluxTV's own application starts WorkManager,
  which a unit test has not set up. Preferences asks the application for its Shizuku helper
  (never running in the play build): the render gives that screen an application holding only a
  helper that does nothing.
- Out of touch mode and in keyboard input mode before the screen is composed: a TV is worked by
  keys, Compose's clickables take the focus only then, and each page asks for its first focus as
  it opens.
- Every frame settled before the next (the clock is advanced 50 ms at a time), so that a key's
  change is drawn.
- "Display over other apps" granted, as on a TV where Start with the TV works (else Preferences
  shows "Needs one more permission").
- The clock in GMT+1, as the journeys' mock TV, so that times are as wide on both.
- A white picture behind the overlays, as the journeys' (their mock video draws none); black
  behind Settings and the quick setup, as FluxApp draws.
