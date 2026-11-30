import type { MapPoint, RideRouteOption, RouteTravelMode } from './ride-map.types';

const MAPBOX_MOBILE_ACCESS_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_MOBILE_ACCESS_TOKEN ?? '';
const GEOCODING_ENDPOINT = 'https://api.mapbox.com/search/geocode/v6';
const DIRECTIONS_ENDPOINT = 'https://api.mapbox.com/directions/v5';

function requireAccessToken() {
  if (!MAPBOX_MOBILE_ACCESS_TOKEN) {
    throw new Error('Mapbox is not configured. Add EXPO_PUBLIC_MAPBOX_MOBILE_ACCESS_TOKEN and restart the app.');
  }
  return MAPBOX_MOBILE_ACCESS_TOKEN;
}

async function requestJson(url: URL, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const response = await fetch(url, { signal });
  let payload: unknown;
  try {
    payload = await response.json() as unknown;
  } catch {
    throw new Error('Mapbox returned an unreadable response.');
  }
  if (!response.ok) {
    const message = typeof payload === 'object' && payload !== null
      && 'message' in payload && typeof payload.message === 'string'
      ? payload.message
      : `Mapbox request failed (${response.status}).`;
    throw new Error(message);
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new Error('Mapbox returned an invalid response.');
  }
  return payload as Record<string, unknown>;
}

export async function reverseMapboxGeocode(point: MapPoint, signal?: AbortSignal) {
  const url = new URL(`${GEOCODING_ENDPOINT}/reverse`);
  url.searchParams.set('longitude', String(point.longitude));
  url.searchParams.set('latitude', String(point.latitude));
  url.searchParams.set('access_token', requireAccessToken());
  url.searchParams.set('language', 'en');
  url.searchParams.set('limit', '1');
  const payload = await requestJson(url, signal);
  const feature = Array.isArray(payload.features) ? payload.features[0] : null;
  if (typeof feature !== 'object' || feature === null) return '';
  const properties = (feature as Record<string, unknown>).properties;
  if (typeof properties !== 'object' || properties === null) return '';
  const details = properties as Record<string, unknown>;
  if (typeof details.full_address === 'string' && details.full_address) return details.full_address;
  if (typeof details.place_formatted === 'string' && details.place_formatted) return details.place_formatted;
  return typeof details.name === 'string' ? details.name : '';
}

function directionsProfile(mode: RouteTravelMode) {
  switch (mode) {
    case 'WALKING': return 'mapbox/walking';
    case 'BICYCLING': return 'mapbox/cycling';
    default: return 'mapbox/driving';
  }
}

export async function getMapboxDirections(
  origin: MapPoint,
  destination: MapPoint,
  travelMode: RouteTravelMode,
  signal: AbortSignal,
): Promise<RideRouteOption[]> {
  const coordinates = `${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}`;
  const url = new URL(`${DIRECTIONS_ENDPOINT}/${directionsProfile(travelMode)}/${coordinates}`);
  url.searchParams.set('access_token', requireAccessToken());
  url.searchParams.set('alternatives', 'true');
  url.searchParams.set('geometries', 'geojson');
  url.searchParams.set('overview', 'full');
  url.searchParams.set('steps', 'false');

  const payload = await requestJson(url, signal);
  if (!Array.isArray(payload.routes)) return [];
  const routes = payload.routes.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const route = item as Record<string, unknown>;
    const geometry = route.geometry;
    if (typeof route.distance !== 'number' || !Number.isFinite(route.distance)
      || route.distance <= 0 || typeof route.duration !== 'number'
      || !Number.isFinite(route.duration) || route.duration <= 0
      || typeof geometry !== 'object' || geometry === null
      || !Array.isArray((geometry as Record<string, unknown>).coordinates)) return [];
    const path = (geometry as { coordinates: unknown[] }).coordinates.flatMap((coordinate) => {
      if (!Array.isArray(coordinate) || coordinate.length < 2) return [];
      const [longitude, latitude] = coordinate;
      if (typeof longitude !== 'number' || !Number.isFinite(longitude)
        || typeof latitude !== 'number' || !Number.isFinite(latitude)
        || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return [];
      return [{ latitude, longitude }];
    });
    if (path.length < 2) return [];
    return [{
      distanceMeters: route.distance,
      durationMillis: route.duration * 1000,
      path,
    }];
  });
  if (routes.length === 0) throw new Error('Mapbox could not find a route between these locations.');
  return routes.slice(0, 3);
}

export async function getMapboxDrivingDuration(
  origin: MapPoint,
  destination: MapPoint,
  signal: AbortSignal,
): Promise<number> {
  const coordinates = `${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}`;
  const url = new URL(`${DIRECTIONS_ENDPOINT}/mapbox/driving/${coordinates}`);
  url.searchParams.set('access_token', requireAccessToken());
  url.searchParams.set('alternatives', 'false');
  url.searchParams.set('overview', 'false');
  url.searchParams.set('steps', 'false');

  const payload = await requestJson(url, signal);
  const route = Array.isArray(payload.routes) ? payload.routes[0] : null;
  if (typeof route !== 'object' || route === null
    || typeof route.duration !== 'number' || !Number.isFinite(route.duration)
    || route.duration <= 0) {
    throw new Error('Mapbox could not estimate a driving time to pickup.');
  }
  return route.duration;
}
