package com.flossradio.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.viewmodel.compose.viewModel
import com.flossradio.data.RadioCore
import com.flossradio.ui.theme.Accent
import com.flossradio.ui.theme.Bg
import com.flossradio.ui.theme.Muted
import com.flossradio.ui.theme.Panel

@Composable
fun FlossRadioScreen(vm: RadioViewModel = viewModel()) {
    val context = LocalContext.current
    val shareLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { }
    val share: (Intent) -> Unit = { intent ->
        runCatching { shareLauncher.launch(Intent.createChooser(intent, "Export CSV")) }
    }

    val notificationLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }
    LaunchedEffect(Unit) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            notificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(Bg)
            .statusBarsPadding()
    ) {
        Header(vm)
        if (vm.tab == 0 || vm.tab == 1 || vm.tab == 4) FilterBar(vm, share)
        TabsBar(vm)
        Box(Modifier.weight(1f)) {
            when (vm.tab) {
                0 -> StationList(
                    rows = vm.visibleBroadcast,
                    vm = vm,
                    emptyText = "Search a zip code to list the broadcast stations around you."
                )

                1 -> StationList(
                    rows = vm.visibleStreams,
                    vm = vm,
                    emptyText = "No internet streams match."
                )

                2 -> MapTab(vm)
                3 -> ExploreTab(vm)
                4 -> StationList(
                    rows = vm.visibleFavorites,
                    vm = vm,
                    emptyText = "No favorites yet — tap ☆ on any station."
                )

                5 -> RecentTab(vm, share)
                else -> RecordingsTab(vm)
            }
        }
        StatusLine(vm)
        PlayerBar(vm, Modifier.navigationBarsPadding())
    }

    Dialogs(vm)
}

@Composable
private fun Header(vm: RadioViewModel) {
    Column(
        Modifier
            .fillMaxWidth()
            .background(Panel)
            .padding(start = 16.dp, end = 16.dp, top = 10.dp, bottom = 10.dp)
    ) {
        Text("FLOSS Radio", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Text(
            vm.subtitle,
            color = Muted,
            fontSize = 11.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        Spacer(Modifier.height(8.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = vm.zip,
                onValueChange = vm::onZipChange,
                placeholder = { Text("Zip", fontSize = 12.sp) },
                singleLine = true,
                textStyle = TextStyle(fontSize = 14.sp),
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.NumberPassword,
                    imeAction = ImeAction.Search
                ),
                keyboardActions = KeyboardActions(onSearch = { vm.search() }),
                modifier = Modifier.width(88.dp)
            )
            Spacer(Modifier.width(8.dp))
            Picker(
                text = RadioCore.radiusText(vm.radius),
                options = vm.radiusOptions,
                modifier = Modifier.width(120.dp)
            ) { vm.setRadiusFromText(it) }
            Spacer(Modifier.width(8.dp))
            Button(
                onClick = { vm.search() },
                enabled = !vm.searching,
                modifier = Modifier
                    .weight(1f)
                    .height(52.dp)
            ) {
                Text(if (vm.searching) "Searching…" else "Search", fontSize = 14.sp)
            }
        }
    }
}

@Composable
private fun FilterBar(vm: RadioViewModel, share: (Intent) -> Unit) {
    val currentGenre = vm.genreOptions.firstOrNull { it.startsWith(vm.genre + "  (") }
        ?: "All genres"

    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(start = 12.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = vm.filter,
                onValueChange = vm::onFilterChange,
                placeholder = { Text("🔍  Search stations, cities, owners, genres…", fontSize = 12.sp) },
                singleLine = true,
                textStyle = TextStyle(fontSize = 14.sp),
                modifier = Modifier.weight(1f)
            )
            TextButton(onClick = { vm.surprise() }) { Text("🎲", fontSize = 16.sp) }
            TextButton(onClick = { vm.warmCache(true) }, enabled = !vm.dbBusy) {
                Text("⟳", fontSize = 16.sp)
            }
            TextButton(onClick = { vm.exportCurrent()?.let(share) }) { Text("⇩", fontSize = 16.sp) }
        }
        Row(
            Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (vm.tab == 0) {
                Picker(vm.bandFilter, RadioCore.BANDS.map { it.first }) { vm.onBandChange(it) }
            }
            if (vm.tab == 1) {
                Picker(currentGenre, vm.genreOptions) { vm.onGenreChange(it) }
            }
            if (vm.tab != 4) {
                Picker(vm.sortMode, RadioViewModel.SORTS) { vm.onSortChange(it) }
            }
        }
    }
}

@Composable
private fun TabsBar(vm: RadioViewModel) {
    ScrollableTabRow(
        selectedTabIndex = vm.tab,
        containerColor = Bg,
        contentColor = Color.White,
        edgePadding = 8.dp,
        divider = {}
    ) {
        vm.tabTitles.forEachIndexed { index, title ->
            Tab(
                selected = vm.tab == index,
                onClick = { vm.selectTab(index) },
                selectedContentColor = Color.White,
                unselectedContentColor = Muted,
                text = {
                    Text(
                        title,
                        fontSize = 12.sp,
                        maxLines = 1,
                        color = if (vm.tab == index) Color.White else Muted
                    )
                }
            )
        }
    }
}

@Composable
private fun StatusLine(vm: RadioViewModel) {
    Text(
        vm.status,
        color = if (vm.status.contains('⚠')) Accent else Muted,
        fontSize = 10.sp,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 2.dp)
    )
}
