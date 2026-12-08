import type { ExpoConfig, ConfigContext } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => {
  const googleMapsAndroidApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY?.trim();
  const googleMapsAndroidCertSha1 = process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_CERT_SHA1?.trim();
  const googleMapsPlugin: ExpoConfig['plugins'] = googleMapsAndroidApiKey
    ? [['react-native-maps', { androidGoogleMapsApiKey: googleMapsAndroidApiKey }]]
    : [];
  const isExpoBuildWorker = process.env.EAS_BUILD === 'true';
  if (isExpoBuildWorker && !googleMapsAndroidApiKey) {
    throw new Error('Set EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY in the EAS build environment.');
  }
  if (isExpoBuildWorker
    && !/^([A-Fa-f0-9]{2}:){19}[A-Fa-f0-9]{2}$/.test(googleMapsAndroidCertSha1 ?? '')) {
    throw new Error('Set EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_CERT_SHA1 to the Play signing SHA-1 in EAS.');
  }

  return {
    ...config,
    name: 'Sawaari',
    slug: 'sawaari-pakistan',
    description: 'Book rides in Pakistan and apply to drive with Sawaari.',
    scheme: 'sawaari',
    platforms: ['ios', 'android', 'web'],
    web: {
      ...config.web,
      output: 'static',
      name: 'Sawaari Pakistan',
      shortName: 'Sawaari',
      description: 'Book rides in Pakistan and apply to drive with Sawaari.',
    },
    ios: {
      ...config.ios,
      bundleIdentifier: 'com.sawaari.pakistan',
    },
    android: {
      ...config.android,
      package: 'com.sawaari.online',
      versionCode: config.android?.versionCode ?? 1,
    },
    plugins: [
      'expo-router',
      'expo-secure-store',
      'expo-status-bar',
      ['@maplibre/maplibre-react-native', { android: { locationEngine: 'default' } }],
      ...(config.plugins ?? []),
      ...googleMapsPlugin,
      [
        'expo-location',
        {
          locationWhenInUsePermission:
            'Sawaari uses your location to set pickup and show your trip on the map.',
        },
      ],
    ],
  };
};
