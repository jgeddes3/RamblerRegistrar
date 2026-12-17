// App.js
import React, { useEffect, useState, useCallback } from 'react';
import { View, ActivityIndicator } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { NavigationContainer, useNavigation } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';

import { initDatabase } from './Database';
import { ensureAnonymousSignIn, signOut } from './auth';
import { setupNotificationHandler, setupSeatAlertCategory, registerAndSaveToken } from './push';
import { initWalkTimes } from './walk-times';
import { TEST_TOOLS_BUILD, hydrateTestTools } from './test-tools';
import { runStartup, startupProgress, STARTUP_LIMITS_MS } from './startup';
import StartupScreen from './components/StartupScreen';
import { hideLaunchScreen } from './components/StartupFailure';
import AppErrorBoundary, { QuietBoundary } from './components/AppErrorBoundary';
import TestToolsScreen from './screens/TestToolsScreen';
import SeatAlertGate from './components/SeatAlertGate';
import DeviceScheduleGate from './components/DeviceScheduleGate';
import CalendarSyncGate from './components/CalendarSyncGate';
import RegistrationWidgetGate from './components/RegistrationWidgetGate';
import RegistrationDayGate from './components/RegistrationDayGate';
import SeatWatchWidgetGate from './components/SeatWatchWidgetGate';
import SeatAlertBanner from './components/SeatAlertBanner';
import SeatAlertsPauseGate from './components/SeatAlertsPauseGate';
import { hydrateSeatAlertsPause } from './seat-alerts-pause';
import AsyncStorage from '@react-native-async-storage/async-storage';
import WidgetLinkGate from './components/WidgetLinkGate';
import ShortcutGate, { startAppShortcuts } from './components/ShortcutGate';
import DayMapScreen from './screens/DayMapScreen';
import { AppProvider, useAppContext } from './AppContext';
import { saveUserProfile } from './firestore-data';
import { POLICY_VERSION } from './privacy-policy-content';
import { TERMS_VERSION, TERMS_TITLE, TERMS_SECTIONS } from './terms-content';
import showAlert from './alert';
import { resolveRegistrationTerm } from './term';
import { afterModalDismiss } from './modal-sequencing';
import TopBar from './components/TopBar';
import PendingSaveBanner from './components/PendingSaveBanner';
import { ToastProvider, ToastHost } from './components/ui/Toast';
import MenuOverlay from './components/MenuOverlay';
import PrivacyPolicyModal from './components/PrivacyPolicyModal';
import useDataSaleOptOut from './components/ui/useDataSaleOptOut';
import ProfileScreen from './screens/ProfileScreen';

// Auth screens
import Login from './Login';
import ProgramSelect from './ProgramSelect';
import CourseSelect from './CourseSelect';
import PreferenceQuiz from './PreferenceQuiz';
import AccountSetup from './AccountSetup';
import QuizResults from './screens/QuizResults';
import SchedulingPrefs from './screens/SchedulingPrefs';

// Main tab screens
import Home from './Home';
import ScheduleScreen from './screens/ScheduleScreen';
import SearchScreen from './screens/SearchScreen';
import ProgressScreen from './screens/ProgressScreen';
import MoreScreen from './screens/MoreScreen';
import PlanningScreen from './screens/PlanningScreen';
import ImportScreen from './screens/ImportScreen';
import RomeScreen from './screens/RomeScreen';
import FastestFillingScreen from './screens/FastestFillingScreen';
import BookARideScreen from './screens/BookARideScreen';
import MajorsMinorsScreen from './screens/MajorsMinorsScreen';
import MapScreen from './screens/MapScreen';
import LibraryScreen from './screens/LibraryScreen';
import EventsScreen from './screens/EventsScreen';
import PhoenixScreen from './screens/PhoenixScreen';
import { STONE, FONT, FONT_SEMI, MAROON } from './theme';

// The launch screen stays up until the first thing of ours is drawn
// (StartupScreen, below), not until the app is ready: see startup.js.
try {
  const holding = SplashScreen.preventAutoHideAsync();
  if (holding && typeof holding.catch === 'function') holding.catch(() => {});
} catch (e) {
  // No launch screen to hold (web).
}

