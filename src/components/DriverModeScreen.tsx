import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Pressable, Text } from './AppText';
import VehicleArt from './VehicleArt';
import { useAuth } from '../lib/AuthContext';
import { apiRequest } from '../lib/api';

const COLORS = {
  ink: '#F7FAFC',
  muted: '#A8C1C8',
  green: '#0B786F',
  lime: '#B5F1DF',
  dark: '#11283A',
  card: '#1C394A',
  line: '#355162',
  white: '#FFFFFF',
};

type DriverApplicationStatus = 'pending' | 'approved' | 'needs_changes' | 'rejected';
type DriverAccountCheck =
  | { userId: string; state: 'loading' | 'new' }
  | { userId: string; state: 'existing'; status: DriverApplicationStatus }
  | { userId: string; state: 'error'; message: string };
const DRIVER_APPLICATION_STATUSES: DriverApplicationStatus[] = [
  'pending',
  'approved',
  'needs_changes',
  'rejected',
];

export default function DriverModeScreen() {
  const router = useRouter();
  const { loading: authLoading, session } = useAuth();
  const [driverAccountCheck, setDriverAccountCheck] = useState<DriverAccountCheck>({
    userId: '',
    state: 'loading',
  });
  const [retryCheck, setRetryCheck] = useState(0);
  const userId = session?.user.id ?? null;

  const openDriverProcess = () => router.push('/driver');

  useEffect(() => {
    if (authLoading || !userId) return undefined;

    let active = true;
    void apiRequest<{ application: unknown }>('/driver/application')
      .then(({ application }) => {
        if (!active) return;
        if (application === null) {
          setDriverAccountCheck({ userId, state: 'new' });
          return;
        }
        if (typeof application !== 'object'
          || typeof (application as Record<string, unknown>).application_id !== 'string'
          || !DRIVER_APPLICATION_STATUSES.includes(
            (application as Record<string, unknown>).status as DriverApplicationStatus,
          )) {
          throw new Error('The server returned an invalid driver application.');
        }
        setDriverAccountCheck({
          userId,
          state: 'existing',
          status: (application as Record<string, unknown>).status as DriverApplicationStatus,
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setDriverAccountCheck({
          userId,
          state: 'error',
          message: error instanceof Error ? error.message : 'Could not check your driver account.',
        });
      });

    return () => {
      active = false;
    };
  }, [authLoading, retryCheck, userId]);

  const accountState: DriverAccountCheck = authLoading
    ? { userId: userId ?? '', state: 'loading' }
    : !userId
      ? { userId: '', state: 'new' }
      : driverAccountCheck.userId === userId
        ? driverAccountCheck
        : { userId, state: 'loading' };
  const statusLabel = accountState.state === 'existing'
    ? {
      approved: 'Approved',
      pending: 'Pending review',
      needs_changes: 'Updates requested',
      rejected: 'Review required',
    }[accountState.status]
    : '';

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.screen}>
        <View style={styles.topBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to passenger mode"
            onPress={() => router.replace('/(tabs)')}
            style={styles.backButton}
          >
            <Ionicons name="arrow-back" size={22} color={COLORS.ink} />
          </Pressable>
          <Text style={styles.modeLabel}>DRIVER MODE</Text>
          <View style={styles.topBarSpacer} />
        </View>

        {accountState.state === 'loading' ? (
          <View style={styles.accountStateCard}>
            <ActivityIndicator color={COLORS.lime} />
            <Text style={styles.accountStateText}>Checking your driver account…</Text>
          </View>
        ) : null}
        {accountState.state === 'error' ? (
          <View style={styles.accountStateCard}>
            <Ionicons name="alert-circle-outline" size={24} color={COLORS.lime} />
            <Text style={styles.accountStateText}>{accountState.message}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setDriverAccountCheck({ userId: accountState.userId, state: 'loading' });
                setRetryCheck((count) => count + 1);
              }}
              style={styles.dashboardButton}
            >
              <Text style={styles.dashboardButtonText}>Try again</Text>
            </Pressable>
          </View>
        ) : null}
        {accountState.state === 'existing' ? (
          <View style={styles.accountStateCard}>
            <View style={styles.heroIcon}>
              <VehicleArt vehicle="Car" selected size={38} />
            </View>
            <Text style={styles.heroTitle}>Welcome back, driver</Text>
            <Text style={styles.heroSubtitle}>Driver account · {statusLabel}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.replace('/driver')}
              style={({ pressed }) => [styles.dashboardButton, pressed && styles.accountPressed]}
            >
              <Text style={styles.dashboardButtonText}>Go to dashboard</Text>
              <Ionicons name="arrow-forward" size={18} color={COLORS.dark} />
            </Pressable>
          </View>
        ) : null}

        {accountState.state === 'new' ? (
          <>
            <View style={styles.hero}>
              <View style={styles.heroIcon}>
                <VehicleArt vehicle="Car" selected size={38} />
              </View>
              <Text style={styles.heroTitle}>Earn with Sawaari</Text>
              <Text style={styles.heroSubtitle}>
                Your own driver workspace for nearby offers, availability, and recorded cash fares.
              </Text>
              <View style={styles.benefit}>
                <Ionicons name="time-outline" size={19} color={COLORS.white} />
                <Text style={styles.benefitText}>Flexible driving hours</Text>
              </View>
              <View style={styles.benefit}>
                <Ionicons name="cash-outline" size={19} color={COLORS.white} />
                <Text style={styles.benefitText}>Agree the fare and collect cash directly</Text>
              </View>
              <View style={styles.benefit}>
                <Ionicons name="shield-checkmark-outline" size={19} color={COLORS.white} />
                <Text style={styles.benefitText}>Driver documents reviewed before going online</Text>
              </View>
            </View>

            <Text style={styles.sectionTitle}>Choose how you want to work</Text>

            <Pressable
              accessibilityRole="button"
              onPress={openDriverProcess}
              style={({ pressed }) => [styles.choiceCard, pressed && styles.pressed]}
            >
              <View style={styles.choiceIcon}>
                <VehicleArt vehicle="Car" selected size={42} />
              </View>
              <View style={styles.choiceCopy}>
                <Text style={styles.choiceTitle}>Driver</Text>
                <Text style={styles.choiceDetail}>Apply, verify your vehicle, and find rides</Text>
              </View>
              <Ionicons name="chevron-forward" size={21} color={COLORS.muted} />
            </Pressable>

            <View style={[styles.choiceCard, styles.disabledCard]}>
              <View style={[styles.choiceIcon, styles.disabledChoiceIcon]}>
                <Ionicons name="cube-outline" size={29} color={COLORS.muted} />
              </View>
              <View style={styles.choiceCopy}>
                <Text style={[styles.choiceTitle, styles.disabledText]}>Courier</Text>
                <Text style={styles.choiceDetail}>Courier deliveries are not available yet</Text>
              </View>
              <Text style={styles.comingSoon}>SOON</Text>
            </View>

            <View style={styles.footer}>
              <Text style={styles.accountHint}>
                Already use Sawaari? Continue with your existing email and password.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={openDriverProcess}
                style={({ pressed }) => [styles.accountButton, pressed && styles.accountPressed]}
              >
                <Text style={styles.accountButtonText}>I already have an account</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace('/(tabs)')}
                style={styles.passengerButton}
              >
                <Ionicons name="navigate-outline" size={17} color={COLORS.muted} />
                <Text style={styles.passengerButtonText}>Go to passenger mode</Text>
              </Pressable>
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.dark },
  screen: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 22,
    backgroundColor: COLORS.dark,
  },
  topBar: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  modeLabel: { color: COLORS.muted, fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  topBarSpacer: { width: 40 },
  accountStateCard: {
    flexGrow: 1,
    marginTop: 18,
    padding: 22,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: COLORS.green,
  },
  accountStateText: { color: COLORS.white, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  dashboardButton: {
    minHeight: 52,
    alignSelf: 'stretch',
    marginTop: 10,
    paddingHorizontal: 16,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.white,
  },
  dashboardButtonText: { color: COLORS.dark, fontSize: 14, fontWeight: '800' },
  hero: {
    marginTop: 18,
    padding: 21,
    borderRadius: 28,
    backgroundColor: '#0B786F',
    elevation: 8,
    shadowColor: '#07151E',
    shadowOpacity: 0.26,
    shadowRadius: 15,
    shadowOffset: { width: 0, height: 7 },
  },
  heroIcon: {
    width: 46,
    height: 46,
    marginBottom: 18,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.lime,
  },
  heroTitle: { color: COLORS.white, fontSize: 27, fontWeight: '900', letterSpacing: -0.5 },
  heroSubtitle: { marginTop: 8, marginBottom: 18, color: '#D8E5EF', fontSize: 13, lineHeight: 19 },
  benefit: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 11 },
  benefitText: { flex: 1, color: COLORS.white, fontSize: 13, fontWeight: '600' },
  sectionTitle: {
    marginTop: 27,
    marginBottom: 12,
    color: COLORS.ink,
    fontSize: 16,
    fontWeight: '800',
  },
  choiceCard: {
    minHeight: 87,
    marginBottom: 10,
    paddingHorizontal: 15,
    paddingVertical: 13,
    borderRadius: 19,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    backgroundColor: COLORS.card,
  },
  pressed: { opacity: 0.82, transform: [{ scale: 0.99 }] },
  choiceIcon: {
    width: 51,
    height: 51,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#28515C',
  },
  choiceCopy: { flex: 1 },
  choiceTitle: { color: COLORS.ink, fontSize: 16, fontWeight: '800' },
  choiceDetail: { marginTop: 4, color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  disabledCard: { opacity: 0.65 },
  disabledChoiceIcon: { backgroundColor: '#2B3D4D' },
  disabledText: { color: '#C0C4C1' },
  comingSoon: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    overflow: 'hidden',
    color: COLORS.muted,
    backgroundColor: '#344656',
    fontSize: 8,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  footer: { marginTop: 'auto', paddingTop: 25 },
  accountHint: {
    marginBottom: 10,
    color: COLORS.muted,
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
  },
  accountButton: {
    minHeight: 54,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.white,
  },
  accountPressed: { opacity: 0.85 },
  accountButtonText: { color: COLORS.dark, fontSize: 14, fontWeight: '800' },
  passengerButton: {
    minHeight: 52,
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  passengerButtonText: { color: COLORS.muted, fontSize: 13, fontWeight: '700' },
});
