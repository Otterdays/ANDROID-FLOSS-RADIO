package com.flossradio

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import com.flossradio.ui.FlossRadioScreen
import com.flossradio.ui.theme.FlossTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            FlossTheme {
                FlossRadioScreen()
            }
        }
    }
}