// What the phone is told once, as the app loads. Each is written never to
// throw; none of them is needed to open the app, so if one does throw anyway
// the app starts without it instead of not starting.
const atLaunch = (name, run) => {
  try {
    const pending = run();
    if (pending && typeof pending.catch === 'function') pending.catch(() => {});
  } catch (e) {
    console.error(`[app] ${name} was skipped at launch:`, e);
  }
};
// Foreground notification display (no-op on web; see push.js).
atLaunch('notification display', () => setupNotificationHandler());
// The buttons under a seat alert (no-op on web).
atLaunch('seat alert buttons', () => setupSeatAlertCategory());
// Real walking times from Apple Maps, where the phone can get them: from
// here on the commute math uses them when it has them.
atLaunch('walking times', () => initWalkTimes(AsyncStorage));
// Test builds only: what a tester chose last time (a no-op in the store app).
atLaunch('test tools', () => hydrateTestTools(AsyncStorage));
// The shortcuts under the app icon (components/ShortcutGate.js).
atLaunch('app shortcuts', () => startAppShortcuts());

const Stack = createStackNavigator();
const Tab = createBottomTabNavigator();

// =============================================================================
// AUTH STACK — No top bar, no bottom tabs (onboarding flow)
// =============================================================================
const AuthStack = () => (
  <Stack.Navigator
    screenOptions={{
      headerShown: false,
      gestureEnabled: false,
      animationEnabled: false,
      // flex: 1 keeps a card the height of the window on web; without it the
      // card grows to its content and the screen cannot scroll.
      cardStyle: { flex: 1, backgroundColor: 'transparent' },
    }}
  >
    <Stack.Screen name="Login" component={Login} />
    <Stack.Screen name="ProgramSelect" component={ProgramSelect} />
    <Stack.Screen name="CourseSelect" component={CourseSelect} />
    <Stack.Screen name="PreferenceQuiz" component={PreferenceQuiz} />
    <Stack.Screen name="QuizResults" component={QuizResults} />
    <Stack.Screen name="SchedulingPrefs" component={SchedulingPrefs} />
    <Stack.Screen name="AccountSetup" component={AccountSetup} />
  </Stack.Navigator>
);

// =============================================================================
// TAB ICON — Ionicons, focused/unfocused variants
// =============================================================================
const TAB_ICONS = {
  Home: { focused: 'home', unfocused: 'home-outline' },
  Schedule: { focused: 'calendar', unfocused: 'calendar-outline' },
  Search: { focused: 'search', unfocused: 'search-outline' },
  Progress: { focused: 'stats-chart', unfocused: 'stats-chart-outline' },
  More: { focused: 'ellipsis-horizontal', unfocused: 'ellipsis-horizontal-outline' },
};

const TabIcon = ({ label, focused }) => {
  const icons = TAB_ICONS[label] || { focused: 'apps', unfocused: 'apps-outline' };
  return (
    <Ionicons
      name={focused ? icons.focused : icons.unfocused}
      size={22}
      color={focused ? MAROON : '#8e8e93'}
    />
  );
};

