import { SafeAreaView } from 'react-native-safe-area-context';
import DriverPaymentsScreen from '../components/DriverPaymentsScreen';
import { pageMetadata } from '../lib/seo';
import type { Metadata } from 'expo-router/server';

export function generateMetadata(): Metadata {
  return pageMetadata(
    'Driver payments | Sawaari',
    'Review driver earnings, payment methods, and wallet top-up requests.',
    '/driver-payments',
    true,
  );
}

export default function DriverPaymentsRoute() {
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1 }}>
      <DriverPaymentsScreen />
    </SafeAreaView>
  );
}
