import { apiRequest } from '../lib/api';
import type { MapPoint } from './ride-map.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function reverseGoogleGeocode(point: MapPoint, signal?: AbortSignal): Promise<string> {
  const result: unknown = await apiRequest('/maps/reverse-geocode', {
    method: 'POST',
    auth: false,
    signal,
    body: JSON.stringify({ point }),
  });
  if (!isRecord(result) || typeof result.formattedAddress !== 'string'
    || !result.formattedAddress.trim()) {
    throw new Error('Google Geocoding returned an invalid response.');
  }
  return result.formattedAddress;
}
