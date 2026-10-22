package com.flossradio.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import okhttp3.Call
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Dump a live stream's bytes to disk on a background coroutine (radio_core.Recorder).
 * Playlist/HLS streams can't be captured raw, exactly like the original.
 */
class Recorder(
    private val url: String,
    folder: File,
    name: String,
    codec: String,
    scope: CoroutineScope
) {
    val file: File
    val startedAt: Long = System.currentTimeMillis()

    @Volatile
    var bytes: Long = 0L
        private set

    @Volatile
    var error: String? = null
        private set

    @Volatile
    var running: Boolean = true
        private set

    private var call: Call? = null

    init {
        folder.mkdirs()
        val safe = name.replace(Regex("[<>:\"/\\\\|?*]+"), " ").trim().take(80).ifEmpty { "stream" }
        val stamp = SimpleDateFormat("yyyy-MM-dd HHmmss", Locale.US).format(Date())
        file = File(folder, "$safe $stamp" + extensionFor(codec))
        scope.launch(Dispatchers.IO) { run() }
    }

    private fun run() {
        try {
            val request = Request.Builder().url(url).header("User-Agent", Http.UA).build()
            val active = Http.client(30).newCall(request)
            call = active
            active.execute().use { response ->
                if (!response.isSuccessful) throw IOException("HTTP ${response.code}")
                val contentType = response.header("Content-Type")?.lowercase(Locale.US) ?: ""
                if (contentType.contains("mpegurl") || contentType.contains("scpls") ||
                    contentType.contains("x-mpegurl")
                ) {
                    throw IOException("this is a playlist/HLS stream; it can't be recorded raw")
                }
                val body = response.body ?: throw IOException("empty response")
                file.outputStream().buffered().use { out ->
                    val input = body.byteStream()
                    val buffer = ByteArray(16 * 1024)
                    while (running) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        out.write(buffer, 0, read)
                        bytes += read
                    }
                }
            }
        } catch (e: Exception) {
            if (running) error = e.message ?: e.javaClass.simpleName
        } finally {
            running = false
            call = null
        }
    }

    fun stop() {
        running = false
        runCatching { call?.cancel() }
    }

    private fun extensionFor(codec: String): String = when (codec.uppercase(Locale.US)) {
        "MP3" -> ".mp3"
        "AAC", "AAC+" -> ".aac"
        "OGG" -> ".ogg"
        "OPUS" -> ".opus"
        "FLAC" -> ".flac"
        else -> ".mp3"
    }
}
