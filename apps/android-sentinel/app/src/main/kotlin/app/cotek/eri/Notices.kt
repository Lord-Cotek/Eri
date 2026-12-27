package app.cotek.eri

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build

/** Everything this app says outside its own screens. Written once, here. */
object Notices {
    const val RUNNING = 1
    private const val ASK = 2
    private const val STOPPED = 3
    private const val WINDOW = 100

    private const val CHANNEL_RUNNING = "running"
    private const val CHANNEL_ASK = "ask"
    private const val CHANNEL_WINDOW = "window"

    fun channels(context: Context) {
        manager(context).createNotificationChannels(
            listOf(
                NotificationChannel(CHANNEL_RUNNING, "Ẹ̀rí is running", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "Always shown while Ẹ̀rí is on this phone."
                    setShowBadge(false)
                },
                NotificationChannel(CHANNEL_ASK, "Ẹ̀rí is off", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "When Ẹ̀rí has been switched off in Android's settings."
                },
                NotificationChannel(CHANNEL_WINDOW, "Something was flagged", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "Tells you first, so that you can tell him yourself."
                },
            ),
        )
    }

    fun running(context: Context, on: Boolean, stuck: Boolean): Notification =
        builder(context, CHANNEL_RUNNING)
            .setContentTitle("Ẹ̀rí is running. You installed this.")
            .setContentText(
                when {
                    !on -> "It is switched off. Tap to switch it on."
                    stuck -> "Android has stopped it from looking. Tap to put it right."
                    else -> "It looks at the screen while you use this phone."
                },
            )
            .setContentIntent(if (on) open(context) else ask(context))
            .setOngoing(true)
            .setShowWhen(false)
            .apply { if (Build.VERSION.SDK_INT >= 31) setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE) }
            .build()

    fun askToLook(context: Context) = manager(context).notify(
        ASK,
        builder(context, CHANNEL_ASK)
            .setContentTitle("Ẹ̀rí is switched off")
            .setContentText("While you use this phone, that is counted and reported.")
            .setStyle(Notification.BigTextStyle().bigText("While you use this phone, that is counted and reported: that it was off, and for how long. Tap to switch it on."))
            .setContentIntent(ask(context))
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .build(),
    )

    /** Android can cut a running permission off, and still show it as on. */
    fun askAgain(context: Context) = manager(context).notify(
        ASK,
        builder(context, CHANNEL_ASK)
            .setContentTitle("Ẹ̀rí cannot see the screen")
            .setContentText("Switch it off and on again in Android's settings.")
            .setStyle(Notification.BigTextStyle().bigText("Android has stopped it from looking. Switch it off and on again in Android's settings. Tap to see how."))
            .setContentIntent(open(context))
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .build(),
    )

    fun clearAsk(context: Context) = manager(context).cancel(ASK)

    /**
     * The first word goes to him. Nobody else has been told when this appears.
     *
     * `discreet` while the phone is locked, when somebody else may be the one to
     * read it. They have to lead him to the question
     * as well.
     */
    fun window(context: Context, key: String, alert: Boolean, discreet: Boolean = false) {
        val window = Store(context).windows().firstOrNull { it.getString("key") == key } ?: return
        val at = Times.clock(context, window.getLong("at"))
        val expires = window.getLong("expires")
        val rest = if (expires == 0L) {
            "Nothing has been sent to him. Your window starts when this phone is online."
        } else {
            "Nothing has been sent to him. You have until ${Times.clock(context, expires)}."
        }
        // It stays until he answers or his window has run out. Looking at it is not an answer.
        val left = if (expires == 0L) 0L else expires - System.currentTimeMillis()
        if (left < 0) return
        val answer = activity(context, 10, Intent(context, PromptActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        val plain = builder(context, CHANNEL_WINDOW)
            .setContentTitle("Something is waiting for you.")
            .setContentText("Tap to see it. Nobody else has been told.")
            .setOnlyAlertOnce(!alert).setContentIntent(answer).apply { if (left > 0) setTimeoutAfter(left) }.build()
        if (discreet) {
            manager(context).notify(key, WINDOW, plain)
            return
        }
        val note = builder(context, CHANNEL_WINDOW)
            .setContentTitle("Do you want to tell him yourself?")
            .setContentText("Something was flagged at $at.")
            .setStyle(Notification.BigTextStyle().bigText("Something was flagged at $at. $rest"))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(plain)
            .setOnlyAlertOnce(!alert)
            .apply { if (left > 0) setTimeoutAfter(left) }
            .setContentIntent(answer)
            .addAction(Notification.Action.Builder(null, "Tell him yourself", activity(context, 11, Links.window(window, contest = false))).build())
            .addAction(Notification.Action.Builder(null, "A false positive", activity(context, 12, Links.window(window, contest = true))).build())
        manager(context).notify(key, WINDOW, note.build())
    }

    fun windowsShowing(context: Context): Set<String> =
        manager(context).activeNotifications.filter { it.id == WINDOW }.mapNotNull { it.tag }.toSet()

    fun clearWindow(context: Context, key: String) = manager(context).cancel(key, WINDOW)

    fun stopped(context: Context, why: Store.Status) {
        manager(context).cancelAll()
        val (title, text) = Copy.ended(why)
        manager(context).notify(
            STOPPED,
            builder(context, CHANNEL_ASK).setContentTitle(title).setContentText(text)
                .setStyle(Notification.BigTextStyle().bigText(text))
                .setContentIntent(open(context)).setAutoCancel(true).build(),
        )
    }

    private fun builder(context: Context, channel: String): Notification.Builder {
        channels(context)
        return Notification.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notice)
            // Kept apart. Bundled by Android, a tap would open the app and not the thing tapped.
            .setGroup(channel)
            .setColor(context.getColor(R.color.steel))
    }

    private fun open(context: Context) = activity(context, 1, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

    private fun ask(context: Context) = activity(context, 2, Intent(context, MainActivity::class.java).setAction(MainActivity.ALLOW).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

    private fun activity(context: Context, code: Int, intent: Intent): PendingIntent =
        PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun manager(context: Context) = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
}

/** Pages on the web app. Answering happens there, where the ally is told. */
object Links {
    fun devices(): Intent = web("/devices")
    fun home(): Intent = web("/subject")
    fun terms(): Intent = web("/terms")
    fun privacy(): Intent = web("/privacy")

    fun window(window: org.json.JSONObject, contest: Boolean): Intent {
        val id = window.optString("id")
        return web(if (contest && id.isNotEmpty()) "/subject?contest=${Uri.encode(id)}" else "/subject")
    }

    private fun web(path: String) = Intent(Intent.ACTION_VIEW, Uri.parse(Config.BASE + path)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    fun open(from: Activity, intent: Intent) {
        try {
            from.startActivity(intent)
        } catch (_: android.content.ActivityNotFoundException) {
            android.widget.Toast.makeText(from, "No browser on this phone. Go to ${Config.BASE.removePrefix("https://")}", android.widget.Toast.LENGTH_LONG).show()
        }
    }
}
