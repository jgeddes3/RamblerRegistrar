package expo.modules.rambler

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * What JS can ask of the Android-only native code. JS side:
 * registration-day-android.js and seat-alerts-pause.js. Everything here is a
 * thin door onto RegistrationCountdown and SeatAlertsTile; the decisions
 * (what to say, when, whether alerts are paused) are made in JS.
 */
class RamblerAndroidModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("RamblerAndroid")

    // -> "shown" | "scheduled" | "over"
    AsyncFunction("scheduleRegistrationCountdown") {
        opensAtMs: Double, showAtMs: Double, title: String, titleWhenOpen: String,
        body: String, lines: List<String>, locusUrl: String ->
      RegistrationCountdown.schedule(
        context,
        RegistrationCountdown.Content(
          opensAtMs = opensAtMs.toLong(),
          showAtMs = showAtMs.toLong(),
          title = title,
          titleWhenOpen = titleWhenOpen,
          body = body,
          lines = lines,
          locusUrl = locusUrl
        )
      )
    }

    AsyncFunction("cancelRegistrationCountdown") {
      RegistrationCountdown.cancel(context)
      true
    }

    // What is kept for the notification, as JSON, or null. For checking the hand-off.
    AsyncFunction("storedRegistrationCountdown") {
      RegistrationCountdown.stored(context)?.toJson()
    }

    // Ask the phone's clock app for an alarm (registration-alarm.js).
    // -> false when nothing on the phone takes alarms.
    AsyncFunction("setClockAlarm") { hour: Int, minute: Int, label: String ->
      try {
        val intent = RegistrationAlarm.intent(hour, minute, label)
        (appContext.currentActivity ?: context).startActivity(intent)
        true
      } catch (e: android.content.ActivityNotFoundException) {
        false
      }
    }

    // What the Quick Settings tile should show (seat-alerts-pause.js).
    AsyncFunction("setSeatAlertsTile") { signedIn: Boolean, paused: Boolean, watching: Int ->
      SeatAlertsTile.save(context, SeatAlertsTile.State(signedIn, paused, watching))
      true
    }
  }
}
