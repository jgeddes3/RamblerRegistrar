// SeatAlertGate — renders nothing; turns a tap on a seat alert into the alert
// SeatAlertBanner shows (seat-alert.js holds it).
//
// It covers both ways a tap arrives: the one that launched the app (read once
// auth has settled) and any tap while the app is running.
//
// A seat alert has two buttons (push.js registers them). Both open the app
// and land here:
//   Open LOCUS     shows the banner and opens LOCUS in the browser.
//   Stop watching  removes the watch and says so, with Undo. No banner: the
//                  user just said they are done with this section.
//
// Seat watches belong to an account. A tap that arrives with nobody signed in
// is dropped, not kept: otherwise an old alert would surface for whoever
// signs in on this phone next. Signing out clears the alert on screen too.
import { useEffect, useRef } from 'react';
import { Linking } from 'react-native';
import { useAppContext } from '../AppContext';
import { lastNotificationResponse, forgetLastNotificationResponse, onNotificationResponse } from '../push';
import { addWatch, removeWatch } from '../firestore-data';
import {
  seatAlertFromResponse, claimResponse, setSeatAlert, clearSeatAlert, getSeatAlert, seatAlertLabel,
  ACTION_OPEN_LOCUS, ACTION_STOP_WATCHING, LOCUS_URL,
} from '../seat-alert';
import { useToast } from './ui/Toast';
import showAlert from '../alert';

const capitalized = (text) => text.charAt(0).toUpperCase() + text.slice(1);

export default function SeatAlertGate() {
  const { user, authLoading } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  // The toast context changes with every toast; a ref keeps the effect below
  // from re-running (and re-reading the launch tap) each time one shows.
  const toast = useToast();
  const showToastRef = useRef(toast.show);
  showToastRef.current = toast.show;

  useEffect(() => {
    // Until auth settles there is no telling whether an account is signed in.
    if (authLoading) return undefined;
    if (!uid) clearSeatAlert();

    const stopWatching = async (alert) => {
      const label = seatAlertLabel(alert);
      const res = await removeWatch(uid, alert.classNumber); // null = failed
      if (!res) {
        showAlert("Couldn't stop watching", `${capitalized(label)} is still watched. You can stop watching it on the Schedule tab.`);
        return;
      }
      // A banner for the same section would now offer a watch that is gone.
      const shown = getSeatAlert();
      if (shown && shown.classNumber === alert.classNumber && shown.termCode === alert.termCode) clearSeatAlert();
      showToastRef.current({
        message: `Stopped watching ${label}.`,
        actionLabel: 'Undo',
        onAction: async () => {
          const back = await addWatch(uid, alert.termCode, alert.classNumber);
          if (!back) showAlert("Couldn't undo", `${capitalized(label)} is no longer watched. You can watch it again from Search.`);
        },
      });
    };

    const handle = (response) => {
      const alert = seatAlertFromResponse(response);
      if (!alert) return; // some other notification
      if (!claimResponse(alert)) return; // this tap was already handled
      forgetLastNotificationResponse();
      if (!uid) return;
      if (alert.action === ACTION_STOP_WATCHING) {
        stopWatching(alert);
        return;
      }
      setSeatAlert(alert);
      if (alert.action === ACTION_OPEN_LOCUS) Linking.openURL(LOCUS_URL).catch(() => {});
    };

    const launched = lastNotificationResponse();
    if (launched) handle(launched);
    return onNotificationResponse(handle);
  }, [authLoading, uid]);

  return null;
}