// =============================================================================
// MORE STACK — Hub screen + campus sub-screens (Map / Library / Events)
// =============================================================================
const MoreStack = () => (
  <Stack.Navigator
    screenOptions={{
      headerTintColor: MAROON,
      headerTitleStyle: {
        fontFamily: FONT,
        fontSize: 22,
        color: MAROON,
      },
      headerShadowVisible: false,
      headerStyle: { backgroundColor: '#FFFFFF' },
      headerBackTitleVisible: false,
      cardStyle: { flex: 1, backgroundColor: '#FFFFFF' },
    }}
  >
    <Stack.Screen name="MoreHome" component={MoreScreen} options={{ headerShown: false }} />
    <Stack.Screen name="Planning" component={PlanningScreen} options={{ title: 'Planning' }} />
    <Stack.Screen name="Import" component={ImportScreen} options={{ title: 'Import from LOCUS' }} />
    <Stack.Screen name="Rome" component={RomeScreen} options={{ title: 'Should I apply to Rome?' }} />
    <Stack.Screen name="MajorsMinors" component={MajorsMinorsScreen} options={{ title: 'Majors & Minors', headerShown: false }} />
    <Stack.Screen name="FastestFilling" component={FastestFillingScreen} options={{ title: 'Fills Fast' }} />
    <Stack.Screen name="BookARide" component={BookARideScreen} options={{ title: 'Book a Ride' }} />
    <Stack.Screen name="Map" component={MapScreen} options={{ title: 'Campus Map' }} />
    {/* Testers' switches. The route exists only in test builds (test-tools.js). */}
    {TEST_TOOLS_BUILD ? (
      <Stack.Screen name="TestTools" component={TestToolsScreen} options={{ title: 'Test tools' }} />
    ) : null}
    {/* Where a tap on the Home Screen widget lands (WidgetLinkGate). */}
    <Stack.Screen name="DayMap" component={DayMapScreen} options={{ title: "Today's Map" }} />
    <Stack.Screen name="Library" component={LibraryScreen} options={{ title: 'Library Hours' }} />
    <Stack.Screen name="Events" component={EventsScreen} options={{ title: 'Campus Events' }} />
    <Stack.Screen name="Phoenix" component={PhoenixScreen} options={{ title: 'Loyola Phoenix' }} />
    {/* Quiz retake (signed-in relaunch of the onboarding quiz; SchedulingPrefs
        detects the logged-in state and returns to MoreHome when done) */}
    <Stack.Screen name="PreferenceQuiz" component={PreferenceQuiz} options={{ headerShown: false }} />
    <Stack.Screen name="QuizResults" component={QuizResults} options={{ headerShown: false }} />
    <Stack.Screen name="SchedulingPrefs" component={SchedulingPrefs} options={{ headerShown: false }} />
  </Stack.Navigator>
);

// =============================================================================
// MAIN TABS — Top bar + bottom tab navigation (post-login)
// =============================================================================
const MainTabs = () => {
  const [menuVisible, setMenuVisible] = useState(false);
  const [profileVisible, setProfileVisible] = useState(false);
  // Root navigation object (falls back to the container ref since MainTabs
  // is rendered inside NavigationContainer but outside any screen).
  const navigation = useNavigation();

  const handleMenuNavigate = (tabName, params) => {
    navigation.navigate(tabName, params);
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
      <TopBar
        onMenuPress={() => setMenuVisible(true)}
        onProfilePress={() => setProfileVisible(true)}
      />
      <PendingSaveBanner />
      <SeatAlertBanner />
      {/* Pausing seat alerts (the Android Quick Settings tile), and the notice while paused. */}
      <SeatAlertsPauseGate />
      <WidgetLinkGate />
      <ShortcutGate />
      <Tab.Navigator
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarIcon: ({ focused }) => <TabIcon label={route.name} focused={focused} />,
          tabBarActiveTintColor: MAROON,
          tabBarInactiveTintColor: STONE,
          tabBarLabelStyle: {
            fontFamily: FONT_SEMI,
            fontSize: 14,
          },
          tabBarItemStyle: {
            paddingBottom: 14,
          },
          tabBarStyle: {
            height: 90,
            paddingTop: 6,
            backgroundColor: '#FFFFFF',
            borderTopWidth: 1,
            borderTopColor: '#E0E0E0',
          },
        })}
      >
        <Tab.Screen name="Home" component={Home} />
        <Tab.Screen name="Schedule" component={ScheduleScreen} />
        <Tab.Screen name="Search" component={SearchScreen} />
        <Tab.Screen name="Progress" component={ProgressScreen} />
        <Tab.Screen name="More" component={MoreStack} />
      </Tab.Navigator>

      <MenuOverlay
        visible={menuVisible}
        onClose={() => setMenuVisible(false)}
        onNavigate={handleMenuNavigate}
      />
      <ProfileScreen
        visible={profileVisible}
        onClose={() => setProfileVisible(false)}
      />
    </View>
  );
};

// =============================================================================
// PUSH TOKEN GATE — Renders nothing; watches auth via AppContext and, once a
// signed-in NON-anonymous user appears, fire-and-forgets push registration
// (which saves users/{uid}.expoPushToken). registerAndSaveToken never throws
// and resolves null on web/simulator/denied-permission/no-EAS-projectId, so
// this is safe in every environment including Expo Go.
// =============================================================================
const PushTokenGate = () => {
  const { user } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;

  useEffect(() => {
    if (!uid) return undefined;
    let active = true;
    // Not while seat alerts are paused on this phone: pausing took its push
    // address off the account, and registering here would undo that on the
    // next launch (seat-alerts-pause.js).
    hydrateSeatAlertsPause(AsyncStorage, uid).then((paused) => {
      if (active && !paused) registerAndSaveToken(uid);
    });
    return () => { active = false; };
  }, [uid]);

  return null;
};

