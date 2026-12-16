package com.fluxtv.app.render

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.semantics.getOrNull
import com.fluxtv.app.data.guide.Guide
import com.fluxtv.app.data.guide.Programme
import com.fluxtv.app.data.model.Channel
import com.fluxtv.app.data.settings.SavedPlaylist
import com.fluxtv.app.playback.PlaybackProblem
import com.fluxtv.app.ui.BrowsePane
import com.fluxtv.app.ui.easymode.ChannelInfoBanner
import com.fluxtv.app.ui.easymode.ChannelListOverlay
import com.fluxtv.app.ui.easymode.ChannelSearchIndex
import com.fluxtv.app.ui.easymode.ConnectionNotice
import com.fluxtv.app.ui.easymode.GuideReadiness
import com.fluxtv.app.ui.easymode.HoldForSettingsHint
import com.fluxtv.app.ui.easymode.NumberEntryOverlay
import com.fluxtv.app.ui.easymode.PlaylistChooser
import com.fluxtv.app.ui.easymode.ReconnectingScreen
import com.fluxtv.app.ui.easymode.TopRightOverlay
import com.fluxtv.app.ui.easymode.TransientMessage
import com.fluxtv.app.ui.theme.FluxTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Phase E references (doc 03, D-08): FluxTV's own TV composables at 69d97c83, drawn on the JVM at
 * 960 x 540 dp, xhdpi (1920 x 1080 px, 2 px per dp), with the same channels and programmes as the
 * Tizen journeys (dev/journeys.js). Scratch only: never part of FluxTV.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w960dp-h540dp-land-xhdpi", application = android.app.Application::class)
class RenderReferencesTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val now = System.currentTimeMillis()
    private val hour = 3_600_000L

    private fun ch(n: Int, name: String, group: String, id: String = "c$n") =
        Channel(stableId = id, number = n, name = name, url = "http://127.0.0.1/live/$id.m3u8", group = group, tvgId = id)

    // The account's playlist (Kids, Music): Classics (202) is not in its guide.
    private val panel = listOf(
        ch(1, "Cartoons", "Kids", "ch101"), ch(2, "Puppets", "Kids", "ch102"),
        ch(3, "Hits", "Music", "ch201"), ch(4, "Classics", "Music", "ch202")
    )
    private val guide: Guide = run {
        val start = now - 20 * 60_000L
        val byKey = panel.filter { it.tvgId != "ch202" }.associate { c ->
            "i:${c.tvgId}" to (0 until 3).map { h -> Programme(start + h * hour, start + (h + 1) * hour, "${c.name} show ${h + 1}") }
        }
        Guide(byKey, now, listOf("xmltv"), "panel", byKey.size)
    }

    // The links playlist (News, Sport, Films), no guide.
    private val longName = "News 24 Live: the election night results from every region of the country"
    private val m3u: List<Channel> = run {
        var n = 0
        listOf(
            "News" to listOf("Channel One", "Channel Two", longName),
            "Sport" to listOf("Sport A", "Sport B", "Sport C", "Sport D"),
            "Films" to listOf("Film One", "Film Two", "Film Three", "Film Four", "Film Five")
        ).flatMap { (g, names) -> names.map { ch(++n, it, g) } }
    }

    private fun shoot(name: String, ms: Long = 600, content: @Composable () -> Unit) {
        show(Color.White, ms, content)
        capture(name)
    }

    /**
     * [content] in FluxTheme over [backdrop] (white: the picture behind the overlays, as the journeys'
     * video, which draws none; black: behind Settings and the quick setup, as FluxApp's), drawn for [ms].
     */
    private fun show(backdrop: Color, ms: Long = 600, content: @Composable () -> Unit) {
        compose.mainClock.autoAdvance = false
        // The zone of the Tizen journeys' clock (an hour ahead of UTC), so that times are as wide.
        java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("GMT+01:00"))
        // A TV is worked by keys, not touch: clickables take the focus only out of touch mode.
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        compose.setContent {
            val inputMode = androidx.compose.ui.platform.LocalInputModeManager.current
            // Keys first, then the screen: a screen's first focus request (made as it opens) is
            // refused while the input mode is still touch.
            var keys by remember { mutableStateOf(false) }
            androidx.compose.runtime.SideEffect {
                @OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
                inputMode.requestInputMode(androidx.compose.ui.input.InputMode.Keyboard)
                keys = true
            }
            FluxTheme {
                Box(Modifier.fillMaxSize().background(backdrop)) { if (keys) content() }
            }
        }
        advance(ms)
    }

    /** [ms] on the clock, by frames of 50 ms, each settled before the next (a key's change included). */
    private fun advance(ms: Long) {
        compose.waitForIdle()
        var left = ms
        while (left > 0) {
            compose.mainClock.advanceTimeBy(50)
            compose.waitForIdle()
            left -= 50
        }
    }

    /** A remote's key, pressed and let go, as the TV gives it to the activity; then [ms] go by. */
    private fun key(code: Int, ms: Long = 400) {
        compose.runOnUiThread {
            compose.activity.dispatchKeyEvent(android.view.KeyEvent(android.view.KeyEvent.ACTION_DOWN, code))
            compose.activity.dispatchKeyEvent(android.view.KeyEvent(android.view.KeyEvent.ACTION_UP, code))
        }
        advance(ms)
    }

    private fun capture(name: String) {
        val view = compose.activity.window.decorView
        val bmp = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bmp))
        val out = File(System.getProperty("render.out") ?: "build/render").apply { mkdirs() }
        File(out, "$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        // Every text on screen and its box in px, for tools/parity-measure.py (MotionTV-TizenOS).
        val lines = mutableListOf<String>()
        fun esc(t: String) = t.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n")
        fun walk(n: androidx.compose.ui.semantics.SemanticsNode) {
            val c = n.config
            val text = c.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.Text)?.joinToString(" ") { it.text }
                ?: c.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.EditableText)?.text
            val b = n.boundsInWindow
            if (!text.isNullOrBlank()) lines += "{\"text\":\"${esc(text)}\",\"l\":${b.left},\"t\":${b.top},\"r\":${b.right},\"b\":${b.bottom}}"
            n.children.forEach(::walk)
        }
        compose.onAllNodes(androidx.compose.ui.test.isRoot(), useUnmergedTree = true).fetchSemanticsNodes().forEach(::walk)
        File(out, "$name.json").writeText("[\n" + lines.joinToString(",\n") + "\n]\n")
        println("RENDERED $name ${bmp.width}x${bmp.height}")
    }

    @Composable
    private fun panelList(pane: BrowsePane = BrowsePane.CHANNELS, more: Boolean = false, readiness: GuideReadiness = GuideReadiness.READY,
                          shown: Guide? = guide, connection: ConnectionNotice? = null, playlists: Boolean = false) {
        ChannelListOverlay(
            allChannels = panel, byGroup = panel.groupBy { it.group!! }, searchIndex = ChannelSearchIndex(panel),
            favorites = emptySet(), currentId = "ch101", startKey = "Kids", pane = pane,
            onPaneChange = {}, onSelect = {}, onToggleFavorite = {}, onOpenSettings = {},
            guide = shown, connection = connection, onOpenPlaylists = if (playlists) ({}) else null,
            moreGuide = shown, guideReadiness = readiness, moreOpen = more, onMoreOpenChange = {}
        )
    }

    @Composable
    private fun m3uList(pane: BrowsePane = BrowsePane.CHANNELS, more: Boolean = false, startKey: String = "News", current: String = "c1", favs: Set<String> = emptySet()) {
        ChannelListOverlay(
            allChannels = m3u, byGroup = m3u.groupBy { it.group!! }, searchIndex = ChannelSearchIndex(m3u),
            favorites = favs, currentId = current, startKey = startKey, pane = pane,
            onPaneChange = {}, onSelect = {}, onToggleFavorite = {}, onOpenSettings = {},
            // What is on, in the list: on by default, so the rows are two lines, a guide or not (Guide.EMPTY).
            guide = Guide.EMPTY, moreGuide = Guide.EMPTY, guideReadiness = GuideReadiness.NONE_SET, moreOpen = more, onMoreOpenChange = {}
        )
    }

    @Test fun listOneLine() = shoot("android-R19-list-one-line") { m3uList() }
    @Test fun listRail() = shoot("android-R19-list-rail") { m3uList(pane = BrowsePane.SETTINGS, startKey = "Sport") }
    // As the Tizen journey (J-05): Channel Two playing, the focus on the categories, on News.
    @Test fun listCategories() = shoot("android-R19-list-categories") { m3uList(pane = BrowsePane.CATEGORIES, current = "c2") }
    @Test fun listProgrammes() = shoot("android-R19-list-programmes") { panelList() }
    @Test fun listNoNetwork() = shoot("android-R08-list-no-network") { panelList(connection = ConnectionNotice.NO_NETWORK) }
    @Test fun moreNowNext() = shoot("android-R12-more-now-next") { panelList(more = true) }
    @Test fun moreNoGuide() = shoot("android-R13-more-no-guide") { m3uList(more = true, startKey = "Films", current = "c12") }
    @Test fun listLarge() = shoot("android-R19-list-large-text") { com.fluxtv.app.ui.theme.ScaledText(1.25f) { m3uList(favs = setOf("c1")) } }
    @Test fun listLargest() = shoot("android-R19-list-largest-text") { com.fluxtv.app.ui.theme.ScaledText(1.5f) { panelList() } }
    // As the Tizen journey (J-15): the links playlist at 150 %, Channel One a favorite.
    @Test fun listLargestLinks() = shoot("android-R19-list-largest-text-links") { com.fluxtv.app.ui.theme.ScaledText(1.5f) { m3uList(favs = setOf("c1")) } }
    @Test fun moreLoading() = shoot("android-R13-more-loading") { panelList(more = true, readiness = GuideReadiness.LOADING, shown = Guide.EMPTY) }
    @Test fun listRailPlaylists() = shoot("android-R19-list-rail-playlists") { panelList(pane = BrowsePane.SETTINGS, playlists = true) }

    // ---- Settings and the quick setup: FluxApp's screens, with the app's view model ----

    private val app: android.app.Application get() = androidx.test.core.app.ApplicationProvider.getApplicationContext()
    private fun newVm() = com.fluxtv.app.ui.AppViewModel(app, com.fluxtv.app.AppContainer(app))
    private val links = SavedPlaylist("p1", "127.0.0.1", "http://127.0.0.1/list.m3u", favorites = setOf("c1"))

    private fun settingsState(settings: com.fluxtv.app.data.settings.FluxSettings, channels: List<Channel> = emptyList()) =
        com.fluxtv.app.ui.UiState(mode = com.fluxtv.app.ui.AppMode.ADMIN, settings = settings, channels = channels, groups = channels.groupBy { it.group!! })

    @Test fun starting() = shoot("android-R01-starting") { com.fluxtv.app.ui.startup.StartingScreen("Starting television…") }

    private val DOWN = android.view.KeyEvent.KEYCODE_DPAD_DOWN
    private val RIGHT = android.view.KeyEvent.KEYCODE_DPAD_RIGHT
    private val OK = android.view.KeyEvent.KEYCODE_DPAD_CENTER
    private val BACK = android.view.KeyEvent.KEYCODE_BACK
    private fun keys(code: Int, times: Int) = repeat(times) { key(code, 250) }

    /** The links playlist in use, Channel One a favorite: Settings as the Tizen journeys have it after J-16. */
    private fun linksSettings(favoritesOnly: Boolean = false, textSize: Int = 100) = com.fluxtv.app.data.settings.FluxSettings(
        playlists = listOf(links), activePlaylistId = "p1", favoritesOnly = favoritesOnly, textSizePercent = textSize
    )

    @Test fun settingsMenuNothingSaved() {
        val vm = newVm()
        show(Color.Black) { com.fluxtv.app.ui.admin.AdminScreen(settingsState(com.fluxtv.app.data.settings.FluxSettings()), vm) {} }
        // With no playlist, Settings opens on Playlists; Back: the menu (as the Tizen journey, B02 and B03).
        capture("android-R15-playlists-first")
        key(BACK)
        capture("android-A09-settings-menu")
        // Updates (the fifth part).
        keys(DOWN, 4)
        key(OK)
        capture("android-A09-updates")
    }

    @Test fun pinGate() {
        val vm = newVm()
        show(Color.Black) { com.fluxtv.app.ui.admin.AdminScreen(settingsState(com.fluxtv.app.data.settings.FluxSettings(adminPin = "1234")), vm) {} }
        compose.onNode(androidx.compose.ui.test.hasSetTextAction()).performTextInput("1111")
        advance(200)
        compose.onNode(androidx.compose.ui.test.hasSetTextAction()).performImeAction()
        advance(400)
        capture("android-R14-pin-incorrect")
    }

    @Test fun channelsAndFavorites() {
        val vm = newVm()
        show(Color.Black) { com.fluxtv.app.ui.admin.AdminScreen(settingsState(linksSettings(favoritesOnly = true), m3u), vm) {} }
        key(DOWN)
        key(OK, 600)
        capture("android-R16-channels-favorites")
    }

    /**
     * Preferences asks the app for its Shizuku helper (in the play build, never running: nothing to
     * show). The app's own Application also starts its background work, which needs WorkManager, so
     * the screen is given an Application that holds only that helper.
     */
    @Composable
    private fun WithShizukuHelper(container: com.fluxtv.app.AppContainer, content: @Composable () -> Unit) {
        val activity = androidx.compose.ui.platform.LocalContext.current
        val helperApp = remember {
            com.fluxtv.app.FluxTvApplication().also { fake ->
                val attach = android.content.ContextWrapper::class.java.getDeclaredMethod("attachBaseContext", android.content.Context::class.java)
                attach.isAccessible = true
                attach.invoke(fake, app)
                val field = com.fluxtv.app.FluxTvApplication::class.java.getDeclaredField("shizukuWake")
                field.isAccessible = true
                field.set(fake, com.fluxtv.app.ShizukuWake(app, container))
            }
        }
        val context = remember { object : android.content.ContextWrapper(activity) { override fun getApplicationContext() = helperApp } }
        androidx.compose.runtime.CompositionLocalProvider(androidx.compose.ui.platform.LocalContext provides context) { content() }
    }

    @Test fun preferences() {
        // A TV set up for Start with the TV: its "Display over other apps" granted.
        org.robolectric.shadows.ShadowSettings.setCanDrawOverlays(true)
        val container = com.fluxtv.app.AppContainer(app)
        val vm = com.fluxtv.app.ui.AppViewModel(app, container)
        // At Large, as the Tizen journey after ▶ on Text size on TV (D07).
        show(Color.Black) { WithShizukuHelper(container) { com.fluxtv.app.ui.admin.AdminScreen(settingsState(linksSettings(textSize = 125), m3u), vm) {} } }
        keys(DOWN, 2)
        key(OK, 600)
        capture("android-R17-preferences-text-size")
        // Text size, What is on, Tidy capitals, Even volume, Maximum quality, Match refresh rate: Start with the TV.
        keys(DOWN, 6)
        advance(400)
        capture("android-R17-start-with-tv")
        key(DOWN)
        key(OK, 600)
        key(android.view.KeyEvent.KEYCODE_7, 600)
        capture("android-R17-start-channel")
    }

    @Test fun diagnostics() {
        val vm = newVm()
        show(Color.Black) {
            com.fluxtv.app.ui.admin.AdminScreen(settingsState(linksSettings(), m3u).copy(currentChannel = m3u[0]), vm) {}
        }
        keys(DOWN, 3)
        key(OK, 600)
        capture("android-R18-diagnostics")
    }

    @Test fun quickSetup() {
        val vm = newVm()
        var state by androidx.compose.runtime.mutableStateOf(
            com.fluxtv.app.ui.UiState(mode = com.fluxtv.app.ui.AppMode.WELCOME, settings = com.fluxtv.app.data.settings.FluxSettings())
        )
        show(Color.Black) { com.fluxtv.app.ui.welcome.WelcomeScreen(state, vm) {} }
        capture("android-R02-start")
        // Use the remote instead: CHOOSE, the login card first (D12).
        key(OK, 600)
        capture("android-R02-choose")
        key(OK, 600)
        capture("android-R02-sign-in")
        key(BACK, 600)
        key(RIGHT)
        key(OK, 600)
        compose.onNode(androidx.compose.ui.test.hasSetTextAction()).performTextInput("127.0.0.1:18791/journeys.m3u")
        advance(200)
        // Add the link: checked at once (Loading), then not added; the page again, on Add the link (D14).
        state = state.copy(addStatus = com.fluxtv.app.setup.AddStatus.Checking, loadProgress = com.fluxtv.app.data.remote.LoadStep.Connecting)
        advance(600)
        capture("android-R03-loading")
        state = state.copy(
            addStatus = com.fluxtv.app.setup.AddStatus.Failed(com.fluxtv.app.ui.linkProblem("127.0.0.1:18791/journeys.m3u", "url", false)!!),
            loadProgress = null
        )
        advance(600)
        capture("android-R05-not-added")
        // A link that works: All set, TV in 5 s (D16).
        state = state.copy(addStatus = com.fluxtv.app.setup.AddStatus.Added("p1", "127.0.0.1", 12, inUse = true))
        advance(300)
        capture("android-R04-all-set")
    }

    @Test fun banner() = shoot("android-R06-banner-now-next") {
        ChannelInfoBanner(panel[0], guide)
        TopRightOverlay(clock = true, connection = null)
    }
    @Test fun bannerNoGuide() = shoot("android-R06-banner") {
        ChannelInfoBanner(m3u[0], Guide.EMPTY)
    }
    @Test fun numberEntry() = shoot("android-R09-number-entry") { NumberEntryOverlay("12", m3u[11]) }
    @Test fun noChannel() = shoot("android-R09-no-channel") { NumberEntryOverlay("99", null) }
    @Test fun holdOk() = shoot("android-R10-hold-ok") { HoldForSettingsHint(mutableStateOf<Float?>(0.5f)) }
    @Test fun transient() = shoot("android-R11-transient") { TransientMessage("No channel 99") }
    @Test fun reconnecting() = shoot("android-R07-reconnecting") { ReconnectingScreen(m3u[0], PlaybackProblem.CONNECTION) }
    @Test fun noNetwork() = shoot("android-R07-no-network") { ReconnectingScreen(m3u[0], PlaybackProblem.NO_NETWORK) }
    @Test fun playlists() = shoot("android-R20-playlists") {
        PlaylistChooser(
            playlists = listOf(SavedPlaylist("p1", "127.0.0.1", "http://127.0.0.1/list.m3u"), SavedPlaylist("p2", "127.0.0.1 (2)", "http://127.0.0.1/panel", type = "xtream")),
            activeId = "p1", switch = null, onPick = {}, onClose = {}
        )
    }
}
