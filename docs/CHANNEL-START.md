# Why channels start slowly, and the fix

Measured on 2026-12-14 on the test TV, a UA55AU7000UXMV with Tizen 6.0 and AVPlay 6.0, on Wi-Fi.
The test used six channels of the owner's playlist:

- **Through the owner's worker (ma-tv.oaatiq.workers.dev):** Al Aoula, Arryadia and Medi1 Maghreb.
- **From an IP address:** 2M.
- **On CloudFront:** 2M Monde HD.
- **From Samsung TV Plus:** Brut.

The main test made 48 starts: 6 channels, 4 settings, 2 runs of each. That is 12 starts per setting
in all, and 2 per channel for each setting. The settings were the TV's default, a 1 s start buffer,
`STARTBITRATE=LOWEST`, and both of the last two.

"Picture moving" is when AVPlay's play time has moved on by half a second. The first playback report
comes earlier, before the picture moves. Neither is the first visible frame: that would need a camera.

## Diagnosis

A channel change in the PoC takes 2 to 5 s at the median, and up to 7 to 9 s when a server is slow.
Four things add up:

1. **AVPlay's default start buffer adds about a second.** The PoC leaves `bufferSeconds` at
   AVPlay's default. The table gives the median time to a moving picture, counted from the open,
   after the previous channel was closed. Each channel's figure is the median of its 2 runs, which
   is their mean, so read it as a pointer. The last row is the median of all 12 starts per setting,
   and is the firmer figure.

   | Channel | Default buffer | 1 s start buffer |
   |---|---|---|
   | Al Aoula | 5.2 s | 2.6 s |
   | Arryadia | 3.8 s | 3.0 s |
   | Medi1 Maghreb | 3.8 s | 2.7 s |
   | 2M | 2.5 s | 1.7 s |
   | 2M Monde HD | 2.0 s | 1.5 s |
   | Brut | 2.3 s | 1.9 s |
   | **All, median** | **3.2 s** | **2.2 s** |

   Android MotionTV (FluxTV) starts once 1.5 s of video is buffered (`PlayerFactory.kt`, `bufferForPlaybackMs`).

2. **Every change starts from nothing.** With one player, a change costs these steps, in order:
   - closing the previous channel, 0.3 s at the median, with a black screen;
   - new connections to each server;
   - the master playlist, the variant playlist and the first segment.

   That makes about 1.7 s before AVPlay is ready, even on fast servers. AVPlay keeps no connections
   between channels, and the app cannot hand it a playlist. Android keeps both: one shared connection
   pool for the provider, and the master playlists of recent channels in memory.

3. **The Moroccan channels come from a distant, slow server.** The worker answers in 0.2 to 0.6 s,
   but the video segments come from about 120 ms away:
   - on the TV, Al Aoula downloads at 3.7 Mbit/s and Arryadia at 13.7 Mbit/s;
   - CloudFront and Samsung TV Plus download at 107 to 122 Mbit/s.

   That server's playlists sometimes take seconds: 4.5 s in one of the owner's own channel changes,
   and 9 s once in the tests. That is where the 5 to 7 s changes came from.

4. **Not the cause:**
   - the DNS, now that it is fixed;
   - the Wi-Fi;
   - the starting quality: AVPlay already starts on the lowest quality, and `STARTBITRATE=LOWEST`
     changed nothing;
   - the app's own work: 1 to 9 ms from the key press to the tune.

## The fix, in two steps

### Step 1: a 1 s start buffer (done)

The owner chose this step on 2026-12-14, and it is now the app's default.

- **The setting:** `PLAYER_BUFFER_FOR_PLAY` is 1 s and `PLAYER_BUFFER_FOR_RESUME` is 3 s for every
  channel (`src/core/buffering.ts`). The resume value makes playback gather more after a stall, as
  Android does, so that a weak connection does not stall again at once.
