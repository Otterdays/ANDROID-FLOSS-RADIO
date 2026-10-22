package com.flossradio.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.InetAddress
import java.net.URLEncoder
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.round
import kotlin.math.sin
import kotlin.math.sqrt

/** One Radio Browser record. Only the fields the tables use are kept. */
data class StreamRec(
    val uuid: String = "",
    val name: String = "",
    val url: String = "",
    val urlResolved: String = "",
    val homepage: String = "",
    val tags: String = "",
    val codec: String = "",
    val bitrate: Int = 0,
    val state: String = "",
    val country: String = "",
    val lat: Double? = null,
    val lon: Double? = null,
    val votes: Int = 0,
    val geoDistance: Double? = null
) {
    val playUrl: String get() = urlResolved.ifBlank { url }

    fun toJson(): JSONObject = JSONObject().apply {
        put("stationuuid", uuid)
        put("name", name)
        put("url", url)
        put("url_resolved", urlResolved)
        put("homepage", homepage)
        put("tags", tags)
        put("codec", codec)
        put("bitrate", bitrate)
        put("state", state)
        put("countrycode", country)
        put("geo_lat", lat ?: JSONObject.NULL)
        put("geo_long", lon ?: JSONObject.NULL)
        put("votes", votes)
    }

    companion object {
        fun fromJson(o: JSONObject): StreamRec = StreamRec(
            uuid = o.optString("stationuuid"),
            name = o.optString("name"),
            url = o.optString("url"),
            urlResolved = o.optString("url_resolved"),
            homepage = o.optString("homepage"),
            tags = o.optString("tags"),
            codec = o.optString("codec"),
            bitrate = o.optInt("bitrate", 0),
            state = o.optString("state"),
            country = o.optString("countrycode"),
            lat = if (o.isNull("geo_lat")) null else o.optDouble("geo_lat").takeIf { !it.isNaN() },
            lon = if (o.isNull("geo_long")) null else o.optDouble("geo_long").takeIf { !it.isNaN() },
            votes = o.optInt("votes", 0),
            geoDistance = if (o.isNull("geo_distance")) null else o.optDouble("geo_distance").takeIf { !it.isNaN() }
        )
    }
}

data class ZipPlace(val lat: Double, val lon: Double, val city: String, val state: String)

/**
 * Port of radio_core.py.
 *
 * Broadcast AM/FM: FCC public query (transition.fcc.gov). The whole licensed list (~20k) is
 * cached locally for a day and distances are computed here, so any radius works - the FCC
 * query itself refuses anything past 475 km.
 * Internet streams: Radio Browser (radio-browser.info, open source / open data). The full US
 * list is cached locally for a day and matched to the area by coordinates, call sign and city.
 * Zip lookup: zippopotam.us, falling back to OpenStreetMap Nominatim.
 */
class RadioCore(private val store: Store) {

    companion object {
        const val NATIONWIDE = 99999
        const val FCC_MAX_MILES = 295.0
        const val CACHE_MAX_AGE_MS = 24L * 3600 * 1000
        private const val FCC_API = "https://transition.fcc.gov/fcc-bin/"
        private val KEEP_SERVICES = setOf("FM", "FL", "FX", "AM")
        private val RB_FALLBACK = listOf(
            "de1.api.radio-browser.info",
            "de2.api.radio-browser.info",
            "fi1.api.radio-browser.info"
        )
        private val CALL_RE = Regex("\\b[KW][A-Z]{2,3}\\b")

        /** Band filter chips for the Broadcast tab: label -> allowed bands (null = all). */
        val BANDS: List<Pair<String, Set<Band>?>> = listOf(
            "All bands" to null,
            "FM" to setOf(Band.FM),
            "AM" to setOf(Band.AM),
            "Low-power FM" to setOf(Band.LPFM),
            "Translators" to setOf(Band.TRANSLATOR)
        )

        val EXPLORE_ORDER: List<Pair<String, String>> = listOf(
            "Most voted" to "votes",
            "Most played" to "clickcount",
            "Trending" to "clicktrend",
            "Highest bitrate" to "bitrate",
            "Recently updated" to "lastchangetime",
            "Name" to "name"
        )

        fun milesBetween(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
            val p1 = Math.toRadians(lat1)
            val p2 = Math.toRadians(lat2)
            val a = (sin((p2 - p1) / 2).let { it * it } +
                cos(p1) * cos(p2) * sin(Math.toRadians(lon2 - lon1) / 2).let { it * it })
                .coerceIn(0.0, 1.0)
            return 3958.8 * 2 * asin(sqrt(a))
        }

        fun bearing(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
            val p1 = Math.toRadians(lat1)
            val p2 = Math.toRadians(lat2)
            val dl = Math.toRadians(lon2 - lon1)
            val y = sin(dl) * cos(p2)
            val x = cos(p1) * sin(p2) - sin(p1) * cos(p2) * cos(dl)
            return (Math.toDegrees(atan2(y, x)) + 360) % 360
        }

        fun compass(deg: Double): String =
            listOf("N", "NE", "E", "SE", "S", "SW", "W", "NW")[(((deg + 22.5) / 45).toInt()) % 8]

        fun toDms(deg: Double): Triple<Int, Int, Double> {
            val v = abs(deg)
            val d = v.toInt()
            val m = ((v - d) * 60).toInt()
            val s = round(((v - d) * 60 - m) * 60 * 10) / 10
            return Triple(d, m, s)
        }

        private fun num(x: String): Double =
            x.trim().split(Regex("\\s+")).firstOrNull()?.toDoubleOrNull() ?: 0.0

        private fun dms(sign: String, d: String, m: String, sec: String): Double {
            val v = num(d) + num(m) / 60 + num(sec) / 3600
            return if (sign == "S" || sign == "W") -v else v
        }

        private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

        fun radiusText(miles: Int): String =
            if (miles >= NATIONWIDE) "Nationwide" else "%,d mi".format(miles)
    }

