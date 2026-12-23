package com.flossradio.ui

import android.app.Application
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.FileProvider
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.flossradio.FlossApp
import com.flossradio.data.Band
import com.flossradio.data.Config
import com.flossradio.data.HistoryEntry
import com.flossradio.data.RadioCore
import com.flossradio.data.Recorder
import com.flossradio.data.Station
import com.flossradio.player.PlaybackService
import com.flossradio.player.PlayerSnapshot
import com.flossradio.player.SpectrumTap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.random.Random

private const val TAB_BROADCAST = 0
private const val TAB_STREAMS = 1
private const val TAB_MAP = 2
private const val TAB_EXPLORE = 3
private const val TAB_FAVORITES = 4
private const val TAB_RECENT = 5
private const val TAB_RECORDINGS = 6

/** UI state + all actions of the ported floss_radio.Main window. */
class RadioViewModel(app: Application) : AndroidViewModel(app) {

    companion object {
        const val HISTORY_MAX = 400
        const val DEFAULT_ZIP = "10001"
        const val DEFAULT_RADIUS = 100
        const val NATION = RadioCore.NATIONWIDE

        val RADII = listOf(10, 25, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 1500, 2500, NATION)
        val GENRES = listOf(
            "jazz", "classical", "rock", "hip hop", "country", "news", "talk", "blues", "reggae",
            "electronic", "ambient", "lofi", "metal", "oldies", "80s", "latin", "soul", "christian",
            "college radio", "public radio"
        )
        val CHIPS = listOf(
            "jazz", "classical", "lofi", "ambient", "hip hop", "metal", "80s", "reggae", "blues",
            "news", "electronic"
        )
        val COUNTRIES = listOf(
            "Anywhere" to "", "United States" to "US", "Canada" to "CA", "United Kingdom" to "GB",
            "Ireland" to "IE", "Mexico" to "MX", "Brazil" to "BR", "Argentina" to "AR", "France" to "FR",
            "Germany" to "DE", "Netherlands" to "NL", "Spain" to "ES", "Italy" to "IT", "Greece" to "GR",
            "Japan" to "JP", "South Korea" to "KR", "India" to "IN", "Australia" to "AU",
            "New Zealand" to "NZ", "Jamaica" to "JM", "Nigeria" to "NG", "South Africa" to "ZA"
        )
        val SLEEP_MINUTES = listOf(15, 30, 45, 60, 90, 120)
        val SORTS = listOf("Distance", "Name", "Votes", "Bitrate")
    }

    private val floss = app as FlossApp
    private val store = floss.store
    private val core = floss.core
    private val player = floss.player
    private val context = app.applicationContext
    private val cfg: Config = store.loadConfig()

    // ---------- header / search state ----------
    var zip by mutableStateOf(cfg.zip)
        private set
    var radius by mutableStateOf(cfg.radius)
        private set
    var place by mutableStateOf("")
        private set
    var status by mutableStateOf("Enter a zip code and press Search.")
        private set
    var searching by mutableStateOf(false)
        private set
    var dbBusy by mutableStateOf(false)
        private set
    var tab by mutableStateOf(cfg.tab.coerceIn(0, TAB_RECORDINGS))
        private set

    // ---------- rows ----------
    var fcc by mutableStateOf<List<Station>>(emptyList())
        private set
    var streams by mutableStateOf<List<Station>>(emptyList())
        private set
    var exploreRows by mutableStateOf<List<Station>>(emptyList())
        private set
    var perCall by mutableStateOf<Map<String, List<Station>>>(emptyMap())
        private set
    var searchedRadius by mutableStateOf(cfg.radius)
        private set

    val favorites = mutableStateListOf<Station>().apply { addAll(cfg.favorites) }
    val history = mutableStateListOf<HistoryEntry>().apply { addAll(cfg.history.takeLast(HISTORY_MAX)) }