// =============================================================================
// LEGAL CONSENT GATE — blocking gate for signed-in accounts that have not
// recorded acceptance of the CURRENT Terms of Service and Privacy Policy
// versions (terms-content.js / privacy-policy-content.js). Terms shows first,
// then Privacy; each acceptance is stamped separately on users/{uid}
// (termsVersion / privacyPolicyVersion). Covers accounts from before the
// Terms requirement existed and every future version bump. Anonymous browsers
// are never gated, and neither is a session whose profile could not be read
// (version === undefined) — never lock users out over a transient read
// failure.
// =============================================================================
const LegalConsentGate = () => {
  const {
    user,
    privacyPolicyVersion, setPrivacyPolicyVersion,
    termsVersion, setTermsVersion,
  } = useAppContext();
  const [saving, setSaving] = useState(false);
  // The opt-out switch sits on both documents: agreeing and opting out are
  // separate choices, and the second shouldn't need a trip to Profile.
  const optOut = useDataSaleOptOut();

  const realUser = !!user && !user.isAnonymous;
  const needsTerms =
    realUser && termsVersion !== undefined && termsVersion !== TERMS_VERSION;
  const needsPrivacy =
    realUser && privacyPolicyVersion !== undefined && privacyPolicyVersion !== POLICY_VERSION;

  const acceptTerms = async () => {
    if (saving) return;
    setSaving(true);
    const res = await saveUserProfile(user.uid, { termsVersion: TERMS_VERSION });
    setSaving(false);
    if (res) {
      setTermsVersion(TERMS_VERSION);
    } else {
      showAlert('Could not save', 'Your acceptance did not reach the server. Check your connection and try again.');
    }
  };

  const acceptPrivacy = async () => {
    if (saving) return;
    setSaving(true);
    const res = await saveUserProfile(user.uid, { privacyPolicyVersion: POLICY_VERSION });
    setSaving(false);
    if (res) {
      setPrivacyPolicyVersion(POLICY_VERSION);
    } else {
      showAlert('Could not save', 'Your acceptance did not reach the server. Check your connection and try again.');
    }
  };

  // Declining signs the user out, and signOut fires onAuthChange -> AppContext
  // resets -> AuthStack replaces MainTabs, which unmounts this gate. Take the
  // consent modal down FIRST and let it finish dismissing: unmounting a native
  // Modal that is still presented is the iOS dead-overlay freeze (see
  // modal-sequencing.js).
  const [declining, setDeclining] = useState(false);
  const declineWith = (docName) => () => {
    setDeclining(true);
    afterModalDismiss(async () => {
      try {
        await signOut();
      } catch (e) {
        setDeclining(false); // still signed in: bring the gate back
        return;
      }
      showAlert('Signed out', `Using an account requires accepting the ${docName}. You can sign back in and accept any time.`);
    });
  };

  return (
    <>
      <PrivacyPolicyModal
        visible={needsTerms && !declining}
        mode="consent"
        title={TERMS_TITLE}
        sections={TERMS_SECTIONS}
        agreeLabel="I agree to the Terms of Service"
        onAccept={acceptTerms}
        onDecline={declineWith('Terms of Service')}
        optOut={optOut.optedOut}
        onOptOutChange={optOut.available ? optOut.setOptedOut : undefined}
      />
      <PrivacyPolicyModal
        visible={!needsTerms && needsPrivacy && !declining}
        mode="consent"
        onAccept={acceptPrivacy}
        onDecline={declineWith('Privacy Policy')}
        optOut={optOut.optedOut}
        onOptOutChange={optOut.available ? optOut.setOptedOut : undefined}
      />
    </>
  );
};

// =============================================================================
// ROOT — Switches between Auth and Main based on login state
// =============================================================================
const RootNavigator = () => {
  const { isLoggedIn, authLoading } = useAppContext();

  // Still checking Firebase auth state. Show that something is happening:
  // a bare maroon screen looked like a hang.
  if (authLoading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" color="#FFFFFF" />
      </View>
    );
  }

  return isLoggedIn ? (
    <>
      <MainTabs />
      <LegalConsentGate />
    </>
  ) : (
    <AuthStack />
  );
};

