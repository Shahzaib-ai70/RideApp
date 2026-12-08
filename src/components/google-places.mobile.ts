import type { MapPoint } from './ride-map.types';

const AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete';
const PLACES_URL = 'https://places.googleapis.com/v1/places';
const API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY?.trim() ?? '';
const ANDROID_CERT_SHA1 = process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_CERT_SHA1?.trim() ?? '';
const ANDROID_PACKAGE = 'com.sawaari.online';

export type GooglePlaceSuggestion = {
  id: string;
  googlePlaceId: string;
  label: string;
  detail: string;
  country: string;
  point: null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function makeSessionToken() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16);
  });
}

let sessionToken = makeSessionToken();

function requestHeaders(fieldMask?: string) {
  if (!API_KEY) {
    throw new Error('Google Maps is not configured. Add EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY.');
  }
  if (!/^([A-Fa-f0-9]{2}:){19}[A-Fa-f0-9]{2}$/.test(ANDROID_CERT_SHA1)) {
    throw new Error('Google Places is missing the Play app-signing SHA-1 configuration.');
  }
  return {
    'Content-Type': 'application/json',
    'X-Goog-Api-Key': API_KEY,
    'X-Android-Package': ANDROID_PACKAGE,
    'X-Android-Cert': ANDROID_CERT_SHA1,
    ...(fieldMask ? { 'X-Goog-FieldMask': fieldMask } : {}),
  };
}

async function requestJson(
  url: string,
  options: RequestInit,
  service: string,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new Error(`${service} is temporarily unreachable. Check your connection and try again.`);
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const apiError = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
    const message = apiError && typeof apiError.message === 'string'
      ? apiError.message
      : `${service} request failed (${response.status}).`;
    throw new Error(message);
  }
  if (!isRecord(payload)) throw new Error(`${service} returned an invalid response.`);
  return payload;
}

export async function searchGooglePlaces(
  query: string,
  scope: 'Pakistan' | 'Worldwide',
  proximity: MapPoint,
  signal: AbortSignal,
): Promise<GooglePlaceSuggestion[]> {
  const payload = await requestJson(AUTOCOMPLETE_URL, {
    method: 'POST',
    headers: requestHeaders(),
    signal,
    body: JSON.stringify({
      input: query,
      sessionToken,
      languageCode: 'en',
      regionCode: 'PK',
      ...(scope === 'Pakistan' ? { includedRegionCodes: ['PK'] } : {}),
      locationBias: {
        circle: {
          center: proximity,
          radius: 50000,
        },
      },
    }),
  }, 'Google Places');

  if (!Array.isArray(payload.suggestions)) return [];
  return payload.suggestions.flatMap((item): GooglePlaceSuggestion[] => {
    if (!isRecord(item) || !isRecord(item.placePrediction)) return [];
    const prediction = item.placePrediction;
    if (typeof prediction.placeId !== 'string' || !isRecord(prediction.text)
      || typeof prediction.text.text !== 'string') return [];
    const structured = isRecord(prediction.structuredFormat) ? prediction.structuredFormat : {};
    const mainText = isRecord(structured.mainText) ? structured.mainText.text : undefined;
    const secondaryText = isRecord(structured.secondaryText) ? structured.secondaryText.text : undefined;
    const text = prediction.text.text;
    return [{
      id: prediction.placeId,
      googlePlaceId: prediction.placeId,
      label: typeof mainText === 'string' && mainText ? mainText : text,
      detail: typeof secondaryText === 'string' && secondaryText ? secondaryText : text,
      country: scope === 'Pakistan' ? 'Pakistan' : '',
      point: null,
    }];
  }).slice(0, 5);
}

export async function retrieveGooglePlace(
  placeId: string,
  signal?: AbortSignal,
): Promise<{ label: string; point: MapPoint }> {
  if (!placeId || placeId.length > 512 || /[\u0000-\u001f]/.test(placeId)) {
    throw new Error('This Google Places result has an invalid place ID.');
  }
  const token = sessionToken;
  const url = new URL(`${PLACES_URL}/${encodeURIComponent(placeId)}`);
  url.searchParams.set('sessionToken', token);
  try {
    const payload = await requestJson(url.toString(), {
      headers: requestHeaders('location,formattedAddress,displayName'),
      signal,
    }, 'Google Place Details');
    if (!isRecord(payload.location)
      || typeof payload.location.latitude !== 'number'
      || typeof payload.location.longitude !== 'number'
      || !Number.isFinite(payload.location.latitude)
      || !Number.isFinite(payload.location.longitude)
      || payload.location.latitude < -90 || payload.location.latitude > 90
      || payload.location.longitude < -180 || payload.location.longitude > 180) {
      throw new Error('Google Place Details did not include valid coordinates.');
    }
    return {
      label: typeof payload.formattedAddress === 'string' && payload.formattedAddress
        ? payload.formattedAddress
        : '',
      point: {
        latitude: payload.location.latitude,
        longitude: payload.location.longitude,
      },
    };
  } finally {
    sessionToken = makeSessionToken();
  }
}
