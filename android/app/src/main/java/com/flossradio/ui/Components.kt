package com.flossradio.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.flossradio.data.Band
import com.flossradio.data.Station
import com.flossradio.ui.theme.Accent
import com.flossradio.ui.theme.Gold
import com.flossradio.ui.theme.Green
import com.flossradio.ui.theme.LayerColors
import com.flossradio.ui.theme.Muted
import com.flossradio.ui.theme.TextMain

val ARROWS = mapOf(
    "N" to "↑", "NE" to "↗", "E" to "→", "SE" to "↘",
    "S" to "↓", "SW" to "↙", "W" to "←", "NW" to "↖"
)

fun layerColor(band: Band): Color = when (band) {
    Band.FM -> LayerColors["FM"] ?: Accent
    Band.AM -> LayerColors["AM"] ?: Accent
    Band.LPFM -> LayerColors["FL"] ?: Accent
    Band.TRANSLATOR -> LayerColors["FX"] ?: Accent
    Band.STREAM -> LayerColors["stream"] ?: Accent
}

fun sizeText(bytes: Long): String =
    if (bytes >= 1_000_000) "%.1f MB".format(bytes / 1e6) else "${bytes / 1024} KB"

/** `%g`-style power label, matching the desktop column. */
fun formatPower(power: Double): String {
    if (power <= 0.0) return ""
    val text = if (power >= 10.0) "%.1f".format(power) else "%.3f".format(power)
    return text.trimEnd('0').trimEnd('.') + " kW"
}

fun fmtMs(ms: Long): String {
    val s = (ms / 1000).coerceAtLeast(0)
    return "%d:%02d".format(s / 60, s % 60)
}

/** Compact dropdown used for radius, band, genre, country and sort selectors. */
@Composable
fun Picker(
    text: String,
    options: List<String>,
    modifier: Modifier = Modifier,
    onSelect: (String) -> Unit
) {
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        OutlinedButton(
            onClick = { open = true },
            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
            shape = RoundedCornerShape(10.dp)
        ) {
            Text(text, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { option ->
                DropdownMenuItem(
                    text = { Text(option, fontSize = 13.sp) },
                    onClick = {
                        open = false
                        onSelect(option)
                    }
                )
            }
        }
    }
}

