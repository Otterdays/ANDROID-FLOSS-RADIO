package com.flossradio.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Slider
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.flossradio.ui.theme.Accent
import com.flossradio.ui.theme.Gold
import com.flossradio.ui.theme.Muted
import com.flossradio.ui.theme.Panel
import com.flossradio.ui.theme.Red
import com.flossradio.ui.theme.Stroke
import kotlin.math.roundToInt

/** Now-playing bar: transport, favourite, record, external player, sleep timer, visualizer, volume. */
@Composable
fun PlayerBar(vm: RadioViewModel, modifier: Modifier = Modifier) {
    val recorder = vm.recording
    val recording = recorder != null && recorder.running

    Column(modifier.fillMaxWidth().background(Panel)) {
        HorizontalDivider(color = Stroke)

        Row(
            Modifier
                .fillMaxWidth()
                .padding(start = 12.dp, end = 4.dp, top = 6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            PlayButton(vm)
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    vm.nowLabel,
                    color = Color.White,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    vm.nowSub,
                    color = Muted,
                    fontSize = 11.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            TextButton(onClick = { vm.toggleFav(vm.now) }, enabled = vm.now != null) {
                Text(
                    if (vm.isFavorite(vm.now)) "★" else "☆",
                    fontSize = 17.sp,
                    color = if (vm.isFavorite(vm.now)) Gold else Muted
                )
            }
            TextButton(
                onClick = { vm.toggleRecord() },
                enabled = vm.now != null && vm.now?.local != true
            ) {
                Text(
                    if (recording) "⏹ ${fmtMs(vm.recElapsed * 1000L)}" else "⏺",
                    fontSize = if (recording) 11.sp else 16.sp,
                    color = if (recording) Red else Muted,
                    maxLines = 1
                )
            }
            TextButton(
                onClick = { vm.now?.url?.let { vm.openExternal(it) } },
                enabled = !vm.now?.url.isNullOrBlank()
            ) {
                Text("↗", fontSize = 15.sp, color = Muted)
            }
            SleepButton(vm)
        }

        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp)
                .padding(bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            VisualizerBars(vm.spectrum, Modifier.weight(1f).height(30.dp))
            TextButton(onClick = { vm.toggleMute() }) {
                Text(if (vm.muted) "🔇" else "🔊", fontSize = 14.sp)
            }
            Slider(
                value = vm.volume.toFloat(),
                onValueChange = { vm.onVolumeChange(it.roundToInt()) },
                valueRange = 0f..100f,
                modifier = Modifier.width(104.dp)
            )
        }
    }
}

@Composable
private fun PlayButton(vm: RadioViewModel) {
    val enabled = vm.now != null
    val base = Modifier
        .size(46.dp)
        .background(if (enabled) Accent else Accent.copy(alpha = 0.4f), CircleShape)
    Box(
        (if (enabled) base.clickable { vm.togglePlay() } else base),
        contentAlignment = Alignment.Center
    ) {
        Text(if (vm.isPlaying) "■" else "▶", color = Color.White, fontSize = 15.sp)
    }
}

@Composable
private fun SleepButton(vm: RadioViewModel) {
    var open by remember { mutableStateOf(false) }
    val active = vm.sleepEndsAt > 0
    Box {
        TextButton(onClick = { open = true }) {
            Text(
                if (active) "⏾ ${vm.sleepLeft}" else "⏾",
                fontSize = 13.sp,
                color = if (active) Accent else Muted
            )
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            if (active) {
                DropdownMenuItem(
                    text = { Text("Cancel sleep timer (${vm.sleepLeft} left)", fontSize = 13.sp) },
                    onClick = {
                        open = false
                        vm.cancelSleep()
                    }
                )
                HorizontalDivider()
            }
            RadioViewModel.SLEEP_MINUTES.forEach { minutes ->
                DropdownMenuItem(
                    text = { Text("Sleep in $minutes min", fontSize = 13.sp) },
                    onClick = {
                        open = false
                        vm.setSleep(minutes)
                    }
                )
            }
            HorizontalDivider()
            DropdownMenuItem(
                text = {
                    Text(
                        "⏰  Wake-up alarm…" + if (vm.alarmOn) "  (on, ${vm.alarmTime})" else "",
                        fontSize = 13.sp
                    )
                },
                onClick = {
                    open = false
                    vm.openAlarmDialog()
                }
            )
        }
    }
}