    // ---------- filtering ----------
    var filter by mutableStateOf("")
        private set
    var bandFilter by mutableStateOf(RadioCore.BANDS.first().first)
        private set
    var genre by mutableStateOf("")
        private set
    var genres by mutableStateOf<List<Pair<String, Int>>>(emptyList())
        private set
    var sortMode by mutableStateOf(SORTS.first())
        private set

    // ---------- explore form ----------
    var exploreText by mutableStateOf("")
        private set
    var exploreTag by mutableStateOf("Any genre")
        private set
    var exploreCountry by mutableStateOf("")
        private set
    var exploreOrder by mutableStateOf(RadioCore.EXPLORE_ORDER.first().first)
        private set
    var exploring by mutableStateOf(false)
        private set

    // ---------- player ----------
    var now by mutableStateOf<Station?>(null)
        private set
    var nowLabel by mutableStateOf("Nothing playing")
        private set
    var nowSub by mutableStateOf("Tap a station to listen")
        private set
    var song by mutableStateOf("")
        private set
    var isPlaying by mutableStateOf(false)
        private set
    var volume by mutableStateOf(cfg.volume)
        private set
    var muted by mutableStateOf(false)
        private set

    // ---------- recording ----------
    var recording by mutableStateOf<Recorder?>(null)
        private set
    var recBytes by mutableStateOf(0L)
        private set
    var recElapsed by mutableStateOf(0)
        private set
    var recordings by mutableStateOf<List<File>>(emptyList())
        private set

    // ---------- sleep timer / alarm ----------
    var sleepEndsAt by mutableStateOf(0L)
        private set
    var sleepLeft by mutableStateOf("")
        private set
    private var fadeStart by mutableStateOf(0L)
    var alarmOn by mutableStateOf(cfg.alarm.on)
        private set
    var alarmTime by mutableStateOf(cfg.alarm.time)
        private set
    var alarmStation by mutableStateOf(cfg.alarm.station)
        private set
    private var alarmFired = ""

    // ---------- dialogs / one-shot UI ----------
    var chooser by mutableStateOf<Pair<Station, List<Station>>?>(null)
        private set
    var askWebSearch by mutableStateOf<Station?>(null)
        private set
    var showAlarmDialog by mutableStateOf(false)
        private set
    var showRadiusDialog by mutableStateOf(false)
        private set
    var showClearHistory by mutableStateOf(false)
        private set
    var mapFocus by mutableStateOf<Station?>(null)
        private set
    var mapVersion by mutableStateOf(0)
        private set

    // ---------- derived lists ----------
    private fun words(): List<String> =
        filter.lowercase().split(Regex("\\s+")).filter { it.isNotBlank() }

    private fun haystack(s: Station): String = buildString {
        append(s.name).append(' ').append(s.call).append(' ').append(s.freq).append(' ')
        append(s.city).append(' ').append(s.owner).append(' ').append(s.codec).append(' ')
        append(s.tags).append(' ').append(s.via).append(' ').append(s.dir).append(' ')
        append(s.state).append(' ').append(s.homepage).append(' ').append(s.url).append(' ')
        append(s.band.label).append(' ').append(s.miles).append(' ').append(s.votes).append(' ')
        append(s.bitrate).append(' ').append(s.power)
    }.lowercase()

    private fun matches(s: Station, query: List<String>, types: Set<Band>?, tag: String): Boolean {
        if (types != null && s.band !in types) return false
        if (tag.isNotEmpty() && !s.tags.lowercase().contains(tag)) return false
        if (query.isEmpty()) return true
        val hay = haystack(s)
        return query.all { hay.contains(it) }
    }

    private fun sorted(rows: List<Station>, streamTable: Boolean): List<Station> = when (sortMode) {
        "Name" -> rows.sortedBy { it.name.lowercase() }
        "Votes" -> if (streamTable) rows.sortedByDescending { it.votes } else rows.sortedBy { it.miles }
        "Bitrate" -> if (streamTable) rows.sortedByDescending { it.bitrate } else rows.sortedBy { it.miles }
        else -> rows.sortedBy { it.miles }
    }

