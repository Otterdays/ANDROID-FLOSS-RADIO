package com.flossradio.player

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

/**
 * Port of floss_radio.Visualizer: 28 log-spaced bars from the player's decoded audio.
 *
 * The audio thread writes [target]; the UI smooths it at frame rate (rise fast, fall slow)
 * and applies the same slow auto-gain the Python version used.
 */
class SpectrumTap {
    @Volatile
    var target: FloatArray = FloatArray(BARS)

    @Volatile
    var active: Boolean = false

    private var peak = 1e-3f

    val processor: AudioProcessor = SpectrumProcessor(this)

    fun publish(bands: FloatArray) {
        var maxBand = 0f
        for (b in bands) if (b > maxBand) maxBand = b
        peak = maxOf(peak * 0.995f, maxBand, 1e-3f)
        target = FloatArray(bands.size) { bands[it] / peak }
        active = true
    }

    fun stop() {
        active = false
        target = FloatArray(BARS)
    }

    companion object {
        const val BARS = 28
    }
}

/** Passes PCM through untouched while computing a spectrum of the last 2048 samples. */
@UnstableApi
class SpectrumProcessor(private val tap: SpectrumTap) : BaseAudioProcessor() {

    private var channels = 2
    private var sampleRate = 44100
    private var encoding = C.ENCODING_PCM_16BIT
    private var samples = FloatArray(FFT_SIZE)
    private var sampleCount = 0

    override fun onConfigure(inputAudioFormat: AudioFormat): AudioFormat {
        channels = inputAudioFormat.channelCount.coerceAtLeast(1)
        sampleRate = inputAudioFormat.sampleRate.coerceAtLeast(8000)
        encoding = inputAudioFormat.encoding
        samples = FloatArray(FFT_SIZE)
        sampleCount = 0
        return inputAudioFormat
    }

    override fun queueInput(inputBuffer: ByteBuffer) {
        val remaining = inputBuffer.remaining()
        val analysis = inputBuffer.duplicate()
        val output = replaceOutputBuffer(remaining)
        output.put(inputBuffer)
        output.flip()
        analyze(analysis)
    }

    override fun onQueueEndOfStream() {
        tap.stop()
    }

    override fun onFlush() {
        tap.stop()
    }

    override fun onReset() {
        tap.stop()
    }

    private fun analyze(buffer: ByteBuffer) {
        buffer.order(ByteOrder.nativeOrder())
        when (encoding) {
            C.ENCODING_PCM_16BIT -> {
                val shorts = buffer.asShortBuffer()
                while (shorts.remaining() >= channels) {
                    var sum = 0f
                    for (c in 0 until channels) sum += shorts.get() / 32768f
                    push(sum / channels)
                }
            }

            C.ENCODING_PCM_FLOAT -> {
                val floats = buffer.asFloatBuffer()
                while (floats.remaining() >= channels) {
                    var sum = 0f
                    for (c in 0 until channels) sum += floats.get()
                    push(sum / channels)
                }
            }

            C.ENCODING_PCM_8BIT -> {
                while (buffer.remaining() >= channels) {
                    var sum = 0f
                    for (c in 0 until channels) sum += (buffer.get().toInt() and 0xFF) / 128f - 1f
                    push(sum / channels)
                }
            }
        }
    }

    private fun push(sample: Float) {
        samples[sampleCount++] = sample
        if (sampleCount == FFT_SIZE) {
            sampleCount = 0
            tap.publish(spectrum(samples, sampleRate))
        }
    }

    companion object {
        private const val FFT_SIZE = 2048

        /** Mean magnitude per log-spaced band from 40 Hz to 12 kHz, then log1p. */
        private fun spectrum(input: FloatArray, sampleRate: Int): FloatArray {
            val bars = FloatArray(SpectrumTap.BARS)
            val top = min(12000.0, sampleRate / 2.0)
            if (top <= 40.0) return bars

            val re = FloatArray(FFT_SIZE)
            val im = FloatArray(FFT_SIZE)
            for (i in 0 until FFT_SIZE) {
                val window = 0.5 - 0.5 * cos(2.0 * PI * i / (FFT_SIZE - 1)) // Hann
                re[i] = (input[i] * window).toFloat()
            }
            fft(re, im)

            val binHz = sampleRate.toDouble() / FFT_SIZE
            for (b in 0 until SpectrumTap.BARS) {
                val from = 40.0 * (top / 40.0).pow(b.toDouble() / SpectrumTap.BARS)
                val to = 40.0 * (top / 40.0).pow((b + 1).toDouble() / SpectrumTap.BARS)
                val lo = max(1, ceil(from / binHz).toInt())
                val hi = min(FFT_SIZE / 2 - 1, floor(to / binHz).toInt())
                var sum = 0.0
                var n = 0
                for (k in lo..hi) {
                    sum += hypot(re[k].toDouble(), im[k].toDouble())
                    n++
                }
                val mean = if (n > 0) sum / n else 0.0
                bars[b] = ln(1.0 + mean).toFloat()
            }
            return bars
        }

        /** In-place iterative radix-2 FFT; [re] holds the samples, [im] starts zeroed. */
        private fun fft(re: FloatArray, im: FloatArray) {
            val n = re.size
            var j = 0
            for (i in 1 until n) {
                var bit = n shr 1
                while (j and bit != 0) {
                    j = j xor bit
                    bit = bit shr 1
                }
                j = j or bit
                if (i < j) {
                    var t = re[i]
                    re[i] = re[j]
                    re[j] = t
                    t = im[i]
                    im[i] = im[j]
                    im[j] = t
                }
            }
            var len = 2
            while (len <= n) {
                val angle = -2.0 * PI / len
                val wr = cos(angle).toFloat()
                val wi = sin(angle).toFloat()
                var i = 0
                while (i < n) {
                    var curR = 1f
                    var curI = 0f
                    for (k in 0 until len / 2) {
                        val a = i + k
                        val b = a + len / 2
                        val vr = re[b] * curR - im[b] * curI
                        val vi = re[b] * curI + im[b] * curR
                        re[b] = re[a] - vr
                        im[b] = im[a] - vi
                        re[a] += vr
                        im[a] += vi
                        val nextR = curR * wr - curI * wi
                        curI = curR * wi + curI * wr
                        curR = nextR
                    }
                    i += len
                }
                len = len shl 1
            }
        }
    }
}
