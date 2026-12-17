# iOS phone test list

Seven iOS pieces were built on the Mac and have never run on a phone. This is the list to work through once a TestFlight build installs. Each line says what to do and what should happen. If a line fails, note its number and send a screenshot.

Written 2026-12-17, against `main` after the Siri and Shortcuts merge. Updated the same day for the Test tools page and for the launch fix (section 0).

## Before you start

**The build has to go through first.** Run this from `Rambler1` on `main`, sign in with your Apple ID when asked, and let EAS create a new distribution certificate and new provisioning profiles for the app and the widget:

```
npx eas-cli build --platform ios --profile testflight --auto-submit
```

Use the `testflight` profile for testing. It is the same app with one addition: a **Test tools** page under More, which the `production` profile (the one for the App Store) does not have.

This is the first time the whole app is compiled with the three Swift pieces in it (the widget bridge, the walking-times module, and the shared files in `targets/widget/_shared`). If the build fails, send the log: that is test zero.

**What the phone needs**

| To test | iOS version |
|---|---|
| The app, notifications, leave-by reminders | 15.1 or later |
| Siri and Shortcuts | 16.4 or later |
| Both widgets | 17 or later |
| Control Center button, Action button | 18 or later |
| Countdown that starts by itself | 26 or later |

**What the account needs**

- Signed in, with a home address saved in Profile.
- A schedule for the term in session with at least two classes on one day, in different buildings on the same campus. The walk checks need that pair.
- A schedule the app treats as running now. It treats Fall 2026 as over after December 20 and Spring 2027 as starting January 10, and between those dates the Next Class widget and Siri correctly say there are no more classes. To test in the break, open More, Test tools, and under "Term in session" choose the term your schedule is saved for.

**Test tools (More, Test tools)**

| Switch | What it does |
|---|---|
| Term in session | Treats the chosen term as running now, for the widgets, reminders, day map page and Siri. |
| Registration opens | Pretends your window opens in 2 hours 3 minutes, in 10 minutes, or tomorrow, for the Registration widget and the countdown. |
| Send a test seat alert | Sends this phone, 5 seconds later, the alert a real open seat would, with its two buttons. |
| Turn everything off | Back to the real date and your real time. |

Home's "today" card, Profile and the fill warnings keep the real date and the real time, so expect them to disagree with the widgets while a switch is on. Turn everything off when you finish.

## 0. The app opens

Build 10 never got past its logo. The cause is fixed (a missing reminders text made a calendar library fail as the app started), and the app can no longer sit on the logo without saying why.

- [ ] 0.1 Open the app. It reaches the login page or your Home tab within a few seconds.
- [ ] 0.2 Open it in Airplane Mode. Under the logo a bar appears with a line such as "Signing in", then the app opens anyway within about 20 seconds. A logo with no bar for more than 15 seconds is a failure.
- [ ] 0.3 If you ever see "Rambler Registrar could not start" or "Something went wrong", send me a picture of it: the last lines say what failed.

## 1. Notification fixes

Seat alerts only arrive when a watched class goes from closed to open, which can't be forced. To test on demand, add a class to your schedule, then tap "Send a test seat alert" in Test tools and go to the Home Screen or lock the phone. It arrives 5 seconds later, built the same way as a real one. (It is sent by the phone to itself, so it does not test delivery from the server.)

- [ ] 1.1 Tap the alert with the app closed. The app opens and a green banner under the top bar repeats the alert and says when it was sent.
- [ ] 1.2 Tap "View section" on the banner. That section opens in the course pop-up. Close it; the banner is still there.
- [ ] 1.3 Tap "Open LOCUS" on the banner. LOCUS opens in the browser.
- [ ] 1.4 Dismiss the banner with the X. It goes away and stays away.
- [ ] 1.5 Open Profile, then tap a second alert from Notification Center. Closing Profile shows the banner. The app must not freeze.
- [ ] 1.6 Long-press an alert. Two buttons show: "Open LOCUS" and "Stop watching".
- [ ] 1.7 Press "Stop watching". The app opens and a message says it stopped, with Undo. The class is gone from the Watching list on the Schedule tab. Undo puts it back.
- [ ] 1.8 Sign out, then tap an old alert. The app opens on the login page with no banner, and none appears after signing in.

Leave-by reminders:

- [ ] 1.9 In Profile, under the home address, turn on "Leave-by reminders". iOS asks for notification permission the first time.
- [ ] 1.10 A line under the switch says when the next reminder is. Compare it with the "Leave home by" time on the day map: the reminder should be 10 minutes earlier.
- [ ] 1.11 Wait for one. It arrives 10 minutes before the leave-by time and names the class and building.
- [ ] 1.12 Remove a class that had a reminder, then check the line under the switch again. It moves to the next class day.
- [ ] 1.13 Turn the switch off, or sign out. No reminder arrives the next morning.

Real seat alerts only get buttons after `backend/watch-poller.js` is redeployed and the backend restarted.

## 2. Next Class widget