- **Existing TVs:** a TV that stored the TV's default under the earlier setting gets the 1 s start.
  That default could not be told apart from a choice. A start buffer chosen in Setup is kept.
- **Setup:** it still offers 2 s, 5 s and the TV's default, for comparison. Resuming always gathers
  at least 3 s.
- **Expected gain:** the median picture moves about 1 s sooner, 2.2 s instead of 3.2 s. On Al Aoula,
  2.6 s sooner.
- **Checked on the TV after the change:**
  - Seven channel changes in the app, on six servers. Every one played, and the player received 1 s
    and 3 s.
  - The picture was moving 1.9 to 4.3 s after the key press, 3.2 s at the median, counting the 0.3 s
    close of the previous channel. These channels and servers differ from the table's, so this is not
    a controlled comparison.
  - The picture now moves 0.5 s after the first playback report every time; with the TV's default,
    that took 1 to 3 s.
  - Al Aoula, the slowest channel, played 52 s with this setting and never stalled.
- **Before release:** one hour of playback on weak Wi-Fi. Compare stalls (`bufferingEvents`, the
  rebuffer time) with the TV's default on the same channels. Not done yet.

### The change on screen: banner and waiting dots at once (done)

The owner's feedback on step 1: about 2 s to the next channel, on a black screen with no sign of
loading. Android MotionTV keeps the last picture on screen until the next channel's first frame
(`PlayerView.setKeepContentOnPlayerReset`), shows the banner at once, and shows its waiting dots
only for waits over 1.5 s.

**AVPlay cannot keep the last picture.** The owner watched three ways of changing channel on the
test TV, with captions on screen, 2M Monde HD to Al Aoula. The screen went black every time:

| Way | Black? | Key to the next channel's first report |
|---|---|---|
| One player: stop, close, open the next (the PoC) | yes | 2.8 s |
| Two players: stop the old one, open the next on the other | yes | 2.6 s |
| Two players: prepare the next, then stop the old one and play | yes | 2.8 s |

Closing without stopping first was no faster: 0.11 to 0.33 s against 0.12 to 0.30 s.

**So the app does what Android does where AVPlay allows it, and covers the black:**

- **Banner and dots first.** On CH+, CH− or OK, the banner (number, name, group) and FluxTV's
  waiting dots, on its dark card in the middle, are drawn, and the channel is handed to AVPlay only
  after that frame. Before, the banner was drawn about 0.3 s later, after the close.
  - Changed on 2026-12-15: the dots come only 1.5 s after the channel was chosen, as on Android, so
    that a quick start shows the banner alone.
- **The dots stay** until the first playback report, and through the automatic tries. A channel
  that had played says "Reconnecting…" beside them. (Since 2026-12-23, a start still buffering at its
  first report keeps them until that is over.)
- **A stall shows nothing for 1.5 s,** then the dots. There AVPlay does keep the frozen picture.
- **The dots live outside the page** that every refresh redraws, so that their animation never
  restarts. They animate opacity and scale only, which the TV composites without redrawing.

**Measured on the TV, 8 changes with CH+ on the Maroc channels:**

- The banner and the dots were in the page 1 to 10 ms after the key.
- The channel reached AVPlay 11 to 31 ms after the key.
- The first playback report came 3.0 to 3.7 s after the key; AVPlay's `prepareAsync` took
  2.9 to 3.7 s of that.

Those servers were slower that evening than in the test of step 1. The app's own share of a change
is now the close (0.3 s) and one frame; the rest is AVPlay fetching the stream. Step 2 is the
remaining way to shorten it.

The TV's inspector cannot take screenshots, so the cue's layout was checked from the page: the card
is centred, 220 × 92 px, with the dots animating.

### Step 2: load the next channel while the viewer is zapping (done)

The owner deferred this step, then approved it on 2026-12-14, along with the change to the
protocol's rule (TEST-PROTOCOL.md section 7a). It is built as described under "Rules for the
preload" below (`src/platform/avplay.ts`, `Playback.preloadNext`). Older TVs are still untested; any
TV that cannot do it falls back to one player.

