package com.flossradio.data

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * Tiny HTTP layer. Radio Browser asks clients to identify themselves; the FCC form 403s a
 * custom user agent, so callers can override it (radio_core.py sent no UA there).
 */
object Http {
    const val UA = "FLOSS-Radio-Android/1.0"
    const val BROWSER_UA = "Mozilla/5.0 (Linux; Android 13) FLOSS-Radio"

    private val base: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .callTimeout(120, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    fun client(timeoutSeconds: Long = 60): OkHttpClient = base.newBuilder()
        .readTimeout(timeoutSeconds, TimeUnit.SECONDS)
        .callTimeout(timeoutSeconds + 30, TimeUnit.SECONDS)
        .build()

    fun getText(url: String, userAgent: String = UA, timeoutSeconds: Long = 60): String {
        val request = Request.Builder()
            .url(url)
            .header("User-Agent", userAgent)
            .header("Accept", "*/*")
            .build()
        client(timeoutSeconds).newCall(request).execute().use { response: Response ->
            if (!response.isSuccessful) throw IOException("HTTP ${response.code} for $url")
            val body = response.body ?: throw IOException("empty response for $url")
            return body.string()
        }
    }

    fun getJson(url: String, userAgent: String = UA, timeoutSeconds: Long = 60): JSONObject =
        JSONObject(getText(url, userAgent, timeoutSeconds))

    fun getJsonArray(url: String, userAgent: String = UA, timeoutSeconds: Long = 60): JSONArray =
        JSONArray(getText(url, userAgent, timeoutSeconds))
}