- [ ] 2.1 Long-press the Home Screen, tap Edit, Add Widget, and search for Rambler Registrar. "Next Class" is offered in small and medium.
- [ ] 2.2 Add the small one. It shows the next class, its start time, and the building and room.
- [ ] 2.3 Before the first class of a day, it shows "Leave by" with a time. That time matches the day map.
- [ ] 2.4 Add the medium one. The right side lists the later classes that day.
- [ ] 2.5 Add it to the Lock Screen (Customize, Lock Screen, Add Widgets). The rectangle shows class, time, and leave-by or room.
- [ ] 2.6 During a class it says "NOW" and "Until" with the end time, without the app being opened.
- [ ] 2.7 Between two classes in different buildings it shows a walk line such as "8 min walk". If the gap is shorter than the walk it turns amber and says "Tight".
- [ ] 2.8 Add or remove a class in the app, then go to the Home Screen. The widget changes within a few seconds.
- [ ] 2.9 Tap the widget. The app opens on that day's map with the class tagged "Next" or "Now".
- [ ] 2.10 Tap "Directions" on a class. Apple Maps opens with walking directions to the building.
- [ ] 2.11 Sign out. The widget changes to "Open the app and sign in to see your next class."
- [ ] 2.12 Switch the phone to dark mode. The widget is readable.

Smart Stack:

- [ ] 2.13 Drag the widget onto another widget to make a stack, and leave a different widget showing. About half an hour before a class, the stack should turn to Next Class by itself. iOS decides this, so it may not happen every time; try it across two or three classes before calling it a failure.

## 3. Apple Maps walking times

- [ ] 3.1 On the Schedule tab, open the day map for a day with two classes in different buildings. After a moment the line "Walking times from Apple Maps." appears under the classes.
- [ ] 3.2 The minutes shown for that walk look right for the real path between the buildings.
- [ ] 3.3 Turn on airplane mode, force-quit and reopen the app, and open the same map. The times are still there (they are kept on the phone) and nothing errors.
- [ ] 3.4 The Next Class widget's walk line shows the same minutes as the map.
- [ ] 3.5 The "Leave home by" time has not changed. Routing from home is switched off until the updated Privacy Policy is live.

## 4. Registration widget

- [ ] 4.1 Add the "Registration" widget from the gallery, small and medium.
- [ ] 4.2 It shows the term, a day count, and the day and time. If you have not entered your own time in Profile it says "Estimate. Check LOCUS."
- [ ] 4.3 Enter your own time under "My registration opens" in Profile. The widget changes to it and the estimate note goes away.
- [ ] 4.4 The medium size lists your classes for that term in order. With sections on the schedule each row leads with its class number; with only planned courses it shows course codes.
- [ ] 4.5 Tap the widget. The app opens on the Schedule tab.
- [ ] 4.6 Add it to the Lock Screen. It shows the term, the day count and the time.

## 5. Siri and Shortcuts

- [ ] 5.1 Open the Shortcuts app and search for Rambler Registrar. Three actions are listed: next class, when to leave, and today's map.
- [ ] 5.2 Say "Hey Siri, what's my next class in Rambler Registrar?" Siri answers aloud with the class, time and place, and the app does not open.
- [ ] 5.3 Ask during a class. Siri says which class you are in, until when, and what is next.
- [ ] 5.4 Say "When do I leave in Rambler Registrar?" before the first class of the day. Siri gives the leave-by time and the walk.
- [ ] 5.5 Ask the same between two classes. Siri describes the walk from the last class, and says so if it will be tight.
- [ ] 5.6 Force-quit the app, then say "Open today's map in Rambler Registrar." The app opens and lands on the day map.
- [ ] 5.7 Do 5.6 again with the app already open on another tab. It moves to the day map.
- [ ] 5.8 Sign out and ask for the next class. Siri says to open the app and sign in.

## 6. Control Center button (iOS 18 or later)

- [ ] 6.1 Open Control Center, long-press the background, tap "Add a Control", and search for Rambler Registrar. "Today's map" is offered.
- [ ] 6.2 Add it and tap it. The app opens on the day map.
- [ ] 6.3 In Settings, Action Button, choose Controls and pick "Today's map". Pressing the Action button opens the day map.

## 7. Lock Screen and Dynamic Island countdown

The real countdown only appears in the week before your registration time, which for Fall 2027 is the week of April 12, 2027. Use Test tools, "Registration opens", to see it now.

On iOS 26 or later:

- [ ] 7.1 Choose "In 2 hours 3 minutes", then close the app. Nothing visible happens yet.
- [ ] 7.2 About 3 minutes later, with the app still closed, a banner appears on the Lock Screen with a running clock and your first four classes. The first time, iOS asks whether to allow it.
- [ ] 7.3 On a phone with a Dynamic Island, the clock shows in the island while the phone is unlocked.
- [ ] 7.4 Choose "In 10 minutes" instead. The banner appears straight away, and 10 minutes later it changes to "Open now".
- [ ] 7.5 Choose "In 2 hours 3 minutes", then before the banner appears choose "Tomorrow". No banner appears at the first time. A banner at the old time, or two banners, is a failure I could not rule out from here.
- [ ] 7.6 Choose "The real time". Any banner goes away.

On iOS 17 to 25:

- [ ] 7.7 Choose "In 10 minutes" with the app open. The banner appears then. "In 2 hours 3 minutes" shows nothing until the app is opened again inside the last two hours.

The Registration widget follows the same switch: with "Tomorrow" it counts a day and shows a running clock in the last 24 hours.

## 8. Things that should not have changed

- [ ] 8.1 Sign up, sign in, sign out and delete a test account. Each works as before.
- [ ] 8.2 The Schedule, Search, Progress and More tabs open and scroll normally.
- [ ] 8.3 If an iPhone on iOS 15 or 16 is available: the app installs and runs, and simply offers no widgets.