    private val fccLock = Mutex()
    private val streamsLock = Mutex()
    private val hostLock = Mutex()
    private var hostsCache: List<String>? = null

    // ---------- zip ----------

    suspend fun zipToLatLon(zip: String): ZipPlace = withContext(Dispatchers.IO) {
        val fromZippopotam = runCatching {
            val o = Http.getJson("https://api.zippopotam.us/us/$zip", timeoutSeconds = 15)
            val p = o.getJSONArray("places").getJSONObject(0)
            ZipPlace(
                lat = p.getString("latitude").toDouble(),
                lon = p.getString("longitude").toDouble(),
                city = "${p.getString("place name")}, ${p.getString("state abbreviation")}",
                state = p.getString("state")
            )
        }.getOrNull()
        if (fromZippopotam != null) return@withContext fromZippopotam

        val q = "postalcode=${enc(zip)}&country=us&format=json&addressdetails=1&limit=1"
        val hits = Http.getJsonArray("https://nominatim.openstreetmap.org/search?$q", timeoutSeconds = 15)
        if (hits.length() == 0) throw IllegalArgumentException("unknown zip $zip")
        val hit = hits.getJSONObject(0)
        val address = hit.optJSONObject("address") ?: JSONObject()
        val city = listOf("city", "town", "village", "county")
            .map { address.optString(it) }
            .firstOrNull { it.isNotBlank() } ?: zip
        ZipPlace(
            lat = hit.getString("lat").toDouble(),
            lon = hit.getString("lon").toDouble(),
            city = "$city, ${address.optString("state")}",
            state = address.optString("state")
        )
    }

    // ---------- FCC ----------

    /** The FCC list has 28+ pipe-separated fields; index positions match radio_core.py. */
    private suspend fun fccBand(band: String, params: Map<String, String>): List<Station> {
        val query = LinkedHashMap(params)
        if (band == "fm") {
            query["freq"] = "0.0"
            query["fre2"] = "107.9"
        }
        val qs = query.entries.joinToString("&") { "${enc(it.key)}=${enc(it.value)}" }
        val text = Http.getText(FCC_API + band + "q?" + qs, userAgent = Http.BROWSER_UA, timeoutSeconds = 180)
        val out = ArrayList<Station>()
        for (line in text.lineSequence()) {
            val f = line.split("|").map { it.trim() }
            if (f.size < 28) continue
            if (f[3] !in KEEP_SERVICES || f[9] != "LIC") continue
            out.add(
                Station(
                    band = Band.of(f[3]),
                    name = f[1],
                    call = f[1],
                    freq = f[2].split(Regex("\\s+")).filter { it.isNotEmpty() }.joinToString(" "),
                    city = "${f[10]}, ${f[11]}",
                    owner = f[27],
                    power = num(f[14]),
                    lat = round(dms(f[19], f[20], f[21], f[22]) * 1e5) / 1e5,
                    lon = round(dms(f[23], f[24], f[25], f[26]) * 1e5) / 1e5
                )
            )
        }
        return out
    }

