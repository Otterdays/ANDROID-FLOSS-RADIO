package com.flossradio.data

import android.content.Context
import android.os.Environment
import org.json.JSONObject
import java.io.File
import java.io.IOException

/**
 * Disk persistence for config, history, favorites and the two day-long caches
 * (the Python app's %APPDATA%\FLOSS Radio folder). Writes are atomic: tmp file + rename.
 */
class Store(context: Context) {
    private val app = context.applicationContext

    private val dir: File = File(app.filesDir, "floss").apply { mkdirs() }

    val configFile = File(dir, "config.json")
    private val configBackup = File(dir, "config.json.bak")
    val streamCache = File(dir, "us_streams.json")
    val fccCache = File(dir, "us_broadcast.json")

    val recordingsDir: File =
        File(app.getExternalFilesDir(Environment.DIRECTORY_MUSIC) ?: dir, "Radio Recordings")

    val exportsDir: File = File(app.cacheDir, "exports").apply { mkdirs() }

    @Synchronized
    fun loadConfig(): Config {
        for (file in listOf(configFile, configBackup)) {
            val text = readText(file) ?: continue
            val cfg = runCatching { Config.fromJson(JSONObject(text)) }.getOrNull() ?: continue
            return cfg
        }
        return Config()
    }

    @Synchronized
    fun saveConfig(cfg: Config) {
        saveConfigJson(cfg.toJson().toString())
    }

    @Synchronized
    fun saveConfigJson(text: String) {
        // Only back up a file that still parses, so a broken config can't clobber the good one.
        val previous = readText(configFile)
        if (previous != null && runCatching { JSONObject(previous) }.isSuccess) {
            runCatching { configBackup.writeText(previous) }
        }
        writeText(configFile, text)
    }

    fun fccCacheAge(): Long? =
        if (fccCache.exists()) System.currentTimeMillis() - fccCache.lastModified() else null

    fun streamCacheAge(): Long? =
        if (streamCache.exists()) System.currentTimeMillis() - streamCache.lastModified() else null

    fun readText(file: File): String? = try {
        if (file.exists()) file.readText() else null
    } catch (e: IOException) {
        null
    }

    fun writeText(target: File, text: String) {
        try {
            target.parentFile?.mkdirs()
            val tmp = File(target.parentFile, target.name + ".tmp")
            tmp.writeText(text)
            if (!tmp.renameTo(target)) {
                target.writeText(text)
                tmp.delete()
            }
        } catch (e: IOException) {
            // best effort, same as the Python original
        }
    }
}
