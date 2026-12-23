package com.flossradio.data

import org.json.JSONArray
import org.json.JSONObject

/** Broadcast band or an internet stream. Mirrors the FCC service codes used by radio_core.py. */
enum class Band(val label: String, val code: String) {
    FM("FM", "FM"),
    AM("AM", "AM"),
    LPFM("LPFM", "FL"),
    TRANSLATOR("Translator", "FX"),
    STREAM("Stream", "stream");

    val isStream: Boolean get() = this == STREAM

    companion object {
        fun of(code: String): Band = entries.firstOrNull { it.code == code } ?: STREAM
    }
}

fun String.titleCased(): String =
    split(" ").joinToString(" ") { w -> w.lowercase().replaceFirstChar { it.uppercase() } }

/**
 * One row of every table: a licensed AM/FM/LPFM/translator record or a Radio Browser station.
 * Python used plain dicts; a single class keeps favorites, history and CSV export simple.
 * [deg] < 0 means "no bearing known".
 */
data class Station(
    val band: Band,
    val name: String = "",
    val url: String = "",
    val call: String = "",
    val freq: String = "",
    val city: String = "",
    val owner: String = "",
    val power: Double = 0.0,
    val miles: Double = 0.0,
    val deg: Double = -1.0,
    val dir: String = "",
    val via: String = "",
    val codec: String = "",
    val bitrate: Int = 0,
    val tags: String = "",
    val homepage: String = "",
    val uuid: String = "",
    val votes: Int = 0,
    val state: String = "",
    val lat: Double = 0.0,
    val lon: Double = 0.0,
    val online: Int = 0,
    val local: Boolean = false
) {
    /** Streams are keyed by URL, broadcast stations by call sign. */
    val favKey: String get() = if (url.isNotBlank()) url else "fcc:$call"

    val title: String get() = if (band.isStream) name else "$call  $freq"

    val cityTitle: String
        get() {
            val cut = city.lastIndexOf(", ")
            return if (cut > 0) "${city.substring(0, cut).titleCased()}, ${city.substring(cut + 2)}" else city
        }

    fun toJson(): JSONObject = JSONObject().apply {
        put("band", band.code)
        put("name", name)
        put("url", url)
        put("call", call)
        put("freq", freq)
        put("city", city)
        put("owner", owner)
        put("power", power)
        put("miles", miles)
        put("deg", deg)
        put("dir", dir)
        put("via", via)
        put("codec", codec)
        put("bitrate", bitrate)
        put("tags", tags)
        put("homepage", homepage)
        put("uuid", uuid)
        put("votes", votes)
        put("state", state)
        put("lat", lat)
        put("lon", lon)
        put("online", online)
        if (local) put("local", true)
    }

    companion object {
        fun fromJson(o: JSONObject): Station = Station(
            band = Band.of(o.optString("band", "stream")),
            name = o.optString("name"),
            url = o.optString("url"),
            call = o.optString("call"),
            freq = o.optString("freq"),
            city = o.optString("city"),
            owner = o.optString("owner"),
            power = o.optDouble("power", 0.0),
            miles = o.optDouble("miles", 0.0),
            deg = o.optDouble("deg", -1.0),
            dir = o.optString("dir"),
            via = o.optString("via"),
            codec = o.optString("codec"),
            bitrate = o.optInt("bitrate", 0),
            tags = o.optString("tags"),
            homepage = o.optString("homepage"),
            uuid = o.optString("uuid"),
            votes = o.optInt("votes", 0),
            state = o.optString("state"),
            lat = o.optDouble("lat", 0.0),
            lon = o.optDouble("lon", 0.0),
            online = o.optInt("online", 0),
            local = o.optBoolean("local", false)
        )

        fun listToJson(rows: List<Station>): String {
            val arr = JSONArray()
            rows.forEach { arr.put(it.toJson()) }
            return arr.toString()
        }

        fun listFromJson(text: String?): List<Station> {
            if (text.isNullOrBlank()) return emptyList()
            return runCatching {
                val arr = JSONArray(text)
                (0 until arr.length()).mapNotNull { i -> arr.optJSONObject(i)?.let { fromJson(it) } }
            }.getOrDefault(emptyList())
        }
    }
}

/** One line of the "Recent" tab. */
data class HistoryEntry(
    val time: String,
    val station: String,
    val song: String,
    val row: Station? = null
) {
    val tuned: Boolean get() = song.startsWith("▶")

    fun toJson(): JSONObject = JSONObject().apply {
        put("t", time)
        put("station", station)
        put("song", song)
        row?.let { put("row", it.toJson()) }
    }

    companion object {
        fun fromJson(o: JSONObject): HistoryEntry = HistoryEntry(
            time = o.optString("t"),
            station = o.optString("station"),
            song = o.optString("song"),
            row = o.optJSONObject("row")?.let { Station.fromJson(it) }
        )
    }
}

data class Alarm(
    val on: Boolean = false,
    val time: String = "07:00",
    val station: Station? = null
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("on", on)
        put("time", time)
        station?.let { put("station", it.toJson()) }
    }

    companion object {
        fun fromJson(o: JSONObject?): Alarm {
            if (o == null) return Alarm()
            return Alarm(
                on = o.optBoolean("on", false),
                time = o.optString("time", "07:00"),
                station = o.optJSONObject("station")?.let { Station.fromJson(it) }
            )
        }
    }
}

/** Everything that survives an app restart (the Python config.json). */
data class Config(
    var zip: String = "10001",
    var radius: Int = 100,
    var volume: Int = 70,
    var tab: Int = 0,
    var alarm: Alarm = Alarm(),
    val favorites: MutableList<Station> = mutableListOf(),
    val history: MutableList<HistoryEntry> = mutableListOf()
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("zip", zip)
        put("radius", radius)
        put("volume", volume)
        put("tab", tab)
        put("alarm", alarm.toJson())
        put("favorites", JSONArray().apply { favorites.forEach { put(it.toJson()) } })
        put("history", JSONArray().apply { history.forEach { put(it.toJson()) } })
    }

    companion object {
        fun fromJson(o: JSONObject): Config {
            val cfg = Config()
            cfg.zip = o.optString("zip", cfg.zip)
            cfg.radius = o.optInt("radius", cfg.radius)
            cfg.volume = o.optInt("volume", cfg.volume)
            cfg.tab = o.optInt("tab", 0)
            cfg.alarm = Alarm.fromJson(o.optJSONObject("alarm"))
            val favs = o.optJSONArray("favorites")
            if (favs != null) {
                for (i in 0 until favs.length()) favs.optJSONObject(i)?.let { cfg.favorites.add(Station.fromJson(it)) }
            }
            val hist = o.optJSONArray("history")
            if (hist != null) {
                for (i in 0 until hist.length()) hist.optJSONObject(i)?.let { cfg.history.add(HistoryEntry.fromJson(it)) }
            }
            return cfg
        }
    }
}