// =============================================================================
// APP — Font loading, DB init, providers
// =============================================================================
const App = () => {
  const [fontsLoaded, fontError] = useFonts({
    'CormorantGaramond-Regular': require('./assets/Fonts/CormorantGaramond-Regular.ttf'),
    // Real weights for headings (Android can't synthesize bold on custom fonts)
    'CormorantGaramond-Medium': require('./assets/Fonts/CormorantGaramond-Medium.ttf'),
    'CormorantGaramond-SemiBold': require('./assets/Fonts/CormorantGaramond-SemiBold.ttf'),
    'CormorantGaramond-Italic': require('./assets/Fonts/CormorantGaramond-Italic.ttf'),
  });
  // { signIn, catalog, fonts }: where each startup step has got to (startup.js).
  const [statuses, setStatuses] = useState({});
  const setStep = useCallback((key, status) => {
    setStatuses((prev) => (prev[key] === status ? prev : { ...prev, [key]: status }));
  }, []);

  useEffect(() => {
    // Anonymous sign-in first (Firestore catalog reads require auth — anonymous
    // counts), then open the local sqlite cache. Each step has a time limit
    // and neither can stop the app opening: an offline launch still boots
    // from the cached catalog, and the sqlite cache is an optimization
    // (Firestore is the source of truth; it also doesn't exist on web).
    runStartup({
      signIn: ensureAnonymousSignIn,
      // Not waited for: settle which term has sections before the user
      // reaches Schedule/Search, without holding up the launch for it.
      afterSignIn: resolveRegistrationTerm,
      openCatalog: initDatabase,
      onStep: setStep,
    }).then((results) => {
      if (results.catalog.status === 'failed') {
        console.error('Database init failed (continuing without local cache):', results.catalog.error);
      }
    });
  }, [setStep]);

  // The typeface: loaded, failed (the app runs on the system font), or still
  // not there when its time is up.
  useEffect(() => {
    if (fontsLoaded) { setStep('fonts', 'done'); return undefined; }
    if (fontError) { setStep('fonts', 'failed'); return undefined; }
    const timer = setTimeout(() => setStep('fonts', 'slow'), STARTUP_LIMITS_MS.fonts);
    return () => clearTimeout(timer);
  }, [fontsLoaded, fontError, setStep]);

  if (!startupProgress(statuses).ready) {
    // Takes the launch screen down as soon as it is drawn, and says what is
    // loading if that takes more than a moment.
    return <StartupScreen statuses={statuses} />;
  }

  return (
    <AppErrorBoundary>
    <AppProvider>
      <ToastProvider>
      {/* The parts that draw nothing and keep the phone in step. Each is
          fenced off: if one breaks, the app carries on without it. */}
      <QuietBoundary name="push registration"><PushTokenGate /></QuietBoundary>
      <QuietBoundary name="seat alerts"><SeatAlertGate /></QuietBoundary>
      <QuietBoundary name="reminders and the class widget"><DeviceScheduleGate /></QuietBoundary>
      <QuietBoundary name="calendar sync"><CalendarSyncGate /></QuietBoundary>
      <QuietBoundary name="the registration widget"><RegistrationWidgetGate /></QuietBoundary>
      {/* Android: the pinned countdown to the student's registration window. */}
      <QuietBoundary name="the registration countdown"><RegistrationDayGate /></QuietBoundary>
      {/* Android: the home-screen list of classes being watched for a seat. */}
      <QuietBoundary name="the seat watch widget"><SeatWatchWidgetGate /></QuietBoundary>
      <View style={{ flex: 1, backgroundColor: MAROON }} onLayout={hideLaunchScreen}>
        <NavigationContainer
          theme={{
            dark: false,
            colors: {
              primary: MAROON,
              background: '#FFFFFF',
              card: '#FFFFFF',
              text: '#000',
              border: '#E0E0E0',
              notification: MAROON,
            },
          }}
        >
          <RootNavigator />
        </NavigationContainer>
        {/* Above the 90 pt tab bar. Modals that toast carry their own host. */}
        <ToastHost bottom={104} />
      </View>
      </ToastProvider>
    </AppProvider>
    </AppErrorBoundary>
  );
};

export default App;
