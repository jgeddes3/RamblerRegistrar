package expo.modules.rambler

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/**
 * The Quick Settings tile for seat alerts: shows whether alerts are on and
 * how many classes are being watched, and a tap pauses or resumes them.
 *
 * The tile does not change anything itself. Pausing means taking this
 * phone's push address off the account, which needs the signed-in session
 * and a connection, and both live in JS. So a tap opens the app with an
 * address that says what was asked (seat-alerts-pause.js reads it), and JS
 * writes back the new state here for the tile to show.
 */
object SeatAlertsTile {
  private const val PREFS = "rambler_seat_alerts"
  private const val KEY_SIGNED_IN = "signedIn"
  private const val KEY_PAUSED = "paused"
  private const val KEY_WATCHING = "watching"

  data class State(val signedIn: Boolean, val paused: Boolean, val watching: Int)

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun read(context: Context): State {
    val p = prefs(context)
    return State(p.getBoolean(KEY_SIGNED_IN, false), p.getBoolean(KEY_PAUSED, false), p.getInt(KEY_WATCHING, 0))
  }

  /** JS reports the state; the tile redraws the next time it is visible. */
  fun save(context: Context, state: State) {
    prefs(context).edit()
      .putBoolean(KEY_SIGNED_IN, state.signedIn)
      .putBoolean(KEY_PAUSED, state.paused)
      .putInt(KEY_WATCHING, state.watching)
      .apply()
    try {
      TileService.requestListeningState(context, ComponentName(context, SeatAlertsTileService::class.java))
    } catch (e: Exception) {
      // The tile has not been added to Quick Settings: nothing to redraw.
    }
  }
}

class SeatAlertsTileService : TileService() {
  override fun onStartListening() {
    super.onStartListening()
    render()
  }

  override fun onClick() {
    super.onClick()
    val state = SeatAlertsTile.read(this)
    // Signed out: just open the app. Otherwise ask for the opposite of now.
    val address = if (!state.signedIn) {
      "ramblerregistrar://seat-alerts"
    } else {
      "ramblerregistrar://seat-alerts?pause=${if (state.paused) 0 else 1}"
    }
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(address))
      .setPackage(packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    val open = Runnable {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        startActivityAndCollapse(
          PendingIntent.getActivity(this, 2, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        )
      } else {
        @Suppress("DEPRECATION")
        startActivityAndCollapse(intent)
      }
    }
    if (isLocked) unlockAndRun(open) else open.run()
  }

  private fun render() {
    val tile = qsTile ?: return
    val state = SeatAlertsTile.read(this)
    val on = state.signedIn && !state.paused
    tile.label = "Seat alerts"
    tile.state = if (on) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      tile.subtitle = when {
        !state.signedIn -> "Open the app to sign in"
        state.paused -> "Paused"
        state.watching == 1 -> "Watching 1 class"
        state.watching > 1 -> "Watching ${state.watching} classes"
        else -> "On"
      }
    }
    tile.updateTile()
  }
}
