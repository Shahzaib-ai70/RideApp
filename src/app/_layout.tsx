import { Ionicons } from '@expo/vector-icons';
import {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_700Bold,
} from '@expo-google-fonts/manrope';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { AuthProvider } from '../lib/AuthContext';
import { InAppNoticeProvider } from '../components/InAppNoticeProvider';
import { LanguageProvider } from '../lib/LanguageContext';

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    ...Ionicons.font,
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_700Bold,
  });

  if (!fontsLoaded && !fontError) return null;

  return (
    <LanguageProvider>
      <InAppNoticeProvider>
        <AuthProvider>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="driver" />
            <Stack.Screen name="driver-payments" />
            <Stack.Screen name="admin" />
            <Stack.Screen name="auth/confirm" />
          </Stack>
        </AuthProvider>
      </InAppNoticeProvider>
    </LanguageProvider>
  );
}
