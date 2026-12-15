# 1. Android MotionTV: UX reference specification (TV layout)

This document is the behaviour contract the Tizen app must reproduce. It was written by reading the
Android source, not from memory or from screenshots. Where it says something that the source does
not, that is a defect in this document: the source wins.

| | |
|---|---|
| Android repository | `oaatiq/FluxTV`, commit `69d97c83` (2026-12-14, "Merge main: Android 11 network guards, large lists and caches, film end"). Read only; nothing in it was changed. |
| Build that is MotionTV | the `play` build type: application id `io.github.oaatiq.motiontv`, `APP_NAME` "MotionTV" |
| Layout described | the TV layout (`DeviceKind`: no touchscreen), as on Android TV / Google TV. The phone and tablet layout (`TouchEasyModeScreen.kt`, mini player, picture-in-picture) is out of scope. |
| Source paths | relative to `app/src/main/java/com/fluxtv/app/` unless they start with `play/` |
| Tizen baseline compared | `MotionTV-TizenOS` commit `1a10f53` |

## 1.0 Conventions

- **Units.** Android TV lays out a 1920 × 1080 screen as 960 × 540 dp (density 320, as the Play
  screenshots' emulator: `play/README.md`). So 1 dp = 2 px of a 1920 × 1080 Tizen page, and 1 sp =
  2 px × the text scale. Every size below is given in dp/sp as the source has it, with the 1920 px
  value in brackets. The bracket is a *starting point for measurement*, not a target: the spec
  forbids blind dp → px translation (§4.1), and fonts differ (see LIM-04).
- **Text scale.** `ScaledText` multiplies every sp in Easy Mode by Preferences › Text size on TV
  (100 / 125 / 150 %). Settings and the quick setup keep their own sizes.
- **Overscan.** Every TV screen keeps content inside 48 dp horizontally and 27 dp vertically
  [96 px / 54 px] (`ui/components/Components.kt`, `overscan`).
- **Focus look (TV).** A focused control is filled with the accent `#2EC4F3` and outlined 3 dp
  [6 px] white; text on it is `#00131C`. A selected-but-unfocused category or the playing channel
  has `#1E2A3A`. There is no focus animation and no scroll animation (`InstantScroll`).
- **Taps and holds.** OK is decided on release: held ≥ the hold time it is the hold action,
  otherwise the tap action (`ui/components/OkPress.kt`, `RemoteOk`). Nothing happens on key-down.
- **Arrow repeats** are dropped until a frame has been drawn (`ui/components/HeldArrowGate.kt`), so a
  held arrow never runs ahead of the screen.

### 1.0.1 MotionTV build flags that change the TV UX (`app/build.gradle.kts`, `play` build type)

| Flag | MotionTV | Effect on TV |
|---|---|---|
| `QUICK_SETUP` | true | first launch with no playlist and no PIN opens the Welcome quick setup |
| `START_STEPS` | true | quick setup shows "Step N of 3" |
| `CHOSEN_START_CHANNEL` | true | Preferences › When MotionTV opens (Opens on) exists |
| `CLOSE_SETTINGS_ON_STANDBY` | true | TV standby closes Settings / quick setup if channels exist |
| `LEFT_TO_LAST_CHANNEL` | false | ◀ on the picture shows the banner only (it does not go to the previous channel) |
| `NAMED_CHANNEL_BUTTONS` | true | channel buttons carry names (touch layout; no TV effect found) |
| `PICTURE_TIMING` | true | start timing recorded for Diagnostics |
| `FRAME_RATE_MATCHING_DEFAULT` | false | Match refresh rate is off by default |
| `SELF_UPDATE` | false | Updates says "Google Play" |
| `SAMPLE_PLAYLIST_URL` / `_NAME` | `play/demo-playlist.m3u` / "MotionTV demo" | "No provider yet" and "Use sample test playlist" add it |
| `PICTURE_IN_PICTURE`, `MINI_PLAYER`, `LARGE_TOUCH_CONTROLS` | true | touch layout only (`PictureInPicture.create` returns null on a TV) |
| `WAKE_SERVICE`, `SHIZUKU` | false | no TV wake service |

## 1.1 Screen hierarchy

`ui/FluxApp.kt` routes on `AppMode` (`ui/AppViewModel.kt`). There is one activity; every "screen"
below is a mode or an overlay of it.

```
MotionTV (MainActivity, single activity)
├── STARTING ............ StartingScreen                         (ui/startup/StartingScreen.kt)
├── WELCOME ............. WelcomeScreen: quick setup             (ui/welcome/WelcomeScreen.kt)
│   ├── START   phone QR + "Use the remote instead"
│   ├── CHOOSE  "What did your provider send you?"  login | link | no provider yet
│   ├── SIGN_IN server, user name, password  → Loading → All set | Not added
│   └── LINK    playlist link                → Loading → All set | Not added
├── EASY ................ EasyModeScreen: Live TV                (ui/easymode/EasyModeScreen.kt)
│   ├── picture (overlay NONE): banner, clock card, notices, reconnecting screen,
│   │                           hold-for-Settings ring, transient messages, no-channels hint
│   ├── CHANNEL_LIST  ChannelListOverlay                         (ui/easymode/ChannelListOverlay.kt)
│   │   ├── rail: Settings · Playlists (viewer switching) · Movies · Series (Xtream)
│   │   ├── search field "Find a channel"                         (ui/easymode/ChannelSearch.kt)
│   │   ├── categories: Favorites · All channels · groups
│   │   ├── channels
│   │   └── More panel (replaces rail + categories)               (ui/easymode/ChannelMore.kt, MoreGuide.kt)
│   ├── NUMBER_ENTRY  NumberEntryOverlay                          (ui/easymode/Overlays.kt)
│   └── PLAYLISTS     PlaylistChooser                             (ui/easymode/PlaylistChooser.kt)
├── ADMIN ............... AdminScreen: Settings                   (ui/admin/AdminScreen.kt)
│   ├── PIN gate (when a Settings PIN is set)
│   ├── MENU  "MotionTV Settings": Playlists · Channels & favorites · Preferences ·
│   │         Diagnostics · Updates | Back to TV · Exit MotionTV
│   ├── PLAYLISTS → PLAYLIST (one saved playlist) · ADD_BY_PHONE · ADD_BY_TYPING · SIGN_IN
│   ├── CHANNELS  (Channels & favorites)
│   ├── PREFERENCES → START_CHANNEL
│   ├── DIAGNOSTICS
│   └── UPDATES
└── LIBRARY ............. Movies / Series (Xtream VOD)           (out of the spec's scope, see LIM-11)
```

## 1.2 Global remote-control rules (`MainActivity.kt`, `handleRemoteKey`)

Only while `mode == EASY` does `MainActivity.dispatchKeyEvent` handle keys itself; in STARTING,
WELCOME, ADMIN and LIBRARY, Compose focus navigation and `BackHandler`s do.

| Key | Picture (overlay NONE) | Channel list | Number entry | Playlists chooser |
|---|---|---|---|---|
| Volume ±, Mute, Home | never intercepted (system) | same | same | same |
| CH+ / Media next | zap up (see §1.7) | zap up; the list closes (`step` sets overlay NONE) | zap up, entry closes | zap up, chooser closes |
| CH− / Media previous | zap down | zap down; list closes | zap down | zap down |
| Last channel (PRE-CH) | previous channel, or the banner when there is none | same | same | same |
| 0–9 | number entry (unless a text field has focus) | number entry, unless the search field has focus | next digit | number entry |
| ▲ / ▼ | zap (same pacing as CH±) | move focus (Compose), never tunes | Compose (nothing) | move focus |
| ◀ | show the banner (MotionTV: `LEFT_TO_LAST_CHANNEL` false) | pane-left (§1.5.4) | Compose | Compose |
| ▶ | show / hide the banner | pane-right / open More (§1.5.4) | Compose | Compose |
| OK tap | see §1.4.5 | watch focused channel / open category / open rail item | confirm number | watch playlist |
| OK hold ≥ 2 s | open Settings (ring from 400 ms) | on a channel: toggle favorite (system long-press time) | — | — |
| Info, Guide | show / hide the banner | nothing (taken; `toggleChannelInfo` returns unless the overlay is NONE) | nothing | nothing |
| Menu, Settings, TV contents menu | open Settings | open Settings | open Settings | open Settings |
| Back | open the channel list (nothing with no channels) | More open: close More · search text: clear it · else **leave MotionTV** | close | close |

While "Updating…" is on screen every key but volume is swallowed (`updatingOnScreen`; never true in
MotionTV, which has no self-update).

## 1.3 Starting screen (`ui/startup/StartingScreen.kt`, `AppViewModel.start`)

| | |
|---|---|
| A Entry | every cold start, before settings and the cached lineup are read |
| B Focus | none |
| C Components | "MotionTV" 56 sp accent bold [112 px]; status message 24 sp [48 px], pulsing alpha 0.4–1 over 900 ms; load progress 18 sp muted [36 px]; "no network" badge |
| D Layout | black background, centred column |
| E Remote | keys ignored (mode STARTING; Compose has nothing to focus) |
| F Transitions | no playlist → WELCOME if `welcomeFits` (QUICK_SETUP, no playlists, no PIN), else ADMIN (Playlists). Playlist with a cached lineup → EASY on the start channel at once, refresh in background. Playlist, no cache → "Preparing television…", waits up to 20 s (`FIRST_LOAD_WAIT_MS`) then EASY with the loading hint; an empty result goes on retrying (15 s doubling to 15 min, and when the network returns). |
| G Back | system default (leaves) — not reachable in practice |
| H Restoration | start channel: Preferences › Opens on (chosen channel) when set, else the playlist's last channel, else the first of the lineup (`ui/StartChannel.kt`) |
| I Loading | the pulsing message and progress line |
| J Error | corrupt settings file → empty settings → Settings opens |
| K Persistent | reads `flux_settings` DataStore, `PlaylistCache`, guide cache |

## 1.4 Live TV: the picture (`ui/easymode/EasyModeScreen.kt`, `Overlays.kt`, `StreamNotices.kt`, `Reconnecting.kt`)

| | |
|---|---|
| A Entry | from STARTING; from Settings (`exitAdmin` → `startWatching`, retunes); from quick setup (All set, auto-start after 5 s or "Watch live TV now"); returning to the app (`onOpenedAgain` retunes) |
| B Focus | no visible focus; keys go to the central handler |
| C Components | full-screen picture; channel banner; clock card with the banner; connection notice top-right; stream notice in the middle (dots after 1.5 s, retry icon + words, picture problems, Paused); reconnecting screen when recovery is exhausted; number entry; hold-for-Settings ring; transient message; no-channels hint |
| H Restoration | last channel saved 3 s after a tune (`saveLastChannel`); retune on return from the background |
| K Persistent | `lastChannelStableId` per playlist |

### 1.4.1 Channel banner (`ChannelInfoBanner`)

- Shown for 4.5 s after a tune (`BANNER_MS`), 7 s when there is guide data; by ◀, ▶ (toggle),
  Info/Guide (toggle), and by OK on the channel already playing in the list. Hidden while the
  reconnecting screen is up.
- Bottom-start inside the overscan; scrim `0xCC0A0F18`, radius 16 dp, padding 28 × 20 dp
  [56 × 40 px]; width follows the content (it is not full-width).
- Number 32 sp accent bold [64 px]; logo 64 dp [128 px] when the channel has one; name 34 sp bold,
  line height 40 sp, up to 2 lines [68 / 80 px], with a 20 sp badge (HD/FHD/4K tag) when the name had
  one; category 22 sp muted [44 px].
- With guide data: "Now" / "Next" labels (22 sp, 72 dp wide × scale), title 24 sp, time 22 sp
  muted ("7:00 PM – 8:00 PM" / "at 8:00 PM"), a 4 dp progress bar under Now. Times follow the TV's
  12/24-hour setting.
- A held fast zap shows a brief banner without the guide lines.
- Clock card top-right with the banner: time 60 sp bold [120 px], date 22 sp muted "EEEE, d MMMM"
  form ("Friday, November 27"), scrim radius 16 dp, padding 28 × 14 dp.
- Reference captures: `play/graphics/tv-1-watching.jpg` (no guide), `play/trailer/signin-result.png`
  (with guide and logo).

### 1.4.2 Number entry (`AppViewModel.onDigit`, `NumberEntryOverlay`)

- Up to 4 digits; auto-confirm 2.5 s after the last digit; OK confirms at once.
- Centre card 360–640 dp wide, radius 20, `0xDD0A0F18`, padding 48 × 36 dp: "Channel" 22 sp muted;
  digits 72 sp accent bold (or "_"); the matching channel's logo 52 dp + name 30 sp bold, or
  "No channel N" 26 sp; "OK to watch" (transparent when nothing matches).
- Confirm: the channel with that number in the lineup, else any; else the transient
  "No channel N" for 2.5 s.

### 1.4.3 Hold OK for Settings (`HoldForSettingsHint`)

From 400 ms of holding OK on the picture: a ring 104 dp, stroke 8 dp, gear 48 dp, filling to 2 s;
"Keep holding OK for Settings", then "Let go of OK to open Settings" (26 sp). Released after 2 s:
Settings (PIN gate first if a PIN is set). Released before: the tap action.

### 1.4.4 Stream notices and recovery

- Dots alone only after 1.5 s of starting or stalling (`BUSY_GRACE_MS`): zapping stays clean.
- Connection notice top-right while it lasts: "No network connection", "Slow connection",
  "MotionTV found no sound track", "Sound format not supported".
- Recovery exhausted → reconnecting screen (`Reconnecting.kt`): backdrop `0xF00A0F18`, logo up to
  280 × 140 dp, number 34 sp accent, name; while healing "Reconnecting…" 28 sp with dots; else a
  72 dp problem icon and title, and actions: a channel that is not on (`NotOnWayOut.kt`) offers
  "OK  Watch N · name" (another version of it) or "OK  Back to N · name" (the previous channel) or
  "OK  Try again", plus "▲ ▼  Change channel"; others show "▲ ▼  Change channel".

### 1.4.5 OK on the picture (release)

In order: held ≥ 2 s → Settings · reconnecting screen up → the way out channel, else retry ·
paused by the system → resume · no channels → Settings · otherwise → open the channel list.

### 1.4.6 No channels hint (`NoChannelsHint`)

| State | Title (34 sp bold) | Line (22 sp muted) |
|---|---|---|
| loading | "Loading channels…" with progress | "The first time can take a few minutes. TV starts on its own when they arrive." |
| failed | "Can't load the channels" | "MotionTV keeps trying, and TV starts on its own when they arrive.\nIf this lasts, check the internet connection and the playlist in Settings." |
| empty | "No channels yet" | "Open Settings to add your playlist." |

Each with the "Open Settings" pill (accent, 3 dp white border, gear 26 dp, 22 sp SemiBold, radius
12 dp, padding 28 × 16 dp). The pill is not focusable: OK reaches Settings through the central
handler. Back does nothing here (the list cannot open).

## 1.5 Live TV: the channel list (`ui/easymode/ChannelListOverlay.kt`)

Reference capture: `play/graphics/tv-3-channels.jpg` (an older build: its panel is 774 dp wide,
the source's 844 dp; see the screenshot report).

### 1.5.1 A–K

| | |
|---|---|
| A Entry | OK tap on the picture; Back on the picture; only when there are channels |
| B Focus | pane CHANNELS, on the playing channel in the category it opens on, else the first. Opens on (`browseStartKey`): Favorites when "Show only favorite channels" is on and there are favorites; else the playing channel's group; else All channels. |
| C Components | panel; header; rail; search field; categories; divider; channels; More panel; hint strip |
| D Layout | §1.5.2 |
| E Remote | §1.5.4 |
| F Transitions | OK on a channel → tune it, list closes, banner. OK on the channel already playing (and playing) → list closes, banner, no retune. Rail Settings → ADMIN. Rail Playlists → PLAYLISTS chooser. CH± → zap and close. Menu → Settings. |
| G Back | More open → close More; search has text → clear it; otherwise leave MotionTV at once, with no question (`onExit`) |
| H Restoration | coming back to CHANNELS keeps the last focused channel of that list (`ListPlace`), else the playing one, else the first; coming back to CATEGORIES focuses the shown category and scrolls to it; the search field keeps its text while the list is open |
| I Loading | the list is never shown without channels |
| J Error | empty category texts: "No favorite channels yet." · "Looking for “q”…" · "No channel matches “q”." · "No channels." |
| K Persistent | favorites (per playlist), "Show only favorite channels" |

### 1.5.2 Layout (text scale 1.0)

| Part | Source | Value dp/sp [px at 1920] |
|---|---|---|
| Panel | `panelWidth = 750 + 320·(scale−1) + rail + 14` | 844 dp [1688 px] full height, from the left edge; background `0xF2080C14`; the picture stays visible at the right |
| Inner padding | overscan | 48 × 27 dp [96 × 54 px] |
| Header | `SectionTitle` | category name 30 sp bold [60 px] + `TagBadge`; "N channels" 20 sp muted [40 px]; clock 34 sp bold [68 px] at the right (TV 12/24 h); connection badge under the title; 16 dp below |
| Rail | `railWidth = 80·scale` | 80 dp [160 px] column, 14 dp gap; `RailButton` 50 dp [100 px] square, radius 12, icon 26 dp, label 16 sp under it (bold focused) |
| Categories | `categoryWidth = 250 + 120·(scale−1)` | 250 dp [500 px]; `CategoryRow` padding 14 × 12 dp, text 20 sp [40 px] (bold selected/focused), count 20 sp muted, radius 10; selected `#1E2A3A`, focused accent + 3 dp white |
| Divider | | 14 dp, 2 dp line `0x1AFFFFFF`, 14 dp |
| Channels | `weight(1f)` | the rest; `ChannelRow` (below) |
| Hint strip | | 1 dp divider `0x1AFFFFFF`, one line 20 sp muted [40 px] |

`ChannelRow` (`ui/components/Components.kt`): radius 10 dp; focused accent + 3 dp white border;
playing-not-focused `#1E2A3A`; "▶" (U+25B6 U+FE0E) 14 sp in a 16 dp × scale slot for the playing
channel; number 22 sp bold in 58 dp × scale; logo 44 dp with a 4 dp progress bar 5 dp below it;
name 22 sp (line height 27 sp) with badge 16 sp; ★ 22 sp `#FFC53D` (on-accent when focused) for a
favorite; with guide data and "What is on in the list" on: two lines — programme 18 sp muted (line
height 23 sp) and time left 18 sp — row min height ≈ 71 dp [≈ 142 px]; without: one line, 12 dp
vertical padding (≈ 50 dp [≈ 100 px], measured on `tv-3-channels.jpg`). Padding start 4 dp, end
16 dp. The focused row's text slides when it is cut (marquee). The focused row shows the "More"
chip (▶ + info icon 18 dp on `#00131C`, radius 14) when More can open. Channel numbers are the
channel's own numbers (tvg-chno, else kept across refreshes, else after the last), not positions.

Shown names: tidy capitals (Preferences), the shared start of a group's names trimmed
(`SharedStart.kt`), quality tags moved to a badge (`ShownNames.kt`).

### 1.5.3 Categories

Favorites (always first, with its count, even at 0), All channels, then the playlist's groups in
first-appearance order. A channel with no group is only in All channels. Focusing a category shows
its channels after 140 ms (`PREVIEW_DELAY_MS`); focus stays in the categories.

### 1.5.4 Keys in the list (`onPreviewKeyEvent`)

| Pane | ▲ ▼ | ◀ | ▶ | OK tap | OK hold | Back |
|---|---|---|---|---|---|---|
| CHANNELS | move, clamp at the ends, never tune | More open: close More (that press goes no further) · else → CATEGORIES | fresh press on a channel: open More | watch | toggle favorite: "“name” added to Favorites" / "“name” removed from Favorites"; removing from Favorites moves focus to the neighbour | §1.5.1 G |
| CATEGORIES | move; ▲ on the first → search field | → rail, only on a fresh press (a held ◀ stops at the categories) | open the focused category (CHANNELS) | open the category | — | leave |
| Search field | ▼ → categories | — | with text: → found channels | type (system keyboard) | — | clear text, else leave |
| Rail (SETTINGS) | move between rail buttons | — | → CATEGORIES | open (Settings / Playlists / Movies / Series) | — | leave |

Typing a letter or digit with a keyboard goes to the search field. Digits from the remote's number
keys are number entry, unless the search field has focus.

### 1.5.5 Hint strip texts (exact)

| Where | Text |
|---|---|
| CHANNELS, More open | `OK: watch  •  Hold OK: favorite  •  ▲ ▼: browse channels  •  ◀ / Back: close` |
| CHANNELS, search results | `OK: watch  •  Hold OK: favorite  •  ▶: more  •  ◀: search  •  Back: clear search` |
| CHANNELS | `OK: watch  •  Hold OK: favorite  •  ▶: more  •  ◀: categories  •  Back: exit` |
| search field, empty | `OK: type a name or number  •  ▼: categories  •  Back: exit` |
| search field, text | `▶: found channels  •  ▼: categories  •  Back: clear search` |
| CATEGORIES | `OK / ▶: open  •  ▲: find a channel  •  ◀: Settings  •  Back: exit` |
| rail, more than one button | `OK: open  •  ▲ ▼: move  •  ▶: categories  •  Back: exit` |
| rail, Settings only | `OK: open Settings  •  ▶: categories  •  Back: exit` |

(`play/graphics/tv-3-channels.jpg` shows an older hint without "▶: more".)

## 1.6 More panel (`ui/easymode/ChannelMore.kt`, `MoreGuide.kt`)

| | |
|---|---|
| A Entry | ▶ (fresh press) on a focused channel |
| B Focus | stays on the channel row; the panel takes no focus |
| C Components | number 26 sp accent bold; logo 64 dp; name 28 sp bold, line height 35 sp, 2 lines; "Now": red dot 12 dp, "Now" 18 sp accent bold, title 26 sp bold up to 3 lines (line height 31 sp), progress bar 10 dp (radius 5), start time · "N min left" bold · end time 18 sp; divider; "Next  time  title" 18 sp (2 lines); or a gap card; at the foot the 44 dp "OK" circle and "▶ Watch" 22 sp |
| D Layout | replaces rail + categories, same width (rail + gap + categories) |
| E Remote | ▲ ▼ move the channel focus and the panel follows the focused channel; OK watches; ◀ or Back closes |
| F Transitions | OK → tune (list closes) |
| G Back | closes More, focus stays on the channel |
| H Restoration | closed each time the list closes |
| I Loading | gap card "Loading programme information" / "You can watch TV while the guide loads." |
| J Error | gap cards: no guide set "Programme information unavailable" / "This playlist has no TV guide."; no match "… / No TV guide information is available for this channel."; could not load "… / The TV guide could not be loaded. MotionTV will try again automatically."; nothing now "… / No programme information is available for the current time." |
| K Persistent | none |

Rules: More describes the focused channel, never the playing one; opening, moving or closing it
never changes playback. Time left: "N min left", "H h left", "H h M min left", rounded up.

## 1.7 Zapping (`ui/ChannelSteps.kt`, `AppViewModel.step`)

- `stepFrom` wraps at the ends of the lineup (the favorites list when "only favorites" is on).
- A lone press tunes at once. Presses closer than 400 ms (`QUICK_STEP_MS`) make a run: each step
  shows its banner and only the last is tuned, after 700 ms of quiet (`HELD_STEP_WAIT_MS`).
- Held key (`HeldZapPace`): first repeat step after 2 s, faster after 4 s, fastest after 6 s, gaps
  500 / 200 / 100 ms; brief banner while held.
- `previousChannelId` is the channel before the last tune (PRE-CH / way out).

## 1.8 Quick setup (`ui/welcome/WelcomeScreen.kt`) — MotionTV first launch

Header on every page: MotionTV tile (30 dp) + "MotionTV" 24 sp; step dots and "Step N of 3" 16 sp.
Hint strip at the foot. References: `play/trailer/first-run.png`, `setup-step2.png`, `login.png`,
`login-filled.png`, `login-no-keyboard.png`.

| Page | Contents (exact words) | Initial focus | Back |
|---|---|---|---|
| START | "Welcome to MotionTV" · "Add your TV service with your phone. It takes about two minutes." · QR 230 dp · "No camera? Open host:port in the phone's browser, then type the code X." · steps "Scan the code with your phone's camera." / "Paste what your provider sent you, or type it." / "Press Send to TV. Your channels start here." · "Your phone must be on the same Wi-Fi as this TV · name, code X" · "Waiting for your phone…" · button "Use the remote instead"; ended/no-network states with "Show a new code" / "Try again" | "Use the remote instead" | leave MotionTV |
| CHOOSE | "What did your provider send you?" · "You will type it with the remote." · cards "A user name and password" (Brings live TV, films and series. · `server · user · pass`), "A link" (Brings live TV. · `http://…/list.m3u`), "No provider yet" (Free test channels, to see how MotionTV works.) · buttons "Use my phone instead", "More options in Settings" | the login card | → START |
| SIGN_IN | "Your provider's sign-in" · "The server address, user name and password your provider sent you." · Server address (placeholder `http://provider.example:8080`), User name, Password, "Show the password" · "Sign in" | first field; "Sign in" after a failure | → CHOOSE |
| LINK | "Your playlist link" · Playlist link (placeholder `http://provider.example/list.m3u`) · link-kind hint · "Add the link" | the field | → CHOOSE |
| Loading | "Loading your channels" · "A large TV service can take a minute or two. TV starts by itself when they are ready." | — | nothing |
| All set | check · "All set!" · "Your TV service is ready." · count tiles · auto-start countdown · "Watch live TV now" (Films / Series for a login) | "Watch live TV now"; moving off it stops the countdown | watch now |
| Failure | card "Not added" · "<message> Nothing was changed." | the form | as its page |

Hints: START `◀ ▶: move · OK: choose · Back: leave MotionTV`; others `Arrows: move · OK: choose ·
Back: go back`; loading `TV starts by itself once your channels have loaded`; added `OK or Back:
watch now`. The phone session runs during the whole quick setup, so a phone can still send while
the remote is used.

## 1.9 Settings (`ui/admin/AdminScreen.kt`, `TvSettingsLayout.kt`, `PlaylistsUi.kt`, `StartChannelUi.kt`)

Reference capture: `play/graphics/tv-2-settings.png`.

| | |
|---|---|
| A Entry | hold OK 2 s on the picture; Menu/Settings key; rail Settings; OK with no channels; "More options in Settings"; first launch when the quick setup does not fit |
| PIN gate | when a PIN is set: "Enter settings PIN", PIN field, "Incorrect PIN", Unlock / Cancel (Cancel → back to TV) |
| Opens on | Playlists when there are none, else the menu |
| B Focus | the first menu row; returning from a section focuses that section's row (`menuKey`) |
| Menu | "MotionTV Settings" + clock; rows (46 % width): Playlists (active name / "None yet"), Channels & favorites ("N ★"), Preferences, Diagnostics, Updates ("Google Play") · divider · Back to TV · Exit MotionTV. Row: icon 26 dp, title 21 sp SemiBold, value 17 sp, chevron, radius 12, padding 18 × 12 dp, focused accent + 3 dp white. Detail panel at the right describes the focused row; hint `OK or ▶ : open  •  Back: return to TV` |
| E Remote | ▲ ▼ move; OK or ▶ open; Back as G |
| G Back | MENU → TV (`exitAdmin`); PLAYLIST / ADD_BY_* / SIGN_IN → PLAYLISTS; START_CHANNEL → PREFERENCES (focus on Opens on); other sections → MENU. Breadcrumb "Settings  ›" / "Settings  ›  Playlists  ›" (17 sp accent); key hint "Back: Playlists" / "Back: Settings" |
| F Leaving | `exitAdmin`: quick setup again if it fits and there are no channels, else TV (retune) |
| Standby | TV standby closes Settings and the quick setup when the lineup is not empty (`CLOSE_SETTINGS_ON_STANDBY`) |

### 1.9.1 Playlists (`PlaylistsSection`)

- First run: "Welcome to MotionTV" · "Add the channels your provider gave you. TV starts playing as
  soon as they have loaded."; else "Playlists".
- "What did your provider give you?" three tiles (16 dp gap, radius 16, padding 18 × 16 dp, title
  22 sp bold, text 17 sp): "Use your phone" (EASIEST; "A link or a login: scan the code, then paste
  or type it on the phone"; focused first), "A link" (M3U; "Live TV · type it with the remote";
  `http://…/list.m3u`), "A login" (XTREAM; `server · user · pass`).
- Demo button on first run; add status card; "Saved playlists" rows (open, refresh, "Use this
  playlist"); "Let viewers switch playlists" when there are two or more.
- Add status (`setup/AddStatus.kt`): Checking (shown at once: "Checking the playlist…" / "Signing
  in…" with progress) → Added card ("Added “name”"; "Your channels are ready." / "In use: TV shows
  it when you leave Settings." / "Saved. It is not in use yet."; chips "N channels", Films, Series;
  "TV starts in N s" bar + "To stay in Settings, press Back."; button "Watch now" / "Watch TV" /
  "Use this playlist"; "Not now") · Already saved ("This playlist is saved already, as “name”.") ·
  Not added ("<message> Nothing was changed."). The first playlist is put in use and TV starts by
  itself after 5 s (`AUTO_START_MS`) unless focus leaves the watch button or Back is pressed.

### 1.9.2 Provider login, Xtream (`SignInSection`)

"Provider login" (XTREAM CODES): Server address, User name, Password, Name (optional); "Sign in and
add"; status "Signing in…". Form problems (`AppViewModel.signInFormProblem`): "Enter the server
address your provider gave you." · "That is not a server address. It looks like
provider.example:8080, sometimes with http:// in front." · "Enter the user name and password your
provider gave you." · "Check the server address, user name and password."

### 1.9.3 Type a playlist link, M3U (`AddByTypingSection`)

"Type a playlist link" (M3U): "Playlist address (M3U URL) or file path", Name, "Source is a local
file", "Check and add", "Use sample test playlist". Empty: "Enter the playlist link first."
Load problems (`describeProblem`): too large; "The link opened, but there are no channels in it.
Check that it is an M3U playlist link."; 401/403 "The provider refused the link. Check the user
name and password in it, and that the subscription is active."; 404/410; other HTTP "…(error N).
Try again later."; else "The TV could not open the link. Check that it is complete, and that the TV
is connected to the internet." Saved only once it loads. Default name: the host without "www."
(deduplicated "(2)"), else "My Playlist".

### 1.9.4 Phone setup (`setup/PhoneSetupServer.kt`, `PhoneSetupSection`)

A web server on the TV, on the home network, only while the screen is open (15 min,
`PHONE_SETUP_MS`). The QR code carries a random token; without a camera the phone types
`host:port` and a 4-digit code (wrong codes limited). Plain HTML, no script. The phone page asks
"login or link" (and, in quick setup, "paste what they sent"). The TV reports status back to the
phone in the same words as the TV.

### 1.9.5 Channels & favorites, Preferences

- Channels & favorites: "Show only favorite channels" toggle; the lineup, where OK toggles ★.
- Preferences (in order): Text size on TV (Normal / Large / Extra large) · What is on in the list ·
  Tidy capitals · Even volume · Maximum quality (Auto / Up to 720p / Up to 1080p) · Match refresh
  rate · Start with the TV · When MotionTV opens (Opens on → START_CHANNEL) · Playlist refresh
  (6 / 12 / 24 h) · Player name (User-Agent) · Settings PIN. List + detail panel; hints "OK: turn
  on/off", "◀ ▶: change", "OK or ▶: change", "   •   Back: Settings".
- Diagnostics: "Check this channel" (Reachable / Not reachable), "Clear history", channel,
  decoding, resolution, frame rate, codecs, sound decoder/output, bitrate, history.
- Updates: MotionTV is updated by Google Play.

### 1.9.6 Playlists chooser (viewer switching, `PlaylistChooser.kt`)

Rail › Playlists when "Let viewers switch playlists" is on and two or more are saved: "Playlists" 28
sp bold · "Choose what to watch." · rows ("Live TV" / "Live TV, films and series"; "Watching now",
"Loading…") · "OK: watch  •  Back: close". Results: "Now watching “name”" / "“name” could not be
loaded just now. Still watching “x”."

## 1.10 Focus and navigation state diagrams

### 1.10.1 Application modes

```mermaid
stateDiagram-v2
  [*] --> STARTING
  STARTING --> WELCOME: no playlist, quick setup fits
  STARTING --> ADMIN: no playlist, PIN set or quick setup does not fit
  STARTING --> EASY: playlist (cached lineup, or after ≤ 20 s)
  WELCOME --> EASY: All set (auto 5 s / Watch live TV now / Back)
  WELCOME --> ADMIN: More options in Settings
  WELCOME --> [*]: Back on START
  EASY --> ADMIN: hold OK 2 s / Menu / rail Settings / OK with no channels
  ADMIN --> EASY: Back on menu / Back to TV / Watch now / auto-start
  ADMIN --> WELCOME: leave Settings, quick setup fits, no channels
  ADMIN --> [*]: Exit MotionTV
  EASY --> [*]: Back in the channel list
  EASY --> EASY: TV standby / Home and return (retune)
  ADMIN --> EASY: TV standby with channels (CLOSE_SETTINGS_ON_STANDBY)
```

### 1.10.2 Live TV overlays

```mermaid
stateDiagram-v2
  [*] --> Picture
  Picture --> List: OK tap / Back (channels exist)
  List --> Picture: OK on a channel (tune) / OK on the playing channel (banner) / CH±
  List --> [*]: Back (no More, no search text) — leaves MotionTV
  Picture --> NumberEntry: digit
  List --> NumberEntry: digit (search not focused)
  NumberEntry --> Picture: OK / 2.5 s / Back / CH±
  List --> Chooser: rail Playlists
  Chooser --> Picture: OK (watch playlist) / Back
  Picture --> Settings: hold OK 2 s / Menu
  List --> Settings: rail Settings / Menu
```

### 1.10.3 Channel list panes

```mermaid
stateDiagram-v2
  [*] --> CHANNELS: open (focus on playing channel)
  CHANNELS --> MORE: ▶ (fresh press)
  MORE --> CHANNELS: ◀ / Back
  CHANNELS --> CATEGORIES: ◀
  CATEGORIES --> CHANNELS: ▶ / OK (focus: last focused in that list, else playing, else first)
  CATEGORIES --> SEARCH: ▲ on the first category
  SEARCH --> CATEGORIES: ▼
  SEARCH --> CHANNELS: ▶ with text (found channels)
  CATEGORIES --> RAIL: ◀ (fresh press only)
  RAIL --> CATEGORIES: ▶
```

### 1.10.4 Quick setup pages

```mermaid
stateDiagram-v2
  [*] --> START
  START --> CHOOSE: Use the remote instead
  CHOOSE --> START: Use my phone instead / Back
  CHOOSE --> SIGN_IN: A user name and password
  CHOOSE --> LINK: A link
  CHOOSE --> Loading: No provider yet (demo)
  SIGN_IN --> CHOOSE: Back
  LINK --> CHOOSE: Back
  SIGN_IN --> Loading: Sign in
  LINK --> Loading: Add the link
  START --> Loading: phone sent a playlist
  Loading --> AllSet: channels loaded
  Loading --> SIGN_IN: failed (Not added)
  Loading --> LINK: failed (Not added)
  AllSet --> [*]: TV (auto 5 s / OK / Back)
  START --> [*]: Back (leave MotionTV)
```

### 1.10.5 Settings sections

```mermaid
stateDiagram-v2
  [*] --> PIN: PIN set
  PIN --> MENU: correct PIN
  PIN --> [*]: Cancel (TV)
  [*] --> PLAYLISTS: no playlists
  [*] --> MENU
  MENU --> PLAYLISTS
  MENU --> CHANNELS
  MENU --> PREFERENCES
  MENU --> DIAGNOSTICS
  MENU --> UPDATES
  PLAYLISTS --> PLAYLIST
  PLAYLISTS --> ADD_BY_PHONE
  PLAYLISTS --> ADD_BY_TYPING
  PLAYLISTS --> SIGN_IN
  PLAYLIST --> PLAYLISTS: Back
  ADD_BY_PHONE --> PLAYLISTS: Back / Done
  ADD_BY_TYPING --> PLAYLISTS: Back
  SIGN_IN --> PLAYLISTS: Back
  PREFERENCES --> START_CHANNEL
  START_CHANNEL --> PREFERENCES: Back (focus on Opens on)
  PLAYLISTS --> MENU: Back
  CHANNELS --> MENU: Back
  PREFERENCES --> MENU: Back
  DIAGNOSTICS --> MENU: Back
  UPDATES --> MENU: Back
  MENU --> [*]: Back / Back to TV (TV) · Exit MotionTV (leave)
```

## 1.11 Xtream Codes journey (TV, first launch)

Steps and remote actions as a viewer does them (MotionTV, no PIN, no playlist):

1. Launch → STARTING (no key) → WELCOME/START, focus "Use the remote instead".
2. OK → CHOOSE, focus "A user name and password". OK → SIGN_IN, focus Server address.
3. OK opens the system keyboard; type; Done. ▼ User name; OK, type, Done. ▼ Password; OK, type,
   Done. ▼ … "Sign in"; OK.
4. Checking ("Signing in…") at once → Loading "Loading your channels" → All set ("All set!",
   counts, Films/Series) with "Watch live TV now" focused and a 5 s countdown.
5. Countdown ends (or OK) → EASY on the first channel of the lineup; banner 4.5 s.

Remote actions from launch to TV (excluding typing): OK (remote instead), OK (login card), for
each of the three fields OK, type, Done, then ▼ to the next control, and OK on "Sign in"; then
nothing. Whether the keyboard's Done also moves the focus to the next field is the system keyboard's
behaviour, to be confirmed on the recapture (R-list) and matched on Tizen as far as LIM-03 allows. The account is checked by `XtreamLogin` and
`player_api.php`; the TV lineup is the account's M3U (`get.php` type m3u_plus, TS unless the account
lacks it). Failures stay on SIGN_IN with "Not added", focus on "Sign in". Persisted: the playlist
(url built from the login, `account` facts), active playlist id, last channel after 3 s.

## 1.12 M3U journey (TV, first launch)

1–2. As above to CHOOSE; ▶ to "A link"; OK → LINK, focus the field.
3. OK, type the link, Done; ▼ "Add the link"; OK.
4. Checking → Loading → All set (counts) → TV after 5 s, first channel.

Failure texts are `describeProblem`'s (§1.9.3). AlreadySaved when the link is saved already.
Name: host without "www.". Persisted: the playlist, active id; the guide link from `url-tvg` /
`x-tvg-url` / `tvg-url` of `#EXTM3U`.

From Settings instead (a later playlist): Settings › Playlists › "A link" → ADD_BY_TYPING → "Check
and add" → Added card: a second playlist is saved but *not* put in use ("Use this playlist").

## 1.13 Settings and persistence (`data/settings/SettingsRepository.kt`)

DataStore `flux_settings`. Per saved playlist (`SavedPlaylist`): id, name, url, type (`url` /
`file`), favorites (stable ids), lastChannelStableId, guideUrl, account (Xtream facts),
startChannelStableId. Global (`FluxSettings`) and MotionTV defaults:

| Setting | Default | Where set |
|---|---|---|
| activePlaylistId | none | first added playlist / Use this playlist |
| favoritesOnly | false | Channels & favorites |
| adminPin | "" | Preferences › Settings PIN |
| maxVideoHeight | 0 (Auto) | Preferences › Maximum quality |
| refreshIntervalHours | 12 | Preferences › Playlist refresh |
| frameRateMatching | false | Preferences › Match refresh rate |
| startOnBoot | true | Preferences › Start with the TV |
| openOnChosenChannel | false | Preferences › When MotionTV opens |
| userAgent | "" (MotionTV's own) | Preferences › Player name |
| textSizePercent | 100 | Preferences › Text size on TV |
| evenVolume | true | Preferences › Even volume |
| programmeInList | true | Preferences › What is on in the list |
| tidyNames | true | Preferences › Tidy capitals |
| viewerSwitching | false | Playlists › Let viewers switch playlists |
| hiddenLanguages, gridOrder | {} / "" | library (out of scope) |

Channel identity (`ChannelRepository.stableId`): "id:<tvg-id>" when present, otherwise name and
address hashed; duplicates dropped; numbers kept across refreshes (tvg-chno first; a mostly new list
from a new link is renumbered). Favorites, last channel and start channel are stored by stable id.
The lineup is cached (`PlaylistCache`) and refreshed in the background on the chosen interval.

## 1.14 Visual tokens (`ui/theme/Theme.kt`)

| Token | Value | Use |
|---|---|---|
| FluxAccent | `#2EC4F3` | focus fill, numbers, accents |
| FluxBackground | `#000000` | |
| FluxSurface | `#121A26` | cards |
| FluxSurfaceVariant | `#1E2A3A` | unfocused buttons, selected category, playing row |
| FluxOnSurface | `#FFFFFF` | text |
| FluxMuted | `#B7C2D0` | secondary text |
| FluxFocus | `#FFFFFF` | 3 dp focus outline |
| FluxWarning | `#FFC53D` | ★, warnings |
| FluxOnAccent | `#00131C` | text on accent |
| FluxScrim | `0xCC0A0F18` | banner, clock card |
| FluxPanel | `0xF2080C14` | channel list panel |
| FluxPage | `#080C14` | pages |

Type is the platform's default sans-serif (Roboto on Android TV), weights Normal / SemiBold /
Bold. Sizes are in sp × text scale (Easy Mode only).