    private fun dedupe(rows: List<Station>): List<Station> {
        val seen = HashSet<String>()
        val out = ArrayList<Station>(rows.size)
        for (s in rows) {
            // FCC lists day/night/aux records separately
            if (seen.add(s.call + "\u0000" + s.freq)) out.add(s)
        }
        return out
    }

    private fun place(rows: List<Station>, lat: Double, lon: Double, miles: Double): List<Station> =
        rows.mapNotNull { s ->
            val d = milesBetween(lat, lon, s.lat, s.lon)
            if (d > miles) null else {
                val b = bearing(lat, lon, s.lat, s.lon)
                s.copy(miles = round(d * 10) / 10, deg = b, dir = compass(b))
            }
        }.sortedBy { it.miles }

    /** Every licensed AM/FM/LPFM/translator record the FCC lists (incl. border CA/MX), cached a day. */
    suspend fun usBroadcast(refresh: Boolean = false): List<Station> = fccLock.withLock {
        withContext(Dispatchers.IO) {
            val age = store.fccCacheAge()
            if (!refresh && age != null && age < CACHE_MAX_AGE_MS) {
                val cached = Station.listFromJson(store.readText(store.fccCache))
                if (cached.isNotEmpty()) return@withContext cached
            }
            try {
                val listParams = mapOf("list" to "4", "size" to "9")
                val bands = coroutineScope {
                    listOf(
                        async { fccBand("fm", listParams) },
                        async { fccBand("am", listParams) }
                    ).awaitAll()
                }
                val rows = dedupe(bands[0] + bands[1])
                if (rows.size < 1000) throw IllegalStateException("FCC returned an incomplete list")
                store.writeText(store.fccCache, Station.listToJson(rows))
                rows
            } catch (e: Exception) {
                // stale cache beats nothing
                val cached = Station.listFromJson(store.readText(store.fccCache))
                if (cached.isNotEmpty()) cached else throw e
            }
        }
    }

    /** AM + FM licensed broadcast stations within radius - nationwide cache, live query fallback. */
    suspend fun fccStations(lat: Double, lon: Double, miles: Double): List<Station> =
        withContext(Dispatchers.IO) {
            runCatching { place(usBroadcast(), lat, lon, miles) }.getOrNull()?.let { return@withContext it }

            val la = toDms(lat)
            val lo = toDms(lon)
            val params = linkedMapOf(
                "list" to "4",
                "size" to "9",
                "dist" to (kotlin.math.min(miles, FCC_MAX_MILES) * 1.609).toInt().toString(),
                "dlat2" to la.first.toString(),
                "mlat2" to la.second.toString(),
                "slat2" to la.third.toString(),
                "NS" to if (lat >= 0) "N" else "S",
                "dlon2" to lo.first.toString(),
                "mlon2" to lo.second.toString(),
                "slon2" to lo.third.toString(),
                "EW" to if (lon < 0) "W" else "E"
            )
            val bands = coroutineScope {
                listOf(async { fccBand("fm", params) }, async { fccBand("am", params) }).awaitAll()
            }
            place(dedupe(bands[0] + bands[1]), lat, lon, miles)
        }

    // ---------- Radio Browser ----------

    /** Mirror list via DNS, as Radio Browser recommends; shuffled to spread load. */
    private suspend fun hosts(): List<String> {
        hostLock.withLock { hostsCache }?.let { return it }
        val discovered = withContext(Dispatchers.IO) {
            runCatching {
                InetAddress.getAllByName("all.api.radio-browser.info")
                    .mapNotNull { addr ->
                        runCatching { InetAddress.getByAddress(addr.address).canonicalHostName }.getOrNull()
                    }
                    .filter { it.contains("radio-browser") && !it.matches(Regex("^[0-9.]+$")) }
                    .distinct()
                    .shuffled()
            }.getOrDefault(emptyList())
        }
        val list = (discovered + RB_FALLBACK.filter { it !in discovered }).distinct()
        hostLock.withLock { hostsCache = list }
        return list
    }

    private suspend fun rbGetText(path: String, timeoutSeconds: Long = 30): String {
        var last: Exception? = null
        for (host in hosts()) {
            try {
                return Http.getText("https://$host/json/$path", timeoutSeconds = timeoutSeconds)
            } catch (e: Exception) {
                last = e // try the next mirror
            }
        }
        throw last ?: IOException("no Radio Browser mirror reachable")
    }

    private suspend fun rbGetArray(path: String, timeoutSeconds: Long = 30): JSONArray =
        JSONArray(rbGetText(path, timeoutSeconds))

