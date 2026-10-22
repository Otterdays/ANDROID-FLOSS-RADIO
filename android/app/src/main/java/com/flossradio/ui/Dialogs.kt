package com.flossradio.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.flossradio.ui.theme.Muted
import com.flossradio.ui.theme.TextMain

/** All modal UI: stream picker, "no stream" prompt, radius, alarm and clear-history. */
@Composable
fun Dialogs(vm: RadioViewModel) {
    if (vm.chooser != null) StreamChooserDialog(vm)
    if (vm.askWebSearch != null) NoStreamDialog(vm)
    if (vm.showRadiusDialog) RadiusDialog(vm)
    if (vm.showAlarmDialog) AlarmDialog(vm)
    if (vm.showClearHistory) ClearHistoryDialog(vm)
}

@Composable
private fun StreamChooserDialog(vm: RadioViewModel) {
    val pending = vm.chooser ?: return
    val row = pending.first
    val hits = pending.second

    AlertDialog(
        onDismissRequest = vm::dismissChooser,
        title = { Text("Streams for ${row.call}  ${row.freq}", fontSize = 15.sp) },
        text = {
            Column {
                Text("${hits.size} streams found", color = Muted, fontSize = 12.sp)
                LazyColumn(Modifier.heightIn(max = 300.dp)) {
                    itemsIndexed(hits) { index, hit ->
                        Column(
                            Modifier
                                .fillMaxWidth()
                                .clickable { vm.chooseStreamAt(index) }
                                .padding(vertical = 8.dp)
                        ) {
                            Text(hit.name, fontSize = 13.sp, color = TextMain)
                            Text(
                                "${hit.codec.ifBlank { "?" }} · " +
                                    (if (hit.bitrate > 0) "${hit.bitrate} kbps" else "?"),
                                fontSize = 10.sp,
                                color = Muted
                            )
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = vm::dismissChooser) { Text("Cancel") } }
    )
}

@Composable
private fun NoStreamDialog(vm: RadioViewModel) {
    val row = vm.askWebSearch ?: return
    AlertDialog(
        onDismissRequest = vm::dismissAskWebSearch,
        title = { Text("No stream listed", fontSize = 15.sp) },
        text = {
            Text(
                "No online stream listed for ${row.call}  ${row.freq}.\n\nSearch the web for one?",
                fontSize = 13.sp
            )
        },
        confirmButton = {
            TextButton(onClick = { vm.confirmWebSearch() }) { Text("Search the web") }
        },
        dismissButton = { TextButton(onClick = vm::dismissAskWebSearch) { Text("Cancel") } }
    )
}

@Composable
private fun RadiusDialog(vm: RadioViewModel) {
    var text by remember { mutableStateOf(vm.radius.toString()) }
    AlertDialog(
        onDismissRequest = vm::dismissRadiusDialog,
        title = { Text("Search radius", fontSize = 15.sp) },
        text = {
            OutlinedTextField(
                value = text,
                onValueChange = { text = it.filter(Char::isDigit).take(6) },
                label = { Text("Miles") },
                singleLine = true,
                textStyle = TextStyle(fontSize = 14.sp)
            )
        },
        confirmButton = {
            TextButton(onClick = {
                vm.chooseRadius(text.toIntOrNull() ?: RadioViewModel.DEFAULT_RADIUS)
            }) { Text("OK") }
        },
        dismissButton = { TextButton(onClick = vm::dismissRadiusDialog) { Text("Cancel") } }
    )
}

@Composable
private fun AlarmDialog(vm: RadioViewModel) {
    val choices = remember {
        val base = vm.favorites.filter { it.url.isNotBlank() }
        val current = vm.now
        // like the desktop dialog: the current stream can be the alarm even if it isn't a favorite
        if (current != null && current.url.isNotBlank() && base.none { it.favKey == current.favKey }) {
            listOf(current) + base
        } else {
            base
        }
    }
    val parts = vm.alarmTime.split(":")
    var on by remember { mutableStateOf(vm.alarmOn) }
    var hour by remember { mutableStateOf(parts.getOrNull(0) ?: "07") }
    var minute by remember { mutableStateOf(parts.getOrNull(1) ?: "00") }
    var stationIndex by remember {
        mutableStateOf(choices.indexOfFirst { it.favKey == vm.alarmStation?.favKey }.coerceAtLeast(0))
    }

    AlertDialog(
        onDismissRequest = vm::dismissAlarmDialog,
        title = { Text("Wake-up alarm", fontSize = 15.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Switch(checked = on, onCheckedChange = { on = it })
                    Text("Alarm on", fontSize = 13.sp, modifier = Modifier.padding(start = 8.dp))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = hour,
                        onValueChange = { hour = it.filter(Char::isDigit).take(2) },
                        label = { Text("Hour", fontSize = 11.sp) },
                        singleLine = true,
                        modifier = Modifier.width(88.dp)
                    )
                    OutlinedTextField(
                        value = minute,
                        onValueChange = { minute = it.filter(Char::isDigit).take(2) },
                        label = { Text("Min", fontSize = 11.sp) },
                        singleLine = true,
                        modifier = Modifier.width(88.dp)
                    )
                }
                if (choices.isEmpty()) {
                    Text(
                        "Favorite a stream first — the alarm plays one of your favorites.",
                        color = Muted,
                        fontSize = 11.sp
                    )
                } else {
                    Text("Station", color = Muted, fontSize = 11.sp)
                    Picker(
                        text = choices.getOrNull(stationIndex)?.name?.ifBlank { choices[stationIndex].title }
                            ?: choices.first().name,
                        options = choices.map { it.name.ifBlank { it.title } },
                        modifier = Modifier.fillMaxWidth()
                    ) { name ->
                        val hit = choices.indexOfFirst { (it.name.ifBlank { it.title }) == name }
                        if (hit >= 0) stationIndex = hit
                    }
                }
                Text(
                    "Fades in over a minute. FLOSS Radio has to be running (background playback keeps it alive).",
                    color = Muted,
                    fontSize = 10.sp
                )
            }
        },
        confirmButton = {
            TextButton(onClick = {
                val h = (hour.toIntOrNull() ?: 7).coerceIn(0, 23)
                val m = (minute.toIntOrNull() ?: 0).coerceIn(0, 59)
                vm.saveAlarm(on, "%02d:%02d".format(h, m), choices.getOrNull(stationIndex))
            }) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = vm::dismissAlarmDialog) { Text("Cancel") } }
    )
}

@Composable
private fun ClearHistoryDialog(vm: RadioViewModel) {
    AlertDialog(
        onDismissRequest = vm::dismissClearHistory,
        title = { Text("Clear history", fontSize = 15.sp) },
        text = { Text("Clear the listening history?", fontSize = 13.sp) },
        confirmButton = { TextButton(onClick = { vm.clearHistory() }) { Text("Clear") } },
        dismissButton = { TextButton(onClick = vm::dismissClearHistory) { Text("Cancel") } }
    )
}
