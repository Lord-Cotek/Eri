package app.cotek.eri

import android.app.Application

class EriApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Notices.channels(this)
    }
}
