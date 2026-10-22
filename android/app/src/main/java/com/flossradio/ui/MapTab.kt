package com.flossradio.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.PointMode
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.flossradio.data.Station
import com.flossradio.ui.theme.Accent
import com.flossradio.ui.theme.CardBg
import com.flossradio.ui.theme.Gold
import com.flossradio.ui.theme.LayerColors
import com.flossradio.ui.theme.Muted
import com.flossradio.ui.theme.TextMain
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

private data class MapPoint(
    val station: Station,
    val layer: String,
    val miles: Float,
    val angle: Double
)

/** Radar map tab: layer toggles plus the azimuthal-equidistant plot. */
@Composable
fun MapTab(vm: RadioViewModel, modifier: Modifier = Modifier) {
    val points = remember(vm.visibleBroadcast, vm.visibleStreams) {
        buildList {
            vm.visibleBroadcast.forEach { if (it.deg >= 0) add(MapPoint(it, it.band.code, it.miles.toFloat(), Math.toRadians(it.deg))) }
            vm.visibleStreams.forEach { if (it.deg >= 0) add(MapPoint(it, "stream", it.miles.toFloat(), Math.toRadians(it.deg))) }
        }
    }

    val radius = remember(vm.searchedRadius, points) {
        if (vm.searchedRadius >= RadioViewModel.NATION && points.isNotEmpty()) {
            val sorted = points.map { it.miles }.sorted()
            sorted[((sorted.size - 1) * 0.97).roundToInt()].coerceAtLeast(5f)
        } else {
            max(vm.searchedRadius.toFloat(), 5f)
        }
    }

    val layers = remember {
        mutableStateMapOf("FM" to true, "AM" to true, "FL" to true, "FX" to false, "stream" to true)
    }
    val counts = remember(points) { points.groupingBy { it.layer }.eachCount() }
    val favKeys = vm.favorites.map { it.favKey }.toSet()

    Column(modifier.fillMaxSize()) {
        Row(
            Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            listOf(
                "FM" to "FM",
                "AM" to "AM",
                "FL" to "Low-power",
                "FX" to "Translators",
                "stream" to "Streams"
            ).forEach { (key, name) ->
                val on = layers[key] == true
                AssistChip(
                    onClick = { layers[key] = !on },
                    label = {
                        Text(
                            "● $name ${counts[key] ?: 0}",
                            fontSize = 11.sp,
                            color = if (on) TextMain else Muted
                        )
                    },
                    modifier = Modifier.padding(vertical = 4.dp)
                )
            }
        }

        RadarMap(
            points = points,
            radius = radius,
            place = vm.place.split(",").firstOrNull()?.trim().orEmpty(),
            layers = layers,
            favKeys = favKeys,
            nowUrl = vm.now?.url,
            resetKey = vm.mapVersion,
            focus = vm.mapFocus,
            onFocusConsumed = vm::clearMapFocus,
            onPlay = { vm.activate(it) },
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        )

        Text(
            "Pinch to zoom · drag to pan · double-tap a dot to play, empty space to recenter",
            color = Muted,
            fontSize = 10.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
        )
    }
}