@Composable
fun TypeBadge(label: String, color: Color) {
    Box(
        Modifier
            .background(color.copy(alpha = 0.18f), RoundedCornerShape(6.dp))
            .padding(horizontal = 6.dp, vertical = 2.dp)
    ) {
        Text(label, color = color, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, modifier = modifier, color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Bold)
}

/** Column-defining actions shown by the row's long-press menu. */
fun stationActions(vm: RadioViewModel, station: Station, copy: (String) -> Unit): List<Pair<String, () -> Unit>> =
    buildList {
        if (station.band.isStream) {
            add("▶  Play" to { vm.play(station) })
            add("↗  Play in external player" to { vm.openExternal(station.url) })
            if (station.homepage.isNotBlank()) add("🌐  Open homepage" to { vm.openUrl(station.homepage) })
            if (station.url.isNotBlank()) add("Copy stream URL" to { copy(station.url) })
            station.tags.split(",")
                .map { it.trim() }
                .filter { it.isNotEmpty() }
                .take(3)
                .forEach { tag -> add("More like: $tag" to { vm.moreLikeThis(tag) }) }
        } else {
            add("▶  Listen online" to { vm.listenBroadcast(station) })
            add("🔍  Search the web" to { vm.searchWeb(station) })
            if (station.call.isNotBlank()) add("Copy call sign" to { copy(station.call) })
        }
        add(
            (if (vm.isFavorite(station)) "Remove from favorites" else "★  Add to favorites") to {
                vm.toggleFav(station)
            }
        )
        if (station.deg >= 0) add("◎  Show on map" to { vm.showOnMap(station) })
    }

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun StationRow(
    station: Station,
    favorite: Boolean,
    playing: Boolean,
    actions: List<Pair<String, () -> Unit>>,
    onActivate: () -> Unit,
    onToggleFav: () -> Unit
) {
    var menu by remember { mutableStateOf(false) }
    Box {
        Row(
            Modifier
                .fillMaxWidth()
                .background(if (playing) Accent.copy(alpha = 0.14f) else Color.Transparent)
                .combinedClickable(onClick = onActivate, onLongClick = { menu = true })
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                if (favorite) "★" else "☆",
                color = if (favorite) Gold else Muted,
                fontSize = 18.sp,
                modifier = Modifier
                    .width(32.dp)
                    .clickable { onToggleFav() }
                    .padding(vertical = 2.dp)
            )
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        station.title,
                        color = TextMain,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false)
                    )
                    Spacer(Modifier.width(6.dp))
                    if (station.band.isStream) {
                        TypeBadge(station.via.ifBlank { station.codec.ifBlank { "stream" } }, layerColor(Band.STREAM))
                    } else {
                        TypeBadge(station.band.label, layerColor(station.band))
                    }
                }
                if (station.band.isStream) {
                    Text(
                        "%.1f mi %s · %s".format(
                            station.miles,
                            ARROWS[station.dir] ?: station.dir,
                            listOf(
                                station.codec,
                                if (station.bitrate > 0) "${station.bitrate} kbps" else "",
                                if (station.via.isNotBlank() && station.via !in setOf("nearby", "city")) station.via else ""
                            ).filter { it.isNotBlank() }.joinToString(" · ")
                        ),
                        color = Muted,
                        fontSize = 11.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (station.tags.isNotBlank()) {
                        Text(
                            station.tags,
                            color = Muted.copy(alpha = 0.8f),
                            fontSize = 10.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                } else {
                    Text(
                        "${station.cityTitle} · %.1f mi %s".format(
                            station.miles,
                            ARROWS[station.dir] ?: station.dir
                        ),
                        color = Muted,
                        fontSize = 11.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    val details = listOf(
                        formatPower(station.power),
                        station.owner.titleCaseLabel()
                    ).filter { it.isNotBlank() }
                    if (details.isNotEmpty()) {
                        Text(
                            details.joinToString(" · "),
                            color = Muted.copy(alpha = 0.8f),
                            fontSize = 10.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
            if (station.online > 0) {
                Spacer(Modifier.width(6.dp))
                Text("●".repeat(station.online.coerceAtMost(3)), color = Green, fontSize = 9.sp)
            }
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            actions.forEach { (label, action) ->
                DropdownMenuItem(
                    text = { Text(label, fontSize = 13.sp) },
                    onClick = {
                        menu = false
                        action()
                    }
                )
            }
        }
    }
    HorizontalDivider(color = Color(0x14FFFFFF))
}

private fun String.titleCaseLabel(): String =
    trim().split(" ").filter { it.isNotBlank() }
        .joinToString(" ") { it.lowercase().replaceFirstChar { c -> c.uppercase() } }

@Composable
fun StationList(
    rows: List<Station>,
    vm: RadioViewModel,
    emptyText: String,
    modifier: Modifier = Modifier
) {
    val clipboard = LocalClipboardManager.current
    val copy: (String) -> Unit = {
        clipboard.setText(AnnotatedString(it))
        vm.copyHint()
    }

    if (rows.isEmpty()) {
        Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text(emptyText, color = Muted, fontSize = 13.sp)
        }
        return
    }

    LazyColumn(modifier.fillMaxSize()) {
        items(rows) { station ->
            StationRow(
                station = station,
                favorite = vm.isFavorite(station),
                playing = station.url.isNotBlank() && vm.now?.url == station.url,
                actions = stationActions(vm, station, copy),
                onActivate = { vm.activate(station) },
                onToggleFav = { vm.toggleFav(station) }
            )
        }
    }
}
