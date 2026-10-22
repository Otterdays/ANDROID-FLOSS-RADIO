package com.flossradio

import android.app.Application
import com.flossradio.data.RadioCore
import com.flossradio.data.Store
import com.flossradio.player.RadioPlayer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

class FlossApp : Application() {

    lateinit var store: Store
        private set
    lateinit var core: RadioCore
        private set
    lateinit var player: RadioPlayer
        private set

    /** Long-lived scope for fire-and-forget work (Radio Browser click counters, recordings). */
    val appScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onCreate() {
        super.onCreate()
        store = Store(this)
        core = RadioCore(store)
        player = RadioPlayer(this)
    }
}
