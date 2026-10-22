package com.flossradio.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Palette lifted from the PySide6 stylesheet in floss_radio.py.
val Bg = Color(0xFF121218)
val Panel = Color(0xFF181822)
val CardBg = Color(0xFF1F1F2C)
val Stroke = Color(0xFF2C2C40)
val Accent = Color(0xFF7C5CFF)
val AccentLight = Color(0xFF8F74FF)
val Muted = Color(0xFF8A8AA3)
val TextMain = Color(0xFFE6E6EF)
val Gold = Color(0xFFF5C542)
val Green = Color(0xFF4ADE80)
val Red = Color(0xFFFF5D6C)

val LayerColors = mapOf(
    "FM" to Color(0xFF8B6DFF),
    "AM" to Color(0xFFF59E0B),
    "FL" to Color(0xFF22D3EE),
    "FX" to Color(0xFF5B6478),
    "stream" to Color(0xFF4ADE80)
)

private val DarkScheme = darkColorScheme(
    primary = Accent,
    onPrimary = Color.White,
    primaryContainer = Color(0xFF3D3566),
    onPrimaryContainer = Color.White,
    secondary = Green,
    onSecondary = Bg,
    background = Bg,
    onBackground = TextMain,
    surface = Panel,
    onSurface = TextMain,
    surfaceVariant = CardBg,
    onSurfaceVariant = Muted,
    outline = Stroke,
    error = Red
)

@Composable
fun FlossTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = DarkScheme, content = content)
}