**Measured on the TV after it was built, CH+ and CH− on the Maroc channels:**

| Change | Key to the first report | Picture moving, from the switch |
|---|---|---|
| To a channel loaded in advance (8 changes, held 5 to 8 s) | 0.48 to 0.60 s | 0.95 to 1.02 s |
| From nothing (the first change, or after a dead channel) | 3.07 to 3.16 s | 3.47 s |

- **The playing channel did not stall** while the next one loaded: 0 stalls on 7 channels.
- **Free memory stayed at 295 MB.**
- **A dead channel's preload** (Télé Maroc) failed quietly, and choosing that channel then opened
  it from nothing and went on to the usual tries.
- **A preload held 15 s was let go.**

Stopping the old player still takes about 0.3 s of the switch. Playing the new one first was tried
and saved nothing: its `play()` waited about 0.45 s for the decoder.

The findings that led to it follow.

AVPlay can hold more than one player (`webapis.avplaystore`). With the property `PREBUFFER_MODE`
(value "0"), a second player loads a channel without taking the TV's video decoder. The playing
channel was not disturbed: it advanced one second per second throughout every test.

**Speed.** When the viewer then changes channel, the picture moves 0.9 to 1.3 s later. A normal
start takes 2.2 to 3.8 s.

| Preloaded channel, held for | First report after the switch | Picture moving |
|---|---|---|
| Brut, 10 s | 0.41 to 0.55 s | 0.90 to 1.05 s |
| Arryadia, 10 s | 0.46 s | 0.96 s |
| Arryadia, 45 s | 0.76 s | 1.26 s |

**Two findings shape the rules below.**

1. **Without `PREBUFFER_MODE`, the second player freezes the first.** The playing picture stopped
   for the whole 12 s the second channel was held. The property is required.
2. **A held preload goes stale.**
   - While held, a preload downloads about 4 segments once, then only re-reads its playlist every
     2 s.
   - After 40 s held, 2M played 40-second-old video.
   - It then asked for a segment the server had already dropped (2M keeps about 21 s), and failed
     with `PLAYER_ERROR_CONNECTION_FAILED`.

**Rules for the preload.**

- **Only while zapping.** After CH+ or CH−, once the new channel plays, preload the next channel in
  the same direction. Drop the preload if the viewer stays more than about 15 s. Preload once per
  change, never on focus in the list.
  - Cost: one burst of about 4 segments per change, about 1 to 10 MB depending on the channel.
  - Changed on 2026-12-15: the preload starts at the first playback report, and Setup can also have
    it after a channel picked from the list. See step 3.
- **Only where the provider allows two connections:**
  - M3U links;
  - Xtream accounts whose `max_connections` is 2 or more.

  Most Xtream accounts allow one. On those, a preload would cut off the viewer's stream or be
  refused.
- **Close the old player after the switch.** Start the new channel on the other player, and close
  the old one once the new one plays: the 0.3 s close leaves the wait. The old picture is not kept
  meanwhile: the screen goes black even with two players (see above).
- **Fall back to one player** if `getPlayer()` fails or memory is short. This TV had 292 MB free of
  1.7 GB; older models need testing.

**Result:** CH+ and CH− in about 1 s to a moving picture. A channel picked from the list, or the
first change of a run, still takes about 3 s, as before.

### Step 3: preload sooner, measure the visible picture (2026-12-15, not yet measured on the TV)

An assessment of 2026-12-15 checked the code against these measurements and named the gaps. This
step does what can be done without the TV. Every value below is a judgment until the TV measures it.

- **The preload starts at the first playback report.** Before, it waited for the play time to move,
  about 0.5 s later, or for a full second. A viewer who zaps again within about 1.5 s of a picture
  now finds the next channel further along, or ready. The 15 s limit, the 120 MB memory rule, the
  provider rule and `PREBUFFER_MODE` are unchanged.