    private suspend fun rbGetList(path: String, timeoutSeconds: Long = 30): List<StreamRec> {
        val arr = rbGetArray(path, timeoutSeconds)
        return (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.let(StreamRec::fromJson) }
    }

    /** Every working US stream on Radio Browser (~7k), cached on disk for a day. */
    suspend fun usStreams(refresh: Boolean = false): List<StreamRec> = streamsLock.withLock {
        withContext(Dispatchers.IO) {
            val age = store.streamCacheAge()
            if (!refresh && age != null && age < CACHE_MAX_AGE_MS) {
                val cached = readStreamCache()
                if (cached.isNotEmpty()) return@withContext cached
            }
            try {
                val data = rbGetList("stations/search?countrycode=US&hidebroken=true&limit=100000", 120)
                val arr = JSONArray()
                data.forEach { arr.put(it.toJson()) }
                store.writeText(store.streamCache, arr.toString())
                data
            } catch (e: Exception) {
                // stale cache beats nothing
                val cached = readStreamCache()
                if (cached.isNotEmpty()) cached else throw e
            }
        }
    }

    private fun readStreamCache(): List<StreamRec> {
        val text = store.readText(store.streamCache) ?: return emptyList()
        return runCatching {
            val arr = JSONArray(text)
            (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.let(StreamRec::fromJson) }
        }.getOrDefault(emptyList())
    }

    private fun freqIn(freq: String, text: String): Boolean {
        val number = freq.trim().split(Regex("\\s+")).firstOrNull() ?: return false
        if (number.isBlank()) return false
        return Regex("(?<![\\d.])" + Regex.escape(number) + "(?![\\d])").containsMatchIn(text)
    }

    private fun rbRow(
        rec: StreamRec,
        miles: Double = 0.0,
        via: String = "",
        home: Pair<Double, Double>? = null
    ): Station {
        var deg = -1.0
        var dir = ""
        val lat = rec.lat
        val lon = rec.lon
        if (lat != null && lon != null && home != null) {
            val b = bearing(home.first, home.second, lat, lon)
            deg = b
            dir = compass(b)
        }
        return Station(
            band = Band.STREAM,
            name = rec.name.trim(),
            url = rec.playUrl,
            miles = miles,
            deg = deg,
            dir = dir,
            via = via,
            codec = rec.codec,
            bitrate = rec.bitrate,
            tags = rec.tags.take(80),
            homepage = rec.homepage,
            uuid = rec.uuid,
            votes = rec.votes,
            state = rec.state,
            lat = lat ?: 0.0,
            lon = lon ?: 0.0
        )
    }

    /**
     * Pick streams for the area. Returns (rows, {call: [rows]}).
     *
     * via = "nearby"  geotagged within radius
     *       <CALL>    name/tags mention a local FCC call sign (confirmed by freq, state or location)
     *       "city"    Radio Browser location names a local city in the same state
     */
    fun matchStreams(
        streams: List<StreamRec>,
        lat: Double,
        lon: Double,
        miles: Double,
        fcc: List<Station>,
        state: String
    ): Pair<List<Station>, Map<String, List<Station>>> {
        val home = lat to lon
        val byCall = HashMap<String, Station>()
        for (s in fcc) byCall.putIfAbsent(s.call.substringBefore("-"), s) // fcc is nearest-first
        val cityMiles = HashMap<String, Double>()
        for (s in fcc) cityMiles.putIfAbsent(s.city.substringBeforeLast(",").lowercase(), s.miles)

        val stateLower = state.lowercase()
        val rows = ArrayList<Station>()
        val perCall = LinkedHashMap<String, MutableList<Station>>()

        for (rec in streams) {
            val geo = if (rec.lat != null && rec.lon != null) milesBetween(lat, lon, rec.lat, rec.lon) else null
            val name = rec.name.uppercase()
            val text = "$name ${rec.tags}".uppercase()
            val rbState = rec.state.lowercase()
            val inState = stateLower.isNotEmpty() && rbState.contains(stateLower)
            var row: Station? = null

            for (match in CALL_RE.findAll(text)) {
                val call = match.value
                val station = byCall[call] ?: continue
                val freqOk = freqIn(station.freq, text)
                // tags are full of words like "west"/"wave"; only trust them with a frequency match
                val callInName = CALL_RE.findAll(name).any { it.value == call }
                if (freqOk || (callInName && (inState || (geo != null && geo <= miles * 2)))) {
                    var built = rbRow(
                        rec,
                        if (geo == null) station.miles else kotlin.math.min(geo, station.miles),
                        station.call,
                        home
                    )
                    if (built.deg < 0 && station.deg >= 0) {
                        // place the stream at its transmitter
                        built = built.copy(lat = station.lat, lon = station.lon, deg = station.deg, dir = station.dir)
                    }
                    row = built
                    perCall.getOrPut(station.call) { mutableListOf() }.add(built)
                    break
                }
            }
            if (row == null && geo != null && geo <= miles) row = rbRow(rec, geo, "nearby", home)
            if (row == null && inState) {
                val placeText = rbState.replace(stateLower, "") // "New York, New York" -> city part only
                val hit = cityMiles.entries.filter { placeText.contains(it.key) }.map { it.value }.minOrNull()
                if (hit != null) row = rbRow(rec, hit, "city", home)
            }
            if (row != null) rows.add(row)
        }

        // same station listed many times
        val seenKeys = HashSet<String>()
        val seenUrls = HashSet<String>()
        val unique = ArrayList<Station>()
        for (r in rows.sortedByDescending { it.votes }) {
            val key = r.name.lowercase() + "\u0000" + r.codec + "\u0000" + r.bitrate
            if (seenKeys.add(key) && seenUrls.add(r.url)) unique.add(r)
        }

        val keep = unique.toHashSet()
        val filtered = perCall.mapValues { (_, v) -> v.filter { it in keep }.sortedByDescending { it.votes } }
            .filterValues { it.isNotEmpty() }
        return unique.sortedBy { it.miles } to filtered
    }

