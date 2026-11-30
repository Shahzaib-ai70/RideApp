import { importLibrary, setOptions } from '@googlemaps/js-api-loader';

const API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY?.trim() ?? '';
let googleMapsReady: Promise<void> | null = null;

export function loadGoogleMaps() {
  if (!API_KEY) {
    return Promise.reject(new Error(
      'Add EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY to .env and restart the web app.',
    ));
  }

  if (!googleMapsReady) {
    setOptions({
      key: API_KEY,
      v: 'weekly',
      authReferrerPolicy: 'origin',
    });
    googleMapsReady = Promise.all([
      importLibrary('maps'),
      importLibrary('routes'),
      importLibrary('geocoding'),
      importLibrary('places'),
    ]).then(() => undefined);
  }

  return googleMapsReady;
}