- **The playing channel comes first.** Starting the preload earlier puts its burst of segments
  against a channel that holds only 1 s of video. So:
  - a stall of the playing channel that begins within 10 s of the preload's start lets the preload go
    at once, freeing the connection;
  - after two such stalls, or one freeze of the picture as the preload starts, nothing more is loaded
    in advance until the app starts again, or until the setting is changed in Setup;
  - since 2026-12-23, losing the playing channel counts as a stall does, and a start still buffering
    holds the preload back ("Losing a channel to the preload" below);
  - Setup shows when that has happened.

  This is also the automatic fallback for older TVs. The second player froze the first on the test
  TV without `PREBUFFER_MODE`; a TV that accepts the property but freezes all the same stops
  preloading after the first freeze.
- **After a channel picked from the list (opt-in).** Setup → *Next channel in advance* now cycles
  through off, while zapping (the default) and *while zapping, and after a channel picked from the
  list*. With the last, a channel chosen any other way than CH+ or CH− gets its neighbour loaded:
  the list, entering Watch, coming back to the app, OK on a failed channel, the way out of a channel
  not on. The neighbour is the next one in the direction of the last zap, CH+ until there was one.
  This makes the first CH+ or CH− after a pick quick. The pick itself still starts from nothing.
  - The provider rule still applies: M3U links, and Xtream accounts with two free screens.
  - Off by default: it opens a second connection the owner's rule did not allow
    (TEST-PROTOCOL.md section 7a).
- **A preload not used is closed after the change, not before.** When the viewer picks another
  channel than the one loaded (CH− after CH+, or the list), the new channel is opened first and the
  unused preload's player closed on the next turn. Its stop and close (0.1 to 0.3 s) leave the change.
  There are still two connections at most. Whether AVPlay starts preparing one player while it closes
  the other is for the TV to show.
- **A quick run hands AVPlay nothing it has passed.** A second press of CH+ or CH− that comes before
  the first step's banner is painted cancels that step, so its channel is never opened and closed for
  nothing. The run tunes the channel it stops on, as before.
- **The visible picture, measured.** Setup → *Calibration clock* shows the time to the millisecond
  at the top left of Watch, redrawn every frame. Film the screen, read the clock in the first frame
  with the banner and in the first frame with the new picture, and `npm run summary` matches each
  reading to its tune and gives the time from the key to the visible picture, P50 and P95.
  The procedure is in TEST-PROTOCOL.md section 7.
- **The summary gives P50 and P95** for each kind of change (loaded in advance, from nothing, picked
  from the list, startup) and each step of a tune, and the stalls per start buffer, with those that
  began while the next channel loaded. The tune records now keep the buffers used and when the next
  channel started loading.

**Not changed, on purpose:**

- **The 1 s start buffer** stays the default and the 3 s resume buffer stays. A shorter start buffer
  is not offered: the app sets the buffer in whole seconds (`PLAYER_BUFFER_SIZE_IN_SECOND`), and how
  often a channel would stall with less has not been measured on weak Wi-Fi or the distant servers.
- **The two players** stay as they are. The preloaded switch is already close to the target.
- **No HLS fallback or cache of known formats.** Android MotionTV needs them because ExoPlayer must be
  told whether an address is HLS. Here AVPlay is given the address as the playlist has it, and an
  Xtream account's format is chosen once, at sign-in, as on Android. There is no wrong attempt to
  avoid. A cache would be worth adding only if the TV shows AVPlay failing on HLS addresses without
  `.m3u8`.
- **Connections and DNS.** AVPlay keeps no connections between channels, and the app cannot hand it
  any. Whether resolving the server's name or reading the playlist from the app first shortens a
  start is a question for the TV, not something to build first.