    /** Fallback when the bulk list is unavailable: Radio Browser geo search. */
    suspend fun streamStations(lat: Double, lon: Double, miles: Double): List<Station> = withContext(Dispatchers.IO) {
        val q = "geo_lat=$lat&geo_long=$lon&geo_distance=${(miles * 1609).toInt()}&hidebroken=true&limit=500"
        rbGetList("stations/search?$q").map { rec ->
            rbRow(rec, (rec.geoDistance ?: 0.0) / 1609, "nearby", lat to lon)
        }.sortedBy { it.miles }
    }

    /** Best-voted online stream whose name mentions a broadcast call sign. */
    suspend fun streamForCall(call: String): List<Station> = withContext(Dispatchers.IO) {
        val base = call.substringBefore("-")
        val q = "name=${enc(base)}&countrycode=US&hidebroken=true&order=votes&reverse=true&limit=20"
        val rows = rbGetList("stations/search?$q").map { rbRow(it, via = call) }
        rows.filter { base.lowercase() in it.name.lowercase().replace("-", "") }.ifEmpty { rows }
    }

    /** Worldwide Radio Browser search: free text matches names, tag matches genres. */
    suspend fun explore(
        text: String = "",
        tag: String = "",
        country: String = "",
        order: String = "votes",
        limit: Int = 400
    ): List<Station> = withContext(Dispatchers.IO) {
        val params = linkedMapOf(
            "hidebroken" to "true",
            "order" to order,
            "reverse" to if (order == "name") "false" else "true",
            "limit" to limit.toString()
        )
        if (text.isNotBlank()) params["name"] = text
        if (tag.isNotBlank()) params["tag"] = tag
        if (country.isNotBlank()) params["countrycode"] = country
        val q = params.entries.joinToString("&") { "${enc(it.key)}=${enc(it.value)}" }
        rbGetList("stations/search?$q", 60).map { rbRow(it, via = it.country) }
    }

    /** Tell Radio Browser a station was played (their popularity counter); best effort. */
    suspend fun click(uuid: String) {
        if (uuid.isBlank()) return
        withContext(Dispatchers.IO) {
            runCatching { rbGetText("url/$uuid", 10) }
        }
    }

    /** Simple tag histogram for the genre picker. */
    fun genreCounts(rows: List<Station>, max: Int = 30): List<Pair<String, Int>> {
        val counts = HashMap<String, Int>()
        for (r in rows) {
            for (raw in r.tags.split(",")) {
                val tag = raw.trim().lowercase()
                if (tag.length > 1) counts[tag] = (counts[tag] ?: 0) + 1
            }
        }
        return counts.entries.sortedByDescending { it.value }.take(max).map { it.key to it.value }
    }

    /** Rough stream size label used by the recorder UI. */
    fun sizeText(bytes: Long): String =
        if (bytes >= 1_000_000) "%.1f MB".format(bytes / 1e6) else "${bytes / 1024} KB"
}
