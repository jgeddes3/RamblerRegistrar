package expo.modules.rambler

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * The registration-day notification: pinned, counting down to the moment the
 * student's window opens, with their classes in the order to register, a
 * button to LOCUS, and one that sets a clock alarm ten minutes ahead.
 *
 * The words and the order come from JS (registration-day.js). What is native
 * here is what JS cannot do: a countdown that ticks without the app running
 * (Android's chronometer), and showing up on the day by itself (an alarm).
 *
 * Life of one notification:
 *   schedule()   JS hands over the content and when to start showing it
 *   alarm 1      at that time: post it, counting down
 *   alarm 2      when the window opens: post it again, now counting up, under
 *                the "is open" title
 *   time-out     KEEP_AFTER_MS after the window opens Android removes it
 * A reboot drops the alarms; the app sets them again the next time it opens.
 */
object RegistrationCountdown {
  const val CHANNEL_ID = "registration-day"
  private const val CHANNEL_NAME = "Registration day"
  const val NOTIFICATION_ID = 41027
  private const val ALARM_REQUEST = 41028
  private const val PREFS = "rambler_registration_day"
  private const val KEY_CONTENT = "content"
  private const val KEEP_AFTER_MS = 3L * 60L * 60L * 1000L // matches registration-day.js KEEP_AFTER_HOURS
  private const val MAX_LINES = 6
  private const val MAROON = 0xFFA30046.toInt()

  data class Content(
    val opensAtMs: Long,
    val showAtMs: Long,
    val title: String,
    val titleWhenOpen: String,
    val body: String,
    val lines: List<String>,
    val locusUrl: String
  ) {
    fun toJson(): String = JSONObject()
      .put("opensAtMs", opensAtMs)
      .put("showAtMs", showAtMs)
      .put("title", title)
      .put("titleWhenOpen", titleWhenOpen)
      .put("body", body)
      .put("lines", JSONArray(lines))
      .put("locusUrl", locusUrl)
      .toString()

    companion object {
      fun fromJson(text: String?): Content? {
        if (text.isNullOrEmpty()) return null
        return try {
          val o = JSONObject(text)
          val arr = o.optJSONArray("lines") ?: JSONArray()
          Content(
            opensAtMs = o.getLong("opensAtMs"),
            showAtMs = o.getLong("showAtMs"),
            title = o.getString("title"),
            titleWhenOpen = o.getString("titleWhenOpen"),
            body = o.optString("body", ""),
            lines = (0 until arr.length()).map { arr.getString(it) },
            locusUrl = o.optString("locusUrl", "https://locus.luc.edu")
          )
        } catch (e: Exception) {
          null
        }
      }
    }
  }

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun stored(context: Context): Content? = Content.fromJson(prefs(context).getString(KEY_CONTENT, null))

  private fun alarmIntent(context: Context): PendingIntent =
    PendingIntent.getBroadcast(
      context, ALARM_REQUEST, Intent(context, RegistrationCountdownReceiver::class.java),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

  private fun setAlarm(context: Context, atMs: Long) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    // Inexact on purpose: no exact-alarm permission to ask for, and being a
    // minute or two late to appear does not matter. The countdown itself is
    // exact because the chronometer counts to a fixed time.
    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, alarmIntent(context))
  }

  private fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    // Low importance: it sits in the shade and updates silently. The seat
    // alerts channel is the one that makes noise.
    val channel = NotificationChannel(CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_LOW)
    channel.description = "A countdown to your registration window, with your classes in the order to register."
    channel.setShowBadge(false)
    manager.createNotificationChannel(channel)
  }

  /**
   * Keep the content, and show it now or set the alarm that will.
   * Returns "shown", "scheduled", or "over" (the window closed long enough
   * ago that there is nothing to show; anything left over is removed).
   */
  fun schedule(context: Context, content: Content): String {
    val now = System.currentTimeMillis()
    if (now >= content.opensAtMs + KEEP_AFTER_MS) {
      cancel(context)
      return "over"
    }
    prefs(context).edit().putString(KEY_CONTENT, content.toJson()).apply()
    return if (now >= content.showAtMs) {
      post(context, content)
      "shown"
    } else {
      NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
      setAlarm(context, content.showAtMs)
      "scheduled"
    }
  }

  /** Draw the notification for this moment, and line up the next change. */
  fun post(context: Context, content: Content) {
    val now = System.currentTimeMillis()
    val keepUntil = content.opensAtMs + KEEP_AFTER_MS
    if (now >= keepUntil) {
      cancel(context)
      return
    }
    val open = now >= content.opensAtMs
    ensureChannel(context)

    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
    val immutable = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val locus = PendingIntent.getActivity(
      context, 1, Intent(Intent.ACTION_VIEW, Uri.parse(content.locusUrl)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), immutable
    )
    val title = if (open) content.titleWhenOpen else content.title

    val builder = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(R.drawable.ic_rambler_registration)
      .setColor(MAROON)
      .setContentTitle(title)
      .setContentText(content.body)
      .setOngoing(true)
      .setAutoCancel(false)
      .setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_EVENT)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      // The chronometer: counts down to the window, then up from it.
      .setShowWhen(true)
      .setWhen(content.opensAtMs)
      .setUsesChronometer(true)
      .setChronometerCountDown(!open)
      .setTimeoutAfter(keepUntil - now)
      .addAction(0, "Open LOCUS", locus)
    // Before it opens: one tap sets a clock alarm for ten minutes ahead of the
    // window. Only while such an alarm would ring on the right day.
    val alarm = RegistrationAlarm.intentBefore(content.opensAtMs, content.title, now)
    if (!open && alarm != null) {
      builder.addAction(0, "Set alarm", PendingIntent.getActivity(context, 3, alarm, immutable))
    }
    if (launch != null) {
      builder.setContentIntent(PendingIntent.getActivity(context, 0, launch, immutable))
    }

    if (content.lines.isEmpty()) {
      builder.setStyle(NotificationCompat.BigTextStyle().bigText(content.body))
    } else {
      val inbox = NotificationCompat.InboxStyle().setBigContentTitle(title)
      content.lines.take(MAX_LINES).forEach { inbox.addLine(it) }
      val extra = content.lines.size - MAX_LINES
      if (extra > 0) inbox.setSummaryText("and $extra more")
      builder.setStyle(inbox)
    }

    try {
      // Throws SecurityException on Android 13+ when notifications are not
      // allowed; then there is simply nothing to show.
      NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, builder.build())
    } catch (e: SecurityException) {
      return
    }
    // Come back when the window opens to switch the title and count up.
    if (!open) setAlarm(context, content.opensAtMs)
  }

  /** Remove the notification, its alarm and what was kept for it. */
  fun cancel(context: Context) {
    (context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager)?.cancel(alarmIntent(context))
    NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
    prefs(context).edit().remove(KEY_CONTENT).apply()
  }
}

/** The alarm lands here: draw whatever is due from what was kept. */
class RegistrationCountdownReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val content = RegistrationCountdown.stored(context) ?: return
    RegistrationCountdown.post(context, content)
  }
}
