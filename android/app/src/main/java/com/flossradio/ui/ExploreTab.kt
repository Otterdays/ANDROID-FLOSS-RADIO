package com.flossradio.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.flossradio.data.RadioCore
import com.flossradio.ui.theme.Muted

/** Worldwide Radio Browser search: free text, genre tag, country and ordering. */
@Composable
fun ExploreTab(vm: RadioViewModel, modifier: Modifier = Modifier) {
    val countryNames = RadioViewModel.COUNTRIES.map { it.first }
    val currentCountry = RadioViewModel.COUNTRIES.firstOrNull { it.second == vm.exploreCountry }?.first ?: "Anywhere"

    Column(modifier.fillMaxSize()) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            OutlinedTextField(
                value = vm.exploreText,
                onValueChange = vm::onExploreTextChange,
                placeholder = { Text("Station name (blank = anything)…", fontSize = 13.sp) },
                singleLine = true,
                textStyle = androidx.compose.ui.text.TextStyle(fontSize = 14.sp),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { vm.explore() }),
                modifier = Modifier.weight(1f)
            )
            Spacer(Modifier.width(8.dp))
            Button(onClick = { vm.explore() }, enabled = !vm.exploring) {
                Text(if (vm.exploring) "…" else "Explore", fontSize = 13.sp)
            }
        }

        Row(
            Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Picker(vm.exploreTag, listOf("Any genre") + RadioViewModel.GENRES) { vm.onExploreTagChange(it) }
            Picker(currentCountry, countryNames) { name ->
                vm.onExploreCountryChange(RadioViewModel.COUNTRIES.firstOrNull { it.first == name }?.second ?: "")
            }
            Picker(vm.exploreOrder, RadioCore.EXPLORE_ORDER.map { it.first }) { vm.onExploreOrderChange(it) }
        }

        Row(
            Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 12.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("Quick picks:", color = Muted, fontSize = 11.sp)
            RadioViewModel.CHIPS.forEach { tag ->
                AssistChip(
                    onClick = { vm.quickPick(tag) },
                    label = { Text(tag, fontSize = 11.sp) }
                )
            }
            AssistChip(
                onClick = { vm.trending() },
                label = { Text("🔥 trending", fontSize = 11.sp) }
            )
        }

        if (vm.exploring) {
            LinearProgressIndicator(modifier = Modifier.fillMaxWidth().height(2.dp))
        }

        StationList(
            rows = vm.visibleExplore,
            vm = vm,
            emptyText = "Nothing explored yet — pick a genre or press Explore.",
            modifier = Modifier.weight(1f)
        )

        Text(
            vm.exploreOrder + " · " + (if (vm.exploreTag == "Any genre") "any genre" else vm.exploreTag),
            color = Muted,
            fontSize = 10.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp)
        )
    }
}
