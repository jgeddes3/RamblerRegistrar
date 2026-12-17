import React, { useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import FeedbackModal from '../components/FeedbackModal';
import PrivacyPolicyModal from '../components/PrivacyPolicyModal';
import useDataSaleOptOut from '../components/ui/useDataSaleOptOut';
import { TERMS_TITLE, TERMS_SECTIONS } from '../terms-content';
import ProfileScreen from './ProfileScreen';
import { STONE, FONT, FONT_SEMI, MAROON, PARCHMENT, MAROON_WASH } from '../theme';
import { CAMPUS_LINKS } from '../campus-links';
import { testToolsEnabled } from '../test-tools';


const MENU_ROWS = [
  {
    key: 'Planning',
    label: 'Planning',
    sublabel: 'Map courses to future semesters',
    icon: 'trail-sign-outline',
  },
  {
    key: 'MajorsMinors',
    label: 'Majors & Minors',
    sublabel: 'Change or add a major or minor, with the time cost',
    icon: 'compass-outline',
  },
  {
    key: 'FastestFilling',
    label: 'Fills Fast',
    sublabel: 'Courses that filled quickest last cycle',
    icon: 'flash-outline',
  },
  {
    key: 'Rome',
    label: 'Should I apply to Rome?',
    sublabel: 'What a term at the Rome Center would cover',
    icon: 'airplane-outline',
  },
  {
    key: 'Import',
    label: 'Import from LOCUS',
    sublabel: 'Add your classes or registration time from a photo',
    icon: 'scan-outline',
  },
  // Campus-life rows: the same list as the top-bar Campus menu.
  ...CAMPUS_LINKS,
  {
    key: 'PreferenceQuiz',
    label: 'Retake the Quiz',
    sublabel: 'Redo your interests & scheduling preferences',
    icon: 'refresh-outline',
  },
];

// Testers only: this row exists in test builds and nowhere else (test-tools.js).
const TEST_TOOLS_ROW = {
  key: 'TestTools',
  label: 'Test tools',
  sublabel: 'For testing: pretend a term or registration time',
  icon: 'construct-outline',
};

const MoreScreen = ({ navigation }) => {
  const rows = testToolsEnabled() ? [...MENU_ROWS, TEST_TOOLS_ROW] : MENU_ROWS;
  const [feedbackVisible, setFeedbackVisible] = useState(false);
  const [profileVisible, setProfileVisible] = useState(false);
  const [policyVisible, setPolicyVisible] = useState(false);
  const [termsVisible, setTermsVisible] = useState(false);
  // Both documents carry the opt-out switch for a signed-in account.
  const optOut = useDataSaleOptOut();
  const optOutProps = optOut.available
    ? { optOut: optOut.optedOut, onOptOutChange: optOut.setOptedOut }
    : {};
  return (
  <ScrollView style={styles.container} contentContainerStyle={styles.content}>
    <Text accessibilityRole="header" style={styles.title}>More</Text>
    <Text style={styles.subtitle}>Campus tools and resources</Text>

    <View style={styles.card}>
      {rows.map((row, index) => (
        <TouchableOpacity
          key={row.key}
          style={[styles.row, index < rows.length - 1 && styles.rowBorder]}
          onPress={() => navigation.navigate(row.key)}
          activeOpacity={0.6}
        >
          <View style={styles.iconWrap}>
            <Ionicons name={row.icon} size={22} color={MAROON} />
          </View>
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>{row.label}</Text>
            <Text style={styles.rowSublabel}>{row.sublabel}</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#C0C0C0" />
        </TouchableOpacity>
      ))}
    </View>

    <View style={styles.card}>
      <TouchableOpacity
        style={[styles.row, styles.rowBorder]}
        onPress={() => setFeedbackVisible(true)}
        activeOpacity={0.6}
        accessibilityLabel="Send feedback"
      >
        <View style={styles.iconWrap}>
          <Ionicons name="chatbox-ellipses-outline" size={22} color={MAROON} />
        </View>
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>Send Feedback</Text>
          <Text style={styles.rowSublabel}>Bugs, wrong data, ideas: straight to us</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color="#C0C0C0" />
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.row, styles.rowBorder]}
        onPress={() => setProfileVisible(true)}
        activeOpacity={0.6}
        accessibilityLabel="Open settings and profile"
      >
        <View style={styles.iconWrap}>
          <Ionicons name="settings-outline" size={22} color={MAROON} />
        </View>
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>Settings</Text>
          <Text style={styles.rowSublabel}>Your profile, programs, and preferences</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color="#C0C0C0" />
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.row, styles.rowBorder]}
        onPress={() => setTermsVisible(true)}
        activeOpacity={0.6}
        accessibilityLabel="Read the Terms of Service"
      >
        <View style={styles.iconWrap}>
          <Ionicons name="document-text-outline" size={22} color={MAROON} />
        </View>
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>Terms of Service</Text>
          <Text style={styles.rowSublabel}>The agreement covering your use</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color="#C0C0C0" />
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.row}
        onPress={() => setPolicyVisible(true)}
        activeOpacity={0.6}
        accessibilityLabel="Read the Privacy Policy"
      >
        <View style={styles.iconWrap}>
          <Ionicons name="shield-checkmark-outline" size={22} color={MAROON} />
        </View>
        <View style={styles.rowText}>
          <Text style={styles.rowLabel}>Privacy Policy</Text>
          <Text style={styles.rowSublabel}>What we collect, why, and your choices</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color="#C0C0C0" />
      </TouchableOpacity>
    </View>

    <FeedbackModal visible={feedbackVisible} onClose={() => setFeedbackVisible(false)} context="More screen" />
    <ProfileScreen visible={profileVisible} onClose={() => setProfileVisible(false)} />
    <PrivacyPolicyModal visible={policyVisible} mode="view" onClose={() => setPolicyVisible(false)} {...optOutProps} />
    <PrivacyPolicyModal
      visible={termsVisible}
      mode="view"
      title={TERMS_TITLE}
      sections={TERMS_SECTIONS}
      onClose={() => setTermsVisible(false)}
      {...optOutProps}
    />
  </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: PARCHMENT,
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  title: {
    fontFamily: FONT,
    fontSize: 32,
    color: MAROON,
    marginBottom: 4,
  },
  subtitle: {
    fontFamily: FONT, fontSize: 14,
    color: STONE,
    marginBottom: 20,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E8E8E8',
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: MAROON_WASH,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  iconWrapDisabled: {
    backgroundColor: '#F4F4F4',
  },
  rowText: {
    flex: 1,
  },
  rowLabel: {
    fontFamily: FONT_SEMI,
    fontSize: 20,
    color: '#333',
  },
  rowLabelDisabled: {
    color: STONE,
  },
  rowSublabel: {
    fontSize: 12,
    color: STONE,
    marginTop: 1,
  },
});

export default MoreScreen;
