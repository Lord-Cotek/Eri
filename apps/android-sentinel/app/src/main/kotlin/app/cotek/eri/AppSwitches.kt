package app.cotek.eri

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.os.Build
import android.os.Process

/**
 * Notices that he moved to another app. Which app is compared in memory with
 * the one before it, and never kept, logged or sent.
 */
class AppSwitches(private val context: Context) {
    private val usage = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    private var readUpTo = System.currentTimeMillis()
    private var front: String? = null

    fun poll(now: Long): Int {
        if (!allowed(context)) return 0
        var moved = 0
        val events = usage.queryEvents(readUpTo, now) ?: return 0
        readUpTo = now
        val event = UsageEvents.Event()
        while (events.getNextEvent(event)) {
            if (event.eventType != UsageEvents.Event.ACTIVITY_RESUMED) continue
            if (event.packageName == front || event.packageName == context.packageName) continue
            if (front != null) moved++
            front = event.packageName
        }
        return moved
    }

    companion object {
        @Suppress("DEPRECATION")
        fun allowed(context: Context): Boolean {
            val ops = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
            val mode = if (Build.VERSION.SDK_INT >= 29) {
                ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
            } else {
                ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
            }
            return mode == AppOpsManager.MODE_ALLOWED
        }
    }
}
