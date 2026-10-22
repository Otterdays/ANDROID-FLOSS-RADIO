package com.flossradio.ui

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import com.flossradio.data.HistoryEntry
import com.flossradio.ui.theme.Green
import com.flossradio.ui.theme.Muted
import com.flossradio.ui.theme.Red
import com.flossradio.ui.theme.TextMain
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** "Recent" tab: listening history with replay / YouTube / copy actions. */
@Composable
fun RecentTab(vm: RadioViewModel, onShare: (android.content.Intent) -> Unit, modifier: Modifier = Modifier) {
    val clipboard = LocalClipboardManager.current
    val copy: (String) -> Unit = {
        clipboard.setText(AnnotatedString(it))
        vm.copyHint()
    }

    Column(modifier.fillMaxSize()) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            SectionTitle("Recent", Modifier.weight(1f))
            TextButton(onClick = { vm.exportHistory()?.let(onShare) }) { Text("⇩ Export", fontSize = 12.sp) }
            TextButton(onClick = { vm.requestClearHistory() }) { Text("Clear", fontSize = 12.sp) }
        }
        if (vm.history.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("Nothing yet — tune into a station and it shows up here.", color = Muted, fontSize = 13.sp)
            }
        } else {
            LazyColumn(Modifier.fillMaxSize()) {
                items(vm.history) { entry ->
                    RecentRow(vm, entry, copy)
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun RecentRow(vm: RadioViewModel, entry: HistoryEntry, copy: (String) -> Unit) {
    var menu by remember { mutableStateOf(false) }
    Box {
        Row(
            Modifier
                .fillMaxWidth()
                .combinedClickable(onClick = { vm.replay(entry) }, onLongClick = { menu = true })
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(
                    entry.station,
                    color = TextMain,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    if (entry.tuned) entry.song else "♪ ${entry.song}",
                    color = if (entry.tuned) Muted else Green,
                    fontSize = 11.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            Spacer(Modifier.width(8.dp))
            Text(
                entry.time,
                color = Muted,
                fontSize = 10.sp,
                maxLines = 1,
                modifier = Modifier.widthIn(max = 110.dp)
            )
        }
        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
            if (entry.row != null) {
                DropdownMenuItem(
                    text = { Text("▶  Play station", fontSize = 13.sp) },
                    onClick = {
                        menu = false
                        vm.replay(entry)
                    }
                )
            }
            if (!entry.tuned) {
                DropdownMenuItem(
                    text = { Text("🔍  Find on YouTube", fontSize = 13.sp) },
                    onClick = {
                        menu = false
                        vm.findOnYouTube(entry.song)
                    }
                )
                DropdownMenuItem(
                    text = { Text("Copy song title", fontSize = 13.sp) },
                    onClick = {
                        menu = false
                        copy(entry.song)
                    }
                )
            }
        }
    }
    HorizontalDivider(color = Color(0x14FFFFFF))
}

/** Recordings tab - the Android stand-in for the desktop "Library" of recorded streams. */
@Composable
fun RecordingsTab(vm: RadioViewModel, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxSize()) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            SectionTitle("Recordings", Modifier.weight(1f))
            TextButton(onClick = { vm.refreshRecordings() }) { Text("⟳", fontSize = 13.sp) }
        }
        Text(
            vm.recordingsDir,
            color = Muted,
            fontSize = 10.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 12.dp)
        )
        if (vm.recordings.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("Nothing recorded yet — hit ⏺ Rec while a stream plays.", color = Muted, fontSize = 13.sp)
            }
        } else {
            LazyColumn(Modifier.fillMaxSize()) {
                items(vm.recordings) { file ->
                    RecordingRow(vm, file)
                }
            }
        }
    }
}

@Composable
private fun RecordingRow(vm: RadioViewModel, file: File) {
    val stamp = SimpleDateFormat("MMM d, HH:mm", Locale.US).format(Date(file.lastModified()))
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(
                file.nameWithoutExtension,
                color = TextMain,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                "${sizeText(file.length())} · $stamp · ${file.extension.uppercase(Locale.US)}",
                color = Muted,
                fontSize = 10.sp
            )
        }
        TextButton(onClick = { vm.playRecording(file) }) { Text("▶", fontSize = 15.sp, color = Green) }
        TextButton(onClick = { vm.deleteRecording(file) }) { Text("🗑", fontSize = 13.sp, color = Red) }
    }
    HorizontalDivider(color = Color(0x14FFFFFF))
}
