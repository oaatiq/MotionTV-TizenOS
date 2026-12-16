package com.fluxtv.app.render

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.junit4.createAndroidComposeRule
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
 * Tizen journeys (dev/journeys.js). Copied into a scratch clone of FluxTV only, never committed
 * there (MotionTV-TizenOS: tools/android-references/README.md).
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
        compose.mainClock.autoAdvance = false
        // The zone of the Tizen journeys' clock (an hour ahead of UTC), so that times are as wide.
        java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone("GMT+01:00"))
        // A TV is worked by keys, not touch: clickables take the focus only out of touch mode.
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        compose.setContent {
            val inputMode = androidx.compose.ui.platform.LocalInputModeManager.current
            androidx.compose.runtime.SideEffect {
                @OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
                inputMode.requestInputMode(androidx.compose.ui.input.InputMode.Keyboard)
            }
            FluxTheme {
                // The picture behind the overlays: white, as the journeys' (their video has no picture).
                Box(Modifier.fillMaxSize().background(Color.White)) { content() }
            }
        }
        var left = ms
        while (left > 0) {
            compose.mainClock.advanceTimeBy(50)
            left -= 50
        }
        compose.waitForIdle()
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