@Composable
private fun RadarMap(
    points: List<MapPoint>,
    radius: Float,
    place: String,
    layers: Map<String, Boolean>,
    favKeys: Set<String>,
    nowUrl: String?,
    resetKey: Int,
    focus: Station?,
    onFocusConsumed: () -> Unit,
    onPlay: (Station) -> Unit,
    modifier: Modifier = Modifier
) {
    val density = LocalDensity.current
    val padPx = with(density) { 28.dp.toPx() }
    val textMeasurer = rememberTextMeasurer()

    var zoom by remember { mutableStateOf(1f) }
    var pan by remember { mutableStateOf(Offset.Zero) }
    var canvasSize by remember { mutableStateOf(IntSize.Zero) }
    var selected by remember { mutableStateOf<Pair<MapPoint, Offset>?>(null) }

    LaunchedEffect(resetKey) {
        zoom = 1f
        pan = Offset.Zero
        selected = null
    }

    LaunchedEffect(focus, canvasSize, radius) {
        val row = focus ?: return@LaunchedEffect
        if (canvasSize == IntSize.Zero || row.deg < 0) return@LaunchedEffect
        val base = (min(canvasSize.width, canvasSize.height) / 2f - padPx) / radius
        val targetZoom = maxOf(zoom, minOf(radius / max(row.miles.toFloat(), 1f) * 0.3f, 40f), 2f)
        val rad = Math.toRadians(row.deg)
        val x = sin(rad).toFloat() * row.miles.toFloat()
        val y = -cos(rad).toFloat() * row.miles.toFloat()
        zoom = targetZoom
        pan = Offset(-x * base * targetZoom, -y * base * targetZoom)
        selected = points.firstOrNull { it.station.favKey == row.favKey }?.let { it to Offset.Zero }
        onFocusConsumed()
    }

    val layerState = layers.toMap()
    val projected = remember(canvasSize, zoom, pan, points, layerState) {
        if (canvasSize == IntSize.Zero) {
            emptyList()
        } else {
            val center = Offset(canvasSize.width / 2f, canvasSize.height / 2f) + pan
            val scale = ((min(canvasSize.width, canvasSize.height) / 2f - padPx) / radius) * zoom
            points.mapNotNull { point ->
                if (layerState[point.layer] != true) return@mapNotNull null
                val x = center.x + sin(point.angle).toFloat() * point.miles * scale
                val y = center.y - cos(point.angle).toFloat() * point.miles * scale
                if (x < -20f || y < -20f || x > canvasSize.width + 20f || y > canvasSize.height + 20f) null
                else point to Offset(x, y)
            }
        }
    }

    Box(modifier) {
        Canvas(
            Modifier
                .fillMaxSize()
                .background(Color(0xFF13131B))
                .onSizeChanged { canvasSize = it }
                .pointerInput(projected) {
                    detectTapGestures(
                        onTap = { tap ->
                            selected = nearest(projected, tap, with(density) { 24.dp.toPx() })
                        },
                        onDoubleTap = { tap ->
                            val hit = nearest(projected, tap, with(density) { 24.dp.toPx() })
                            if (hit != null) {
                                onPlay(hit.first.station)
                            } else {
                                zoom = 1f
                                pan = Offset.Zero
                            }
                        }
                    )
                }
                .pointerInput(Unit) {
                    detectTransformGestures { centroid, panChange, zoomChange, _ ->
                        val nextZoom = (zoom * zoomChange).coerceIn(0.2f, 400f)
                        val factor = nextZoom / zoom
                        val center = Offset(this.size.width / 2f, this.size.height / 2f)
                        val p = centroid - center
                        // zoom around the pinch centroid, then apply the drag
                        pan = p - (p - (pan + panChange)) * factor
                        zoom = nextZoom
                    }
                }
        ) {
            val center = Offset(size.width / 2f, size.height / 2f) + pan
            val scale = ((min(size.width, size.height) / 2f - padPx) / radius) * zoom

            // range rings
            val viewMiles = (max(size.width, size.height) / 2f + abs(pan.x) + abs(pan.y)) / scale
            val step = niceStep(viewMiles)
            var i = 1
            while (i * step < viewMiles + step) {
                val r = i * step * scale
                drawCircle(Color(0xFF22223A), r, center, style = Stroke(1f))
                drawText(
                    textMeasurer = textMeasurer,
                    text = "%,d mi".format((i * step).toInt()),
                    topLeft = Offset(center.x + r * 0.707f + 4f, center.y - r * 0.707f - 14f),
                    style = TextStyle(color = Color(0xFF4A4A66), fontSize = 9.sp)
                )
                i++
            }
            drawLine(Color(0xFF1C1C2E), Offset(center.x, 0f), Offset(center.x, size.height), 1f)
            drawLine(Color(0xFF1C1C2E), Offset(0f, center.y), Offset(size.width, center.y), 1f)

            // search radius
            drawCircle(
                Accent,
                radius * scale,
                center,
                style = Stroke(
                    width = 1.2.dp.toPx(),
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(10f, 8f))
                )
            )

            // stations
            val dot = when {
                projected.size > 4000 -> 3.2.dp.toPx()
                projected.size > 600 -> 5.dp.toPx()
                else -> 7.dp.toPx()
            }
            val groups = projected.groupBy { it.first.layer }
            for (key in listOf("FX", "FL", "AM", "FM", "stream")) {
                val group = groups[key] ?: continue
                drawPoints(
                    points = group.map { it.second },
                    pointMode = PointMode.Points,
                    color = (LayerColors[key] ?: Accent).copy(alpha = 0.8f),
                    strokeWidth = dot,
                    cap = StrokeCap.Round
                )
            }

            val labelAll = projected.size <= 140
            for ((point, offset) in projected) {
                val isFav = point.station.favKey in favKeys ||
                    (point.layer != "stream" && "fcc:${point.station.call}" in favKeys)
                if (isFav) drawCircle(Gold, dot + 2.dp.toPx(), offset, style = Stroke(1.6.dp.toPx()))
                if (nowUrl != null && point.station.url == nowUrl) {
                    drawCircle(Color.White, dot + 6.dp.toPx(), offset, style = Stroke(2.dp.toPx()))
                }
                if (labelAll || isFav) {
                    drawText(
                        textMeasurer = textMeasurer,
                        text = shortLabel(point),
                        topLeft = Offset(offset.x + dot + 3f, offset.y + 4f),
                        style = TextStyle(color = Color(0xFF9A9AB5), fontSize = 8.sp)
                    )
                }
            }

            // you
            drawCircle(Color(0x28FFFFFF), 12.dp.toPx(), center)
            drawCircle(Color.White, 4.5.dp.toPx(), center)
            drawText(
                textMeasurer = textMeasurer,
                text = place.ifBlank { "You" },
                topLeft = Offset(center.x + 10f, center.y + 6f),
                style = TextStyle(color = Color.White, fontSize = 10.sp)
            )

            // compass
            drawText(textMeasurer, "N", Offset(size.width / 2f - 4f, 6f), TextStyle(color = Color(0xFF6A6A85), fontSize = 10.sp))
            drawText(textMeasurer, "S", Offset(size.width / 2f - 4f, size.height - 18f), TextStyle(color = Color(0xFF6A6A85), fontSize = 10.sp))
            drawText(textMeasurer, "W", Offset(6f, size.height / 2f + 4f), TextStyle(color = Color(0xFF6A6A85), fontSize = 10.sp))
            drawText(textMeasurer, "E", Offset(size.width - 16f, size.height / 2f + 4f), TextStyle(color = Color(0xFF6A6A85), fontSize = 10.sp))

            // selection (looked up in the current projection so it follows zoom/pan)
            val selectedKey = selected?.first?.station?.favKey
            val selectedPoint = projected.firstOrNull { it.first.station.favKey == selectedKey }
            selectedPoint?.let { (point, offset) ->
                drawCircle(Color.White, dot + 3.dp.toPx(), offset, style = Stroke(2.dp.toPx()))
                drawCircle(LayerColors[point.layer] ?: Accent, dot, offset)
            }
        }

        selected?.let { (point, _) ->
            Row(
                Modifier
                    .align(Alignment.BottomStart)
                    .padding(10.dp)
                    .background(CardBg, RoundedCornerShape(10.dp))
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(Modifier.padding(end = 8.dp)) {
                    Text(point.station.title, color = TextMain, fontSize = 13.sp)
                    Text(
                        mapTooltip(point),
                        color = Muted,
                        fontSize = 10.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                TextButton(onClick = { onPlay(point.station) }) { Text("Play", fontSize = 12.sp) }
                TextButton(onClick = { selected = null }) { Text("✕", fontSize = 12.sp) }
            }
        }
    }
}

private fun mapTooltip(point: MapPoint): String {
    val s = point.station
    return if (s.band.isStream) {
        listOf(
            "%.0f mi".format(s.miles),
            s.dir,
            s.codec,
            if (s.bitrate > 0) "${s.bitrate} kbps" else "",
            s.tags.take(40)
        ).filter { it.isNotBlank() }.joinToString(" · ")
    } else {
        listOf(
            "%.0f mi".format(s.miles),
            s.cityTitle,
            formatPower(s.power),
            s.owner
        ).filter { it.isNotBlank() }.joinToString(" · ")
    }
}

private fun shortLabel(point: MapPoint): String {
    val s = point.station
    return if (s.band.isStream) {
        if (s.name.length > 29) s.name.take(28) + "…" else s.name
    } else {
        val freq = s.freq.split(" ").firstOrNull() ?: s.freq
        "${s.call} $freq"
    }
}

private fun nearest(
    projected: List<Pair<MapPoint, Offset>>,
    tap: Offset,
    maxDistance: Float
): Pair<MapPoint, Offset>? {
    var best: Pair<MapPoint, Offset>? = null
    var bestDistance = Float.MAX_VALUE
    for (item in projected) {
        val distance = (item.second - tap).getDistance()
        if (distance < bestDistance) {
            bestDistance = distance
            best = item
        }
    }
    return if (bestDistance <= maxDistance) best else null
}

private fun niceStep(span: Float): Float {
    for (step in listOf(1f, 2f, 5f, 10f, 25f, 50f, 100f, 250f, 500f, 1000f, 2500f)) {
        if (span / step <= 6f) return step
    }
    return 5000f
}