    val visibleBroadcast: List<Station> by derivedStateOf {
        val types = RadioCore.BANDS.firstOrNull { it.first == bandFilter }?.second
        val query = words()
        sorted(fcc.filter { matches(it, query, types, "") }, false)
    }

    val visibleStreams: List<Station> by derivedStateOf {
        val query = words()
        sorted(streams.filter { matches(it, query, null, genre) }, true)
    }

    val visibleFavorites: List<Station> by derivedStateOf {
        val query = words()
        favorites.filter { matches(it, query, null, "") }
    }

    val visibleExplore: List<Station> by derivedStateOf {
        val query = words()
        exploreRows.filter { matches(it, query, null, "") }
    }

    val subtitle: String
        get() {
            if (place.isBlank()) return "Local broadcast & open internet radio"
            val r = if (searchedRadius >= NATION) RadioCore.radiusText(searchedRadius) else RadioCore.radiusText(searchedRadius) + " radius"
            return "$place · $r"
        }

    /** PCM spectrum tap exposed for the visualizer. */
    val spectrum: SpectrumTap get() = player.tap

    val recordingsDir: String get() = store.recordingsDir.absolutePath

    val genreOptions: List<String>
        get() = listOf("All genres") + genres.map { "${it.first}  (${it.second})" }

    val tabTitles: List<String>
        get() = listOf(
            "Broadcast  ${visibleBroadcast.size}",
            "Streams  ${visibleStreams.size}",
            "Map",
            "Explore  ${visibleExplore.size}",
            "Favorites  ${visibleFavorites.size}",
            "Recent  ${history.size}",
            "Recordings  ${recordings.size}"
        )

    init {
        player.setVolume(cfg.volume / 100f)
        viewModelScope.launch {
            player.state.collect { onPlayerState(it) }
        }
        viewModelScope.launch {
            while (isActive) {
                delay(1000)
                tick()
            }
        }
        refreshRecordings()
        warmCache()
        viewModelScope.launch {
            delay(250)
            search() // auto-search the saved/default zip, like the desktop app
        }
    }

    // ---------- persistence ----------

    private fun saveCfg() {
        cfg.zip = zip
        cfg.radius = radius
        cfg.volume = volume
        cfg.tab = tab
        cfg.alarm = com.flossradio.data.Alarm(alarmOn, alarmTime, alarmStation)
        cfg.favorites.clear()
        cfg.favorites.addAll(favorites)
        cfg.history.clear()
        cfg.history.addAll(history)
        // Serialize now, write off the main thread so the UI never waits on disk.
        val json = cfg.toJson().toString()
        floss.appScope.launch { store.saveConfigJson(json) }
    }

    // ---------- header ----------

    fun onZipChange(value: String) {
        zip = value.filter { it.isDigit() }.take(5)
    }

    fun setRadiusFromText(text: String) {
        if (text == "Custom…") {
            showRadiusDialog = true
            return
        }
        radius = parseRadius(text)
    }

    fun chooseRadius(miles: Int) {
        radius = miles.coerceIn(1, NATION)
        showRadiusDialog = false
    }

    fun dismissRadiusDialog() {
        showRadiusDialog = false
    }

    private fun parseRadius(text: String): Int {
        val t = text.trim().lowercase().replace(",", "")
        if (t.startsWith("nation") || t in setOf("all", "us", "usa", "*")) return NATION
        val digits = Regex("\\d+").find(t)?.value?.toIntOrNull() ?: return DEFAULT_RADIUS
        return digits.coerceIn(1, NATION)
    }

    val radiusOptions: List<String>
        get() = RADII.map { RadioCore.radiusText(it) }.filter { it != "Nationwide" } + "Nationwide" + "Custom…"