**What to expect, and what to measure.** For a preloaded CH+ or CH−, about 0.5 s to the first
playback report and about 1 s to a moving picture, as measured in step 2. For a channel from nothing,
2 to 3.5 s, and more on slow servers: the server's latency sets the floor. The calibration will say how
far the visible picture is from either. The test matrix is in TEST-PROTOCOL.md section 7b.

### Step 4: how often the next channel is ready, and the launch (2026-12-16, not yet measured on the TV)

A review of 2026-12-16 set the order. A change can only be quick when the channel chosen is ready,
on a TV and a provider that can run two streams. A cold start cannot get close to instant: AVPlay must
connect, fetch video it can decode, and show it. So the aim is **500 ms from the key to the visible
picture for a channel ready in advance**, not for every change. This step adds what is needed to
measure that, and changes nothing the viewer sees.

- **Every tune records what was loaded in advance when its channel was handed to AVPlay**
  (`timing.inAdvance`):
  - *ready*: the channel was prepared;
  - *still loading*: it was loading, and plays once prepared;
  - *missed*: another channel was loaded, or the one loaded had failed or was held too long;
  - *not loaded*: with why. The channel before had not played yet, or nothing was to load after
    it (not a zap), or it was not allowed (Setup, or the provider's connections), or the TV keeps
    to one player, or the preload was let go first (held 15 s, the channel on stalled).
- **The summary splits the changes loaded in advance into ready and still loading**, beside those
  from nothing. Each group has P50 and P95, to the first report and, with a calibration film, to the
  visible picture. With a film, it also says how the ready changes compare with the 500 ms aim.
- **A CH+ or CH− change also records the same at its last step** (`timing.atStep`), with its steps
  since the last channel handed to AVPlay. A quick run is handed over 400 or 700 ms after its last
  step, and a channel can become ready in that wait. Recorded only at the handover, that change looked
  like a hit, though a shorter wait would have found it still loading. (Review of 2026-12-16.)
- **The summary counts how often the next channel was ready at a CH+ or CH− change**, for single
  presses and quick runs, played or not, with their steps, and lists why the rest were not. For quick
  runs it sets the state at the last step beside the state at the handover.
- **The launch is followed until its first picture** (a `launch` record), through the automatic
  tries. It ends unplayed when a person chooses again first or Watch is left, and says why. It records
  when the channels were asked for and came, counted from the page's start, and whether they came from
  the list saved on the TV or a download. The summary gives each part, P50 and P95, with the launches
  that needed a retry counted in the times and those never played listed apart. Counting only the
  first try's success hid the slow launches. The saved list is already used at once, with a refresh
  later in the background (`loadForWatch` in `src/app/sources.ts`), so no other cache is added until
  this shows where the time goes.
- **A film is matched to its tune by number.** The calibration clock shows the number of the channel
  chosen last, and the tune record keeps it (`timing.selectionNo`). Matching by time alone left out
  any two changes within a second of each other, quick runs among them. A film can also give the
  frame where the old picture went, so that the black time is reported apart from the time to the
  new picture (TEST-PROTOCOL.md section 7).
- **A try of the same channel keeps the next one to load.** An automatic retry (and a restart after
  the network comes back, or a background try) used to drop it, so the first zap after a recovery
  was cold. It is kept unless loading it made the channel stall or freeze, and the usual checks are
  made again before it loads: the setting, the provider's connections, a pause after stalls, the
  memory free. The preload is still let go while the channel is tried again, and loaded again once
  it plays: the channel being recovered has the connection to itself. (Since 2026-12-23, not when the
  channel was lost within 45 s of its preload: see "Losing a channel to the preload" below.)

**What the code says to expect of quick runs.** The first press of a run tunes at once. The run then
tunes the channel it stops on, 400 ms after its last press (700 ms for a key held down). Only the
channel after the one playing is loaded, from that channel's first playback report.

- **Two quick presses:** the run stops on the channel after the first press's channel. That channel
  has been loading for a fraction of a second at most, so it is *still loading* at best.
- **Three or more:** the run stops further on, where nothing was loaded.
- **A key held down for one more step** (taken 2 s after the first) is the one case where the
  channel can be *ready*.

So a shorter wait for a ready channel would rarely apply. It stays as it is until the summary shows
quick runs ready at their last step, not only at the handover. Then it can be tried for a confirmed
ready match only, with the wait kept for everything else.

**For a channel still loading, keeping the old picture until the new one is ready** is worth a trial
on the TV, but is not built. AVPlay shows one picture, so the old channel would play on, with its
sound, under the new banner, until the switch. And the screen went black in every way of changing
tried so far (see above). A trial needs the film's black column, to show whether the black time
shrinks without the new picture coming later.

**Not changed, on purpose:** the 400 ms and 700 ms waits of a quick run, the 1 s start buffer, the
number of players, and the rules for loading in advance.

### Step 5: the work around AVPlay (2026-12-16, not yet measured on the TV)

Before the buffers, the retries or the players are touched again, the app's own work around AVPlay
was checked. AVPlay prepares and decodes off the page's thread, but it calls back on it. A long piece
of work on the page's thread as `prepareAsync` finishes holds back the `play()` that follows, and with
it the picture.

| Work | Measured | Verdict |
|---|---|---|
| `play()` up to the handover: the previous channel's records, the new tune's set-up | 0.07 ms P50, 0.11 ms P95 (Node, 300 changes) | Left as it is: nothing to gain |
| The banner's frame before the handover | 11 to 31 ms from the key to AVPlay on the TV (step 1) | Kept: the old player's 0.3 s stop would otherwise hold the banner back |
| AVPlay's callbacks | `play()` is called first in the prepared callback; the stream and track lists are read after it; buffering progress draws nothing | Nothing to change |
| The records' timed save, full store | 2.97 MB of JSON, 15 ms to serialise (Node); about 130 ms of the TV's thread (`records.ts`) | Could land in a start: after 4 s without a change, or 30 s into a run of them. **Now waits** |
| Guide reading, M3U playlist reading | Slices of 15 and 12 ms, with the screen between | A slice could hold a callback by its length. **Now wait** |
| Writing the channel list (IndexedDB copies it on the thread) | 4 ms for 5,000 channels, 36 ms for 20,000 (Node) | After a download only. **Now waits** |
| Reading an Xtream account's channel list (one `JSON.parse`) | 2 ms for 5,000 channels, 17 ms for 20,000 (Node) | After a download only. **Now waits** |

Node runs this code faster than the TV; the one figure from the TV is the full save's 130 ms.

**What changed.** `src/app/quiet.ts` holds background work while a change is on its way to AVPlay:
- a quick run waiting to stop, or a banner not yet painted;
- a channel handed to AVPlay that has neither played nor failed yet, for 10 s at most.

The work goes ahead once the channel plays, fails or is given up, 5 s at most for a slice or a
parse, and 10 s for a save. The saves made on hiding or closing the app are made at once, as before.

Two things keep the waits from adding work of their own (review of 65ca973):
- **One records save waits at most.** Records made while it waits are written by it; it is called
  off when the app is hidden or closed, which writes at once.
- **The channel list is written one at a time, the newest last.** The TV keeps one list; a list
  loaded while an older one waits replaces it, so an older list never overwrites a newer one and
  turns the next start into a download. A background refresh that ends after another playlist came
  into use writes nothing.

**What a start now records.** `timing.mainThreadLateMs` is the longest a 50 ms timer ran late
between the handover and the first report (or the failure, or leaving the channel). The probe stops
there: the work held back by the start runs once the channel plays, and none of its lateness is
counted. The summary gives it, P50 and P95, for each kind of change (*Thread late*).

It is a rough sign, not a bound on how long AVPlay's callbacks waited:
- it looks only after the handover: the time from the key to the handover is `selectionToTuneMs`;
- it reads up to 50 ms short of the longest piece of work, by when in the timer's 50 ms that work
  began, and two pieces of work one after the other count as one;
- a callback queued behind several pieces of work waits for them all;
- it says nothing of AVPlay's own work, off the page's thread.

Large values point to work still to find. Small ones do not show that JavaScript no longer delays the
picture: only the filmed times, read beside it, can.

**Not changed, on purpose:** the buffers, the retry policy, the players' stop and close, and when the
next channel starts loading.

### Review of 65ca973: zapping, watching and the players (2026-12-16, not measured on the TV)

Bugs found in reading the code, fixed with unit tests that fail without the fix:

- **A background refresh and the channel on.** The list refreshed every 12 h brings new channel
  objects: the reconnecting screen compared the channel on by object and went blank until the next
  change. It compares by identity now, the player is handed the new entries (a try or the next preload
  goes to the channel's new address), and the way back from a channel not on stays. A channel on that
  is gone from the new list is replaced by the one now at its number, or after it, which plays.
- **The second player on stop.** Stopping (the app hidden, Settings, leaving) closed the player in
  use only; the one a switch to a preloaded channel left was closed 2 s later, or once the app came
  back on a TV that holds timers while hidden. Both are closed at once.
- **This TV's connections in the account's count.** A sign-in while a channel played (the background
  refresh) counted that channel against the account, and turned preloading off for good on a
  two-screen account. The channel on, once it has played, and the next one, once ready, are left out.
- **A TV that starts with no network** is told so at start (`isConnectedToGateway`), not only on a
  change: its channels say *No network connection*, not that the channel keeps failing.
- **A quick run's end** no longer closes a list or a number entry opened meanwhile, nor runs while
  the app is hidden; one that ends on the channel its first step opened leaves it playing.
- **The screen's draw** asked for by a refresh 60 ms before a channel change is called off by the
  change's own draw: the page is no longer built twice as the channel is handed to AVPlay.
- **A guide download given up on** stops its reading too: the slices waiting no longer run.

### Losing a channel to the preload (2026-12-23, not measured on the TV)

Some providers allow one stream, and end the older one when a second opens. A playlist that is not an
account's own link does not say so, and the preload is a second stream: it can cost the channel on its
own. Since step 4 each try of that channel loaded the next one again, so it was cut again, for as long
as the viewer watched: 14 times in 5 minutes against a simulated provider.

- **A channel lost within 45 s of its preload's start is tried again alone.** The preload is held 15 s
  at most, and AVPlay plays out what it has buffered before it says that a stream ended (19 s were seen
  on the test TV): 30 s are allowed for that. It is a judgment, to be checked on the TV.
- **Two such losses stop the preload** until the app starts again, as two stalls do.
- **Not with the network down:** every channel is lost then.
- **What is left:** on such a provider, up to two cuts each time the app starts, one for each of the first
  two channels stayed on.
- **A start still buffering at its first report holds the preload back** until that is over. On a TV that
  reports playback before it says its buffering is complete, the next channel starts loading when the
  play time moves, about 0.5 s later than in step 3. The order of `buffering-complete` and the first
  report is in each tune record (`timing.signals`, `timing.firstPlaytimeMs`).


- A side-by-side figure for Android: its "Picture in" times were not measured on these channels.
- How long the first visible frame comes after "picture moving".
- Whether `PREBUFFER_MODE` behaves the same on 2018 to 2020 models (Tizen 4 to 5.5).
- The preload with an Xtream account that allows two screens: none was available.
- Whether the earlier preload (step 3) ever stalls the playing channel, and on which servers.
- How often the next channel is ready when pressed for, and why it is not (step 4).
- Where the time from launch to the first channel goes, with the saved list and with a download (step 4).
- How late the page's thread runs during a start on the TV, and whether anything still holds AVPlay's callbacks back (step 5).
- How far the calibration clock's own frame is from the screen: one or two frames is expected.
