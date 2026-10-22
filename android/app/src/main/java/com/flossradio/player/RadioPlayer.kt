package com.flossradio.player

import android.content.Context
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class PlayerSnapshot(
    val isPlaying: Boolean = false,
    val buffering: Boolean = false,
    val song: String = "",
    val error: String? = null
)

/**
 * App-scoped ExoPlayer. Live streams are stopped rather than paused on toggle so resuming
 * always rejoins the live edge; a custom renderers factory taps decoded PCM for [tap].
 */
@UnstableApi
class RadioPlayer(context: Context) {

    private val app = context.applicationContext

    val tap = SpectrumTap()

    private val renderersFactory = object : DefaultRenderersFactory(app) {
        override fun buildAudioSink(
            context: Context,
            enableFloatOutput: Boolean,
            enableAudioTrackPlaybackParams: Boolean
        ): AudioSink = DefaultAudioSink.Builder(context)
            .setAudioProcessorChain(DefaultAudioSink.DefaultAudioProcessorChain(tap.processor))
            .setEnableFloatOutput(enableFloatOutput)
            .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
            .build()
    }

    val player: ExoPlayer = ExoPlayer.Builder(app, renderersFactory).build().apply {
        setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(),
            /* handleAudioFocus = */ true
        )
        setHandleAudioBecomingNoisy(true)
    }

    private val _state = MutableStateFlow(PlayerSnapshot())
    val state: StateFlow<PlayerSnapshot> = _state.asStateFlow()

    var muted: Boolean = false
        private set

    private var lastVolume: Float = 1f

    init {
        player.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) = publish()

            override fun onIsPlayingChanged(isPlaying: Boolean) = publish()

            override fun onPlayerError(error: PlaybackException) {
                tap.stop()
                _state.value = _state.value.copy(
                    isPlaying = false,
                    buffering = false,
                    error = error.errorCodeName
                )
            }

            override fun onMediaMetadataChanged(mediaMetadata: MediaMetadata) {
                val title = mediaMetadata.title?.toString()?.trim(' ', '-') ?: ""
                if (title.isNotEmpty()) _state.value = _state.value.copy(song = title)
            }
        })
    }

    private fun publish() {
        _state.value = _state.value.copy(
            isPlaying = player.isPlaying,
            buffering = player.playbackState == Player.STATE_BUFFERING,
            error = null
        )
    }

    fun play(url: String) {
        if (url.isBlank()) return
        _state.value = PlayerSnapshot(buffering = true)
        player.setMediaItem(MediaItem.fromUri(url))
        player.prepare()
        player.play()
        publish()
    }

    fun pause() {
        player.pause()
        publish()
    }

    fun resume() {
        player.play()
        publish()
    }

    fun stop() {
        player.stop()
        tap.stop()
        publish()
    }

    fun setVolume(value: Float) {
        lastVolume = value.coerceIn(0f, 1f)
        if (!muted) player.volume = lastVolume
    }

    fun toggleMute(): Boolean {
        muted = !muted
        player.volume = if (muted) 0f else lastVolume
        return muted
    }

    fun release() {
        player.release()
    }
}