    fun search() {
        val z = zip.trim()
        if (z.length != 5 || !z.all { it.isDigit() }) {
            status = "Enter a 5-digit US zip code."
            return
        }
        if (searching) return
        val miles = radius
        val first = store.fccCacheAge() == null
        searching = true
        status = "Searching ${RadioCore.radiusText(miles).lowercase()} around $z…" +
            if (first) "  (first run: downloading the FCC station list)" else ""

        viewModelScope.launch {
            val result = withContext(Dispatchers.IO) { runSearch(z, miles.toDouble()) }
            place = result.place
            perCall = result.perCall
            searchedRadius = miles
            fcc = result.fcc.map { it.copy(online = result.perCall[it.call]?.size ?: 0) }
            streams = result.streams
            genres = core.genreCounts(result.streams)
            searching = false
            val linked = fcc.count { it.online > 0 }
            val far = fcc.maxOfOrNull { it.miles } ?: 0.0
            var msg = "%,d broadcast stations (%,d streamable, farthest %,d mi) · %,d internet streams"
                .format(fcc.size, linked, far.toLong(), streams.size)
            if (result.errors.isNotEmpty()) msg += "   ⚠ " + result.errors.joinToString("; ")
            status = msg
            mapVersion++
            saveCfg()
        }
    }

    private class SearchResult(
        val place: String,
        val fcc: List<Station>,
        val streams: List<Station>,
        val perCall: Map<String, List<Station>>,
        val errors: List<String>
    )

    private suspend fun runSearch(zip: String, miles: Double): SearchResult {
        val errors = ArrayList<String>()
        val zipPlace = runCatching { core.zipToLatLon(zip) }.getOrElse {
            return SearchResult(zip, emptyList(), emptyList(), emptyMap(), listOf("Zip lookup failed: ${it.message}"))
        }

        var fccRows: List<Station> = emptyList()
        var streamRows: List<Station> = emptyList()
        var perCallRows: Map<String, List<Station>> = emptyMap()

        val fccResult = withContext(Dispatchers.IO) { runCatching { core.fccStations(zipPlace.lat, zipPlace.lon, miles) } }
        fccResult.exceptionOrNull()?.let { errors.add("FCC: ${it.message}") }
        fccRows = fccResult.getOrDefault(emptyList())

        val streamsResult = withContext(Dispatchers.IO) { runCatching { core.usStreams(false) } }
        val allStreams = streamsResult.getOrNull()
        if (allStreams == null) {
            errors.add("Streams: ${streamsResult.exceptionOrNull()?.message}")
        } else {
            val matched = runCatching { core.matchStreams(allStreams, zipPlace.lat, zipPlace.lon, miles, fccRows, zipPlace.state) }
            if (matched.isSuccess) {
                streamRows = matched.getOrThrow().first
                perCallRows = matched.getOrThrow().second
            } else {
                val fallback = runCatching { core.streamStations(zipPlace.lat, zipPlace.lon, miles) }
                fallback.onFailure { errors.add("Streams: ${it.message}") }
                streamRows = fallback.getOrDefault(emptyList())
            }
        }
        return SearchResult(zipPlace.city, fccRows, streamRows, perCallRows, errors)
    }

    fun warmCache(force: Boolean = false) {
        val stale = buildList {
            val fccAge = store.fccCacheAge()
            val streamAge = store.streamCacheAge()
            if (force || fccAge == null || fccAge >= RadioCore.CACHE_MAX_AGE_MS) add("fcc")
            if (force || streamAge == null || streamAge >= RadioCore.CACHE_MAX_AGE_MS) add("streams")
        }
        if (stale.isEmpty() || dbBusy) return
        dbBusy = true
        status = "Downloading station data…"

        viewModelScope.launch {
            val messages = ArrayList<String>()
            for (name in stale) {
                val loaded = withContext(Dispatchers.IO) {
                    runCatching {
                        if (name == "fcc") "%,d broadcast stations".format(core.usBroadcast(force).size)
                        else "%,d US streams".format(core.usStreams(force).size)
                    }
                }
                messages.add(loaded.getOrElse { "$name update failed: ${it.message}" })
            }
            dbBusy = false
            status = "Station data updated: " + messages.joinToString(" · ")
        }
    }

