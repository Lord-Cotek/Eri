package app.cotek.eri

import android.app.AlarmManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.SystemClock

/**
 * What keeps the check-in going.
 *
 * Two clocks, because either one alone goes quiet. The alarm is allowed to fire
 * while the phone sleeps. The job is kept by Android across reboots and restarts
 * this app if something has killed it.
 */
object Clock {
    private const val EVERY = 15 * 60_000L

    /**
     * Android may hold an alarm back by three quarters of the wait it was asked
     * for. Asked for nine minutes, it comes within sixteen. Asked for fifteen, it
     * would come within twenty-six.
     */
    const val ALARM = 9 * 60_000L
    private const val JOB = 1
    private var failures = 0

    fun start(context: Context) {
        alarm(context, ALARM)
        val jobs = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
        if (jobs.getPendingJob(JOB) == null) {
            jobs.schedule(
                JobInfo.Builder(JOB, ComponentName(context, CheckInJob::class.java))
                    .setPeriodic(EVERY)
                    .setPersisted(true)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .build(),
            )
        }
    }

    fun cancel(context: Context) {
        (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(tick(context))
        (context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler).cancel(JOB)
    }

    /** One minute, then two, then four, and never longer than the usual interval. */
    @Synchronized
    fun retrySoon(context: Context) {
        alarm(context, minOf(ALARM, 60_000L shl minOf(failures, 4)))
        failures++
    }

    @Synchronized
    fun settled() {
        failures = 0
    }

    fun alarm(context: Context, delay: Long) {
        (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager)
            .setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + delay, tick(context))
    }

    private fun tick(context: Context): PendingIntent = PendingIntent.getBroadcast(
        context, 0, Intent(context, TickReceiver::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
}

class TickReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (!Store(context).paired) return
        Clock.start(context)
        SentinelService.start(context)
        val pending = goAsync()
        Sync.run(context, checkIn = true) { pending.finish() }
    }
}

/** The permission stays through a restart. An update from a version that recorded the screen has yet to be given it. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        if (!Store(context).paired) return
        Clock.start(context)
        SentinelService.start(context)
        if (Store(context).ready && !LookService.on(context)) Notices.askToLook(context)
        val pending = goAsync()
        Sync.run(context, checkIn = true) { pending.finish() }
    }
}

class CheckInJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        val store = Store(this)
        if (!store.paired) return false
        SentinelService.start(this)
        Clock.alarm(this, Clock.ALARM)
        // The alarm usually got there first.
        if (System.currentTimeMillis() - store.lastCheckIn in 0 until Clock.ALARM) return false
        Sync.run(this, checkIn = true) { jobFinished(params, false) }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = true
}
