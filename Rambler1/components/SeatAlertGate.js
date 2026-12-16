// SeatAlertGate — renders nothing; turns a tap on a seat alert into the alert
// SeatAlertBanner shows (seat-alert.js holds it).
//
// It covers both ways a tap arrives: the one that launched the app (read once
// auth has settled) and any tap while the app is running.
//
// Seat watches belong to an account. A tap that arrives with nobody signed in
// is dropped, not kept: otherwise an old alert would surface for whoever
// signs in on this phone next. Signing out clears the alert on screen too.
import { useEffect } from 'react';
import { useAppContext } from '../AppContext';
import { lastNotificationResponse, forgetLastNotificationResponse, onNotificationResponse } from '../push';
import { seatAlertFromResponse, claimResponse, setSeatAlert, clearSeatAlert } from '../seat-alert';

export default function SeatAlertGate() {
  const { user, authLoading } = useAppContext();
  const realUser = !!user && !user.isAnonymous;

  useEffect(() => {
    // Until auth settles there is no telling whether an account is signed in.
    if (authLoading) return undefined;
    if (!realUser) clearSeatAlert();

    const handle = (response) => {
      const alert = seatAlertFromResponse(response);
      if (!alert) return; // some other notification
      if (!claimResponse(alert)) return; // this tap was already handled
      forgetLastNotificationResponse();
      if (realUser) setSeatAlert(alert);
    };

    const launched = lastNotificationResponse();
    if (launched) handle(launched);
    return onNotificationResponse(handle);
  }, [authLoading, realUser]);

  return null;
}
