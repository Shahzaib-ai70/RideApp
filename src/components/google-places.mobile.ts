import { apiRequest } from '../lib/api';
import type { MapPoint } from './ride-map.types';
import type { PlaceSuggestion, SearchScope } from './place-search.types';

let sessionToken = '';

function createSessionToken() {
  return `sawaari-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMapPoint(value: unknown): value is MapPoint {
  return isRecord(value)
    && typeof value.latitude === 'number'
    && Number.isFinite(value.latitude)
    && value.latitude >= -90
    && value.latitude <= 90
    && typeof value.longitude === 'number'
    && Number.isFinite(value.longitude)
    && value.longitude >= -180
    && value.longitude <= 180;
}

function placeSuggestion(value: unknown): PlaceSuggestion | null {
  if (!isRecord(value)
    || typeof value.id !== 'string'
    || typeof value.label !== 'string'
    || typeof value.detail !== 'string'
    || (value.point !== null && !isMapPoint(value.point))) return null;

  return {
    id: value.id,
    label: value.label,
    detail: value.detail,
    country: typeof value.country === 'string' ? value.country : '',
    point: value.point,
    formattedAddress: typeof value.formattedAddress === 'string'
      ? value.formattedAddress
      : undefined,
    precisionNote: typeof value.precisionNote === 'string'
      ? value.precisionNote
      : 'Google Maps place',
  };
}

export function resetGooglePlacesSession() {
  sessionToken = createSessionToken();
}

export async function searchGooglePlaces(
  query: string,
  scope: SearchScope,
  proximity: MapPoint,
  signal: AbortSignal,
): Promise<PlaceSuggestion[]> {
  sessionToken ||= createSessionToken();
  const payload: unknown = await apiRequest('/maps/places-autocomplete', {
    method: 'POST',
    signal,
    auth: false,
    body: JSON.stringify({ query, scope, proximity, sessionToken }),
  });
  if (!isRecord(payload) || !Array.isArray(payload.suggestions)) {
    throw new Error('Google Places returned an invalid response.');
  }
  return payload.suggestions.flatMap((item) => {
    const suggestion = placeSuggestion(item);
    return suggestion ? [suggestion] : [];
  });
}

export async function resolveGooglePlace(
  suggestion: PlaceSuggestion,
  signal: AbortSignal,
): Promise<PlaceSuggestion> {
  try {
    const payload: unknown = await apiRequest('/maps/place-details', {
      method: 'POST',
      signal,
      auth: false,
      body: JSON.stringify({ placeId: suggestion.id, sessionToken }),
    });
    const resolved = placeSuggestion(payload);
    if (!resolved?.point) {
      throw new Error('Google Places did not return usable coordinates for this place.');
    }
    return resolved;
  } finally {
    sessionToken = '';
  }
}
