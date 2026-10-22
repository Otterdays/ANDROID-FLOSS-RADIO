package com.flossradio.ui

import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.flossradio.player.SpectrumTap
import kotlin.math.max
import kotlin.math.min

/**
 * Low-key spectrum bars. The audio processor publishes smoothed band levels; this applies
 * the Python version's rise/fall envelope at frame rate.
 */
@Composable
fun VisualizerBars(tap: SpectrumTap, modifier: Modifier = Modifier) {
    var level by remember { mutableStateOf(FloatArray(SpectrumTap.BARS)) }

    LaunchedEffect(Unit) {
        while (true) {
            withFrameMillis {
                val target = tap.target
                val active = tap.active
                level = FloatArray(SpectrumTap.BARS) { i ->
                    val cur = level[i]
                    val want = if (active) target.getOrElse(i) { 0f } else 0f
                    if (want > cur) cur + (want - cur) * 0.5f else cur * 0.88f
                }
            }
        }
    }

    val idle = Color(0xFF3C3C55)
    Canvas(modifier) {
        val gap = 2.dp.toPx()
        val barWidth = (size.width - gap * (SpectrumTap.BARS - 1)) / SpectrumTap.BARS
        if (barWidth <= 0f) return@Canvas
        val brush = Brush.verticalGradient(
            0f to Color(0x46BEAAFF),
            1f to Color(0x967C5CFF)
        )
        for (i in 0 until SpectrumTap.BARS) {
            val value = level[i]
            val height = max(2f, min(value, 1f) * (size.height - 2f))
            drawRoundRect(
                brush = if (value > 0.01f) brush else Brush.verticalGradient(listOf(idle, idle)),
                topLeft = Offset(i * (barWidth + gap), size.height - height),
                size = Size(barWidth, height),
                cornerRadius = CornerRadius(1.5.dp.toPx())
            )
        }
    }
}