    // ---------- filters ----------

    fun onFilterChange(value: String) {
        filter = value
    }

    fun onBandChange(value: String) {
        bandFilter = value
    }

    fun onGenreChange(value: String) {
        genre = if (value == "All genres") "" else value.substringBefore("  (").trim()
    }

    fun onSortChange(value: String) {
        sortMode = value
    }

    fun selectTab(index: Int) {
        tab = index
        saveCfg()
    }

    // ---------- explore ----------

    fun onExploreTextChange(value: String) {
        exploreText = value
    }

    fun onExploreTagChange(value: String) {
        exploreTag = value
    }

    fun onExploreCountryChange(code: String) {
        exploreCountry = code
    }

    fun onExploreOrderChange(value: String) {
        exploreOrder = value
    }

    fun explore(tag: String? = null, order: String? = null) {
        if (tag != null) exploreTag = tag.ifBlank { "Any genre" }
        if (order != null) exploreOrder = order
        tab = TAB_EXPLORE
        if (exploring) return
        exploring = true
        val text = exploreText.trim()
        val tagValue = if (exploreTag.lowercase() in setOf("", "any genre")) "" else exploreTag.trim()
        val orderValue = RadioCore.EXPLORE_ORDER.firstOrNull { it.first == exploreOrder }?.second ?: "votes"
        status = "Exploring Radio Browser…"

        viewModelScope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching { core.explore(text, tagValue, exploreCountry, orderValue) }
            }
            exploring = false
            result.onSuccess { rows ->
                exploreRows = rows
                status = "%,d stations worldwide · tap to play".format(rows.size)
            }
            result.onFailure { status = "Explore failed: ${it.message}" }
        }
    }

    fun quickPick(tag: String) = explore(tag = tag)

    fun trending() = explore(tag = "", order = "Trending")

    fun moreLikeThis(tag: String) = explore(tag = tag)

    // ---------- playback ----------

    private fun onPlayerState(snapshot: PlayerSnapshot) {
        isPlaying = snapshot.isPlaying
        if (now == null) return
        when {
            snapshot.error != null ->
                nowSub = "Can't play here (${snapshot.error}) — try ↗ to open externally"

            now?.local == true ->
                nowSub = if (snapshot.isPlaying) "Local recording" else "Stopped"

            snapshot.song.isNotBlank() && snapshot.song != song -> {
                song = snapshot.song
                nowSub = "♪ ${snapshot.song}"
                logHistory(snapshot.song)
            }

            snapshot.buffering -> nowSub = "Buffering…"
            snapshot.isPlaying -> if (now != null) nowSub = liveSubtitle()
            else -> nowSub = "Stopped"
        }
        if (now != null) PlaybackService.update(context, nowLabel, nowSub)
    }

    private fun liveSubtitle(): String {
        val row = now ?: return "Live"
        val bits = listOfNotNull(
            row.codec.takeIf { it.isNotBlank() },
            if (row.bitrate > 0) "${row.bitrate} kbps" else null,
            row.via.takeIf { it.isNotBlank() && it != "nearby" && it != "city" }
        )
        return if (bits.isEmpty()) "Live" else "Live  ·  " + bits.joinToString("  ·  ")
    }

    fun play(row: Station, label: String? = null) {
        if (row.url.isBlank()) {
            listenBroadcast(row)
            return
        }
        if (recording?.running == true && row.url != now?.url) toggleRecord()
        now = row
        nowLabel = label ?: row.title
        nowSub = "Connecting…"
        song = ""
        player.play(row.url)
        PlaybackService.start(context, nowLabel, nowSub)
        if (!row.local) {
            floss.appScope.launch { core.click(row.uuid) }
            logHistory("▶ Tuned in")
        }
    }

    fun togglePlay() {
        val row = now ?: return
        if (player.state.value.isPlaying) {
            player.stop()
            PlaybackService.stop(context)
        } else {
            player.play(row.url)
        }
    }

    fun stopPlayback() {
        player.stop()
        PlaybackService.stop(context)
    }

    fun onVolumeChange(value: Int) {
        volume = value.coerceIn(0, 100)
        fadeStart = 0
        player.setVolume(volume / 100f)
    }

    fun toggleMute() {
        muted = player.toggleMute()
    }

    fun activate(row: Station) {
        when {
            row.band.isStream -> play(row)
            row.url.isNotBlank() -> play(row)
            else -> listenBroadcast(row)
        }
    }

    fun listenBroadcast(row: Station) {
        val hits = perCall[row.call]
        if (!hits.isNullOrEmpty()) {
            chooseStream(row, hits)
            return
        }
        status = "Looking up an online stream for ${row.call}…"
        viewModelScope.launch {
            val found = withContext(Dispatchers.IO) {
                runCatching { core.streamForCall(row.call) }.getOrDefault(emptyList())
            }
            chooseStream(row, found)
        }
    }

    fun chooseStream(row: Station, hits: List<Station>) {
        val label = "${row.call}  ${row.freq}".trim()
        when {
            hits.isEmpty() -> askWebSearch = row
            hits.size == 1 -> play(hits[0], "$label — ${hits[0].name}")
            else -> chooser = row to hits
        }
    }

    fun dismissChooser() {
        chooser = null
    }

    fun chooseStreamAt(index: Int) {
        val pending = chooser ?: return
        val hits = pending.second
        if (index !in hits.indices) return
        val label = "${pending.first.call}  ${pending.first.freq}".trim()
        chooser = null
        play(hits[index], "$label — ${hits[index].name}")
    }

    fun dismissAskWebSearch() {
        askWebSearch = null
    }

    fun confirmWebSearch() {
        val row = askWebSearch ?: return
        askWebSearch = null
        searchWeb(row)
    }

    fun searchWeb(row: Station) {
        val query = "${row.call} ${row.freq} ${row.city} listen live".trim()
        openUrl("https://duckduckgo.com/?q=" + Uri.encode(query))
    }

    fun openExternal(url: String) {
        if (url.isNotBlank()) openUrl(url)
    }

    fun openUrl(url: String) {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(intent) }
            .onFailure { status = "No app can open that link" }
    }

    fun findOnYouTube(text: String) {
        if (text.isBlank()) return
        openUrl("https://www.youtube.com/results?search_query=" + Uri.encode(text))
    }

    // ---------- favorites ----------

    fun isFavorite(row: Station?): Boolean {
        val key = row?.favKey ?: return false
        return favorites.any { it.favKey == key }
    }

    fun toggleFav(row: Station?) {
        if (row == null) return
        val key = row.favKey
        val index = favorites.indexOfFirst { it.favKey == key }
        val label = row.name.ifBlank { row.call }
        if (index >= 0) {
            favorites.removeAt(index)
            status = "Removed from favorites: $label"
        } else {
            favorites.add(row.copy(online = 0))
            status = "★ Added to favorites: $label"
        }
        saveCfg()
    }

    // ---------- recording ----------

    fun toggleRecord() {
        val active = recording
        if (active != null && active.running) {
            active.stop()
            return
        }
        val row = now ?: return
        if (row.local) return
        val rec = Recorder(row.url, store.recordingsDir, nowLabel, row.codec, floss.appScope)
        recording = rec
        status = "⏺ Recording to ${rec.file.name}"
    }

    private fun recTick() {
        val active = recording ?: return
        if (active.running) {
            recBytes = active.bytes
            recElapsed = ((System.currentTimeMillis() - active.startedAt) / 1000).toInt()
            return
        }
        recording = null
        recBytes = 0
        recElapsed = 0
        if (active.bytes < 32768) {
            active.file.delete()
            status = "Recording failed: ${active.error ?: "no audio received"}"
        } else {
            status = "Saved ${core.sizeText(active.bytes)} recording → ${active.file.name}"
            refreshRecordings()
        }
    }

    fun refreshRecordings() {
        val folder = store.recordingsDir
        recordings = if (folder.exists()) {
            folder.listFiles()
                ?.filter { it.isFile && it.length() > 0 }
                ?.sortedByDescending { it.lastModified() }
                ?: emptyList()
        } else {
            emptyList()
        }
    }

    fun playRecording(file: File) {
        val station = Station(
            band = Band.STREAM,
            name = file.nameWithoutExtension,
            url = Uri.fromFile(file).toString(),
            local = true,
            codec = file.extension.uppercase(Locale.US),
            miles = 0.0
        )
        play(station, file.nameWithoutExtension)
    }

    fun deleteRecording(file: File) {
        file.delete()
        refreshRecordings()
        status = "Deleted ${file.name}"
    }

    // ---------- history ----------

    fun logHistory(song: String) {
        val row = now ?: return
        if (row.local) return
        val entry = HistoryEntry(
            time = SimpleDateFormat("EEE MMM dd  hh:mm a", Locale.US).format(Date()),
            station = nowLabel,
            song = song,
            row = row.copy(online = 0)
        )
        history.add(0, entry)
        while (history.size > HISTORY_MAX) history.removeAt(history.size - 1)
        saveCfg()
    }

    fun replay(entry: HistoryEntry) {
        val row = entry.row ?: return
        if (row.band.isStream) play(row, entry.station) else listenBroadcast(row)
    }

    fun requestClearHistory() {
        showClearHistory = true
    }

    fun dismissClearHistory() {
        showClearHistory = false
    }

    fun clearHistory() {
        history.clear()
        showClearHistory = false
        saveCfg()
    }

    // ---------- sleep timer / alarm ----------

    fun setSleep(minutes: Int) {
        sleepEndsAt = System.currentTimeMillis() + minutes * 60_000L
        status = "⏾ Sleeping in $minutes minutes (fades out over the last 30 s)"
    }

    fun cancelSleep() {
        sleepEndsAt = 0
        sleepLeft = ""
        player.setVolume(volume / 100f)
    }

    private fun sleepTick() {
        if (sleepEndsAt <= 0) return
        val left = sleepEndsAt - System.currentTimeMillis()
        if (left <= 0) {
            player.stop()
            PlaybackService.stop(context)
            cancelSleep()
            status = "⏾ Sleep timer: stopped playback. Good night."
            return
        }
        sleepLeft = fmtMs(left)
        if (left < 30_000) player.setVolume(volume / 100f * (left / 30_000f))
    }

    private fun fadeTick() {
        if (fadeStart <= 0) return
        val progress = ((System.currentTimeMillis() - fadeStart) / 60_000f).coerceIn(0f, 1f)
        player.setVolume(volume / 100f * progress)
        if (progress >= 1f) fadeStart = 0
    }

    fun openAlarmDialog() {
        showAlarmDialog = true
    }

    fun dismissAlarmDialog() {
        showAlarmDialog = false
    }

    fun saveAlarm(on: Boolean, time: String, station: Station?) {
        alarmOn = on && station != null
        alarmTime = time
        alarmStation = station
        showAlarmDialog = false
        saveCfg()
        status = if (alarmOn) "⏰ Alarm set for $time" else "Alarm off"
    }

    private fun alarmTick() {
        if (!alarmOn) return
        val station = alarmStation ?: return
        val calendar = Calendar.getInstance()
        val hhmm = "%02d:%02d".format(calendar.get(Calendar.HOUR_OF_DAY), calendar.get(Calendar.MINUTE))
        if (hhmm != alarmTime) return
        val stamp = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date()) + " " + alarmTime
        if (alarmFired == stamp) return
        alarmFired = stamp
        play(station)
        fadeStart = System.currentTimeMillis()
        player.setVolume(0f)
        status = "⏰ Good morning — ${station.title}"
    }

    private fun tick() {
        recTick()
        sleepTick()
        alarmTick()
        fadeTick()
    }

    fun fmtMs(ms: Long): String {
        val s = (ms / 1000).coerceAtLeast(0)
        return "%d:%02d".format(s / 60, s % 60)
    }

    // ---------- misc ----------

    fun surprise() {
        val rows = when (tab) {
            TAB_BROADCAST -> visibleBroadcast.filter { it.online > 0 }
            TAB_STREAMS -> visibleStreams
            TAB_FAVORITES -> visibleFavorites
            TAB_EXPLORE -> visibleExplore
            TAB_RECENT -> visibleStreams
            else -> visibleStreams
        }
        if (rows.isEmpty()) {
            status = "Nothing to pick from — search first."
            return
        }
        val pick = rows[Random.nextInt(rows.size)]
        status = "🎲 ${pick.title}"
        activate(pick)
    }

    fun showOnMap(row: Station) {
        tab = TAB_MAP
        mapFocus = row
    }

    fun clearMapFocus() {
        mapFocus = null
    }

    fun copyHint() {
        status = "Copied to clipboard"
    }

    override fun onCleared() {
        saveCfg()
        super.onCleared()
    }

    // ---------- CSV export ----------

    fun exportCurrent(): Intent? {
        val rows = when (tab) {
            TAB_BROADCAST -> visibleBroadcast
            TAB_STREAMS -> visibleStreams
            TAB_FAVORITES -> visibleFavorites
            TAB_EXPLORE -> visibleExplore
            else -> visibleStreams
        }
        if (rows.isEmpty()) {
            status = "Nothing to export."
            return null
        }
        val sb = StringBuilder("band,name,call,freq,city,miles,dir,via,codec,bitrate,tags,homepage,url,votes\n")
        rows.forEach { r ->
            sb.append(csv(r.band.label)).append(',')
                .append(csv(r.name)).append(',')
                .append(csv(r.call)).append(',')
                .append(csv(r.freq)).append(',')
                .append(csv(r.city)).append(',')
                .append(csv(r.miles.toString())).append(',')
                .append(csv(r.dir)).append(',')
                .append(csv(r.via)).append(',')
                .append(csv(r.codec)).append(',')
                .append(csv(r.bitrate.toString())).append(',')
                .append(csv(r.tags)).append(',')
                .append(csv(r.homepage)).append(',')
                .append(csv(r.url)).append(',')
                .append(csv(r.votes.toString())).append('\n')
        }
        val name = when (tab) {
            TAB_BROADCAST -> "Broadcast"
            TAB_STREAMS -> "Streams"
            TAB_FAVORITES -> "Favorites"
            TAB_EXPLORE -> "Explore"
            else -> "Stations"
        } + " " + place.ifBlank { zip }
        val intent = writeAndShare(name.replace(",", "") + ".csv", sb.toString())
        if (intent != null) status = "Exported %d rows".format(rows.size)
        return intent
    }

    fun exportHistory(): Intent? {
        if (history.isEmpty()) {
            status = "Nothing to export."
            return null
        }
        val sb = StringBuilder("when,station,song,stream\n")
        history.asReversed().forEach { e ->
            sb.append(csv(e.time)).append(',')
                .append(csv(e.station)).append(',')
                .append(csv(e.song)).append(',')
                .append(csv(e.row?.url ?: "")).append('\n')
        }
        val intent = writeAndShare("FLOSS Radio history.csv", sb.toString())
        if (intent != null) status = "Exported history"
        return intent
    }

    private fun csv(value: String): String =
        if (value.contains(',') || value.contains('"') || value.contains('\n')) {
            "\"" + value.replace("\"", "\"\"") + "\""
        } else {
            value
        }

    private fun writeAndShare(name: String, text: String): Intent? = try {
        val file = File(store.exportsDir, name)
        file.writeText(text)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
        Intent(Intent.ACTION_SEND).apply {
            type = "text/csv"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, name)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
    } catch (e: Exception) {
        status = "Export failed: ${e.message}"
        null
    }
}
