package expo.modules.rambler

import android.content.Intent
import android.provider.AlarmClock
import java.util.Calendar

/**
 * A real alarm in the phone's clock app, a few minutes before registration.
 *
 * Android's clock alarms have a time of day, not a date: the alarm rings the
 * next time it is that time. JS (registration-alarm.js) only offers one when
 * that next time is registration, and the notification only carries the
 * button under the same condition (see [intentBefore]).
 */
object RegistrationAlarm {
  const val LEAD_MINUTES = 10 // matches registration-alarm.js ALARM_LEAD_MINUTES
  private const val DAY_MS = 24L * 60L * 60L * 1000L

  /** The request to the clock app. skipUi: set it without opening the clock app. */
  fun intent(hour: Int, minute: Int, label: String): Intent =
    Intent(AlarmClock.ACTION_SET_ALARM)
      .putExtra(AlarmClock.EXTRA_HOUR, hour)
      .putExtra(AlarmClock.EXTRA_MINUTES, minute)
      .putExtra(AlarmClock.EXTRA_MESSAGE, label)
      .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

  /**
   * The alarm for [LEAD_MINUTES] before a window, or null when a clock alarm
   * set now would ring on the wrong day: it has to be less than a day away
   * and still in the future.
   */
  fun intentBefore(opensAtMs: Long, label: String, nowMs: Long = System.currentTimeMillis()): Intent? {
    val atMs = opensAtMs - LEAD_MINUTES * 60L * 1000L
    val until = atMs - nowMs
    if (until <= 0 || until >= DAY_MS) return null
    val at = Calendar.getInstance().apply { timeInMillis = atMs }
    return intent(at.get(Calendar.HOUR_OF_DAY), at.get(Calendar.MINUTE), label)
  }
}
