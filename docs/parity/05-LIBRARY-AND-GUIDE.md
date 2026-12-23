# Movies, Series and the TV guide

Android reference: `oaatiq/MotionTV` (the repository once called FluxTV) at `bcb46b4`, read only.
Tizen before this work: `2fb3a10`. This reverses decision D-05 and closes LIM-11.
Nothing here has run on a TV: every result below is from Node or a desktop Chromium with a mock AVPlay.

## Parity map

| Android TV | Tizen | Reused |
|---|---|---|
| `ChannelListOverlay` rail: Movies, Series, for an Xtream account | `live.ts` rail → `shell.openLibrary` | rail |
| `LibraryScreen` Browse: tabs, search, Languages, categories, two rows of posters, order | `browseView.ts`, `posters.ts` | names, badges, text scale |
| `MoviePage`, `SeriesPage` | `detailView.ts` | buttons |
| `LanguagesPanel` | `libraryScreen.ts` | toggle rows |
| `VodPlayer`, `FilmControls`, `UpNextCard` | `filmPlayer.ts`, `filmView.ts` | `AvPlayer`, notice icons |
| `VodRecovery`, `VodLoadErrorPolicy` | `core/filmRecovery.ts` | `askStream` for the HTTP status |
| `LibraryModel`, `CatalogueStore`, `CatalogueIndex`, `WatchProgress` | `libraryModel.ts`, `catalogueStore.ts`, `core/catalogueIndex.ts`, `watchProgress.ts` | records, quiet slices |
| All set and playlist cards: Films, Series | `welcome.ts`, `playlistsUi.ts` | |
| Guide: Now and Next in the banner, list and More | already in `guide.ts`, `core/xmltv.ts` | |

Sources: films, series, seasons and episodes of an Xtream Codes account (a login, or its `get.php`
link). A plain M3U has none, as on Android. Android TV has no programme grid, programme details,
catch-up or recording, so there are none here.

## The guide: what changed

- Another playlist's guide is never shown during a switch (`guideFor`).
- A guide read part-way, or cut down, does not replace a fuller one for as long as that one has more to show at
  the next hourly look. One cut down replaces another that was. One channel keeps 1,000 programmes at most.
- A refresh stops when the playlist or its guide link changes.
- The guide is saved on the TV and read back once a channel plays. Its links are kept only as a hash.

## Differences from Android

| Difference | Why |
|---|---|
| The screen is black once a paused film has let go of its connection (after 1 min, or Home) | AVPlay keeps no picture once closed |
| The time bar does not show how much is loaded | AVPlay does not say |
| Back 10 s, Forward 30 s and the time bar are off with no known length, or once AVPlay refuses a seek | seeking depends on the file and the TV |
| The search field opens the keyboard on OK | Samsung's keyboard (LIM-03) |
| The sound in the TV's language is not chosen by itself; subtitles start off | `setSelectTrack` as playback starts is unproven on the TV |
| An HLS stream behind an `.mp4` address is not opened a second time as HLS | AVPlay has no such setting |
| No User-Agent on catalogue requests (films themselves have it) | a web page cannot set it |
| Language names from a table; in other scripts, one mistyped letter counts one in search | no `Intl.DisplayNames` before Chromium 81; names are compared by character |

## To check on the UA55AU7000UXMV

1. MP4 and MKV films: they start, resume at their place (`seekTo` before `play`), seek, also while paused,
   pause and end; the next episode starts by itself.
2. A film that is not 16:9 has bars; the live channel after it still has its usual shape (`setDisplayMethod`,
   asked for the whole screen again on the first channel after a film).
3. Sounds and subtitles: the languages shown, the switch, the text of subtitles.
4. An account with one screen: live → film → live, with no refusal that stays.
5. Which media keys the remote sends; the keyboard in Search.
6. The speed of the grid, of a large catalogue's first read and of a large guide, and memory.
7. Live TV's start and channel changes before and after, on the same streams.

## Checks

`npm test` · `npm run journeys` (live TV, a link with no films or guide) ·
`npm run journeys:library` (films, series, guide; about a minute) · `npm run smoke`.
Screens: [screenshots/library](screenshots/library). They are not measured against Android renders.
