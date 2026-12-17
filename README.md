# Rambler Registrar

A course scheduling app built for Loyola University Chicago students. If you've ever struggled with LOCUS, juggled RateMyProfessor tabs while building your schedule, or wondered if you can actually make it from Cuneo Hall to Crown Center in 10 minutes — this is for you.

## What it does

**Pick your classes smarter.** Browse real Loyola courses with professor ratings from RateMyProfessor, see live seat availability from LOCUS, and get walk time estimates between buildings so you're not sprinting across campus.

**Track your degree.** Select your major and see which requirements you've knocked out and what's left. Supports all 230 Loyola programs — every major, minor, and degree type in the catalog.

**Know your campus.** Library hours, campus events, building locations, and dorm-to-class walk times — all in one place.

## How it works

The app pulls live data from several sources:
- **LOCUS** — Loyola's registration system. A Puppeteer scraper grabs course sections, times, rooms, and instructors.
- **RateMyProfessor** — Professor ratings matched to Loyola courses so you can see who's teaching what and how they're rated.
- **LibCal** — Real-time library hours for IC, Cudahy, and Lewis.
- **Localist** — Loyola's campus events feed.

Everything syncs to a backend server and caches locally on your phone so it works offline too.

## Tech

- **Mobile:** React Native + Expo
- **Backend:** Express.js + SQLite
- **Auth:** Firebase
- **Scraping:** Puppeteer (headless Chrome)

## Status

Backend infrastructure is built and working. UI is next.

## Home Screen widget (iOS)

A "Next Class" widget for the Home Screen and Lock Screen: the next class, where it is, when to leave, and how far it is from the class before it (with a warning when the gap is too short). Tapping it opens that day's map in the app, where every class has walking directions. In a Smart Stack it comes to the front by itself half an hour before it is time to leave or a class starts. It works from a small snapshot of the schedule that the app writes to storage the two share, so it keeps counting down without the app running.

| Piece | Where | Language |
|---|---|---|
| Snapshot of the schedule | `Rambler1/widget-snapshot.js` | JS |
| Hand-off to shared storage | `Rambler1/widget-bridge.js`, `Rambler1/modules/rambler-widget-bridge` | JS, Swift |
| "What is next", and the words shown | `Rambler1/targets/widget/_shared` | Swift (Foundation only) |
| The widget and its views | `Rambler1/targets/widget` | Swift (WidgetKit, SwiftUI) |
| Where a tap lands | `Rambler1/widget-link.js`, `Rambler1/screens/DayMapScreen.js` | JS |

A second widget, "Registration", counts down to the student's registration time and lists the classes to sign up for, the ones most likely to be full first, with the class numbers LOCUS asks for. Its data comes from `Rambler1/registration-plan.js`; its Swift is in the same folder as the Next Class widget's.

In the last two hours before the window, the same information also appears by itself on the Lock Screen and in the Dynamic Island as a running countdown (a Live Activity), then reads "Open now". The app asks iOS for it on any visit in the week before (`Rambler1/registration-activity.js`). On iOS 26 and later iOS starts it at the right time; on earlier versions it appears only if the app is opened in those last two hours.

There is no `ios/` folder in the repo. `expo prebuild` generates the Xcode project, and `@bacons/apple-targets` adds the widget target to it from `Rambler1/targets/widget`.

On iPhone the walk times between classes (the day map's transfer check, the widget's walk line, the Schedule tab's tight-gap warnings) come from Apple Maps' real walking routes when the phone has them, and from the straight-line estimate otherwise. `Rambler1/walk-times.js` asks once per pair of buildings and keeps the answers; the Swift is `Rambler1/modules/rambler-walk-routes`. The walk from home is still an estimate: routing it would send the home address's coordinates to Apple, which the Privacy Policy does not cover yet (`ROUTE_FROM_HOME` in `walk-times.js`).

**Siri, Shortcuts and Control Center.** "What's my next class?" and "When do I leave?" are answered aloud from the same snapshot, without opening the app; "Open today's map" opens the day map. On iOS 18 a Control Center button does the same, and can be put on the Action button. The intents are in `Rambler1/targets/widget/_shared/AppIntents.swift`; the sentences Siri speaks are in `SpokenAnswers.swift` beside it, and are tested. Everything in `_shared` is compiled into both the app and the widget extension.

**Testing on a phone.** `IOS_PHONE_TEST_LIST.md` is the checklist. Build with the `testflight` profile for testing: it adds a Test tools page under More that can treat a term as in session, pretend the registration window is hours away, and send a seat alert on demand (`Rambler1/test-tools.js`). The `production` profile, for the App Store, has none of it.

**Tests**

```
cd Rambler1
npm test              # the snapshot, the bridge, and that the names agree across JS, Swift and config
npm run test:swift    # the widget's own logic (needs a Mac with Xcode)
```

**What the Apple Developer account needs**

| What | Value |
|---|---|
| App Group | `group.com.johngeddes.ramblerregistrar` |
| App Groups capability on the app's App ID | `com.johngeddes.ramblerregistrar` |
| A new App ID for the widget, with the same App Group | `com.johngeddes.ramblerregistrar.widget` |
| Provisioning profiles | regenerated for the app (its entitlements changed), new for the widget |
| Team ID in `Rambler1/app.json` | `expo.ios.appleTeamId` (not set yet) |

`eas build` signed in to Apple does the first four by itself: it syncs capabilities with the entitlements in the config and registers the App Group and the widget's App ID. Set `EXPO_NO_CAPABILITY_SYNC=1` to stop it and do them by hand.

The app still installs on iOS 15.1; the widget is offered on iOS 17 and later.

## Project structure

```
Rambler1/       — Mobile app (React Native / Expo)
backend/        — Express server, LOCUS scraper, database
```
