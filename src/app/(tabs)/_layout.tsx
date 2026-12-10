import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { APP_FONT_FAMILY } from '../../components/AppText';
import { useLanguage } from '../../lib/LanguageContext';

const GREEN = '#0B786F';
const MUTED = '#71858D';

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const { t } = useLanguage();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: GREEN,
        tabBarInactiveTintColor: MUTED,
        tabBarStyle: {
          height: 66 + insets.bottom,
          marginHorizontal: 12,
          marginBottom: 0,
          paddingBottom: insets.bottom,
          paddingHorizontal: 10,
          borderTopWidth: 0,
          borderTopLeftRadius: 23,
          borderTopRightRadius: 23,
          borderWidth: 1,
          borderColor: '#FFFFFF',
          backgroundColor: '#FFFFFF',
          elevation: 12,
          shadowColor: '#10293A',
          shadowOpacity: 0.12,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: -4 },
        },
        tabBarLabelStyle: { fontFamily: APP_FONT_FAMILY, fontSize: 9, fontWeight: '600' },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('Ride'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="navigate-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="trips"
        options={{
          title: t('Trips'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="time-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="drive"
        options={{
          title: t('Driver mode'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="car-sport-outline" size={size} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('Profile'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person-outline" size={size} color={String(color)} />
          ),
        }}
      />
    </Tabs>
  );
}
