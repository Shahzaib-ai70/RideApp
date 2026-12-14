import { SafeAreaView } from 'react-native-safe-area-context';
import DriverPaymentsScreen from '../components/DriverPaymentsScreen';
import { pageMetadata } from '../lib/seo';
import type { Metadata } from 'expo-router/server';

export function generateMetadata(): Metadata {
  return pageMetadata(
    'Driver payment methods | Sawaari',
    'Add and manage the payment methods you accept from riders.',
    '/driver-payments',
    true,
  );
}

export default function DriverPaymentsRoute() {
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1 }}>
      <DriverPaymentsScreen mode="payment-methods" />
    </SafeAreaView>
  );
}
