import { apiRequest } from '../lib/api';
import type { MapPoint, RideRouteOption, RouteTravelMode } from './ride-map.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isRouteOption(value: unknown): value is RideRouteOption {
  return isRecord(value)
    && typeof value.distanceMeters === 'number'
    && Number.isFinite(value.distanceMeters)
    && value.distanceMeters > 0
    && typeof value.durationMillis === 'number'
    && Number.isFinite(value.durationMillis)
    && value.durationMillis > 0
    && Array.isArray(value.path)
    && value.path.length >= 2
    && value.path.every((point) => isRecord(point)
      && typeof point.latitude === 'number'
      && Number.isFinite(point.latitude)
      && typeof point.longitude === 'number'
      && Number.isFinite(point.longitude));
}

export async function getGoogleRoutes(
  origin: MapPoint,
  destination: MapPoint,
  travelMode: RouteTravelMode,
  signal: AbortSignal,
): Promise<RideRouteOption[]> {
  const result: unknown = await apiRequest('/maps/routes', {
    method: 'POST',
    auth: false,
    signal,
    body: JSON.stringify({ origin, destination, travelMode }),
  });
  if (!isRecord(result) || !Array.isArray(result.routes)) {
    throw new Error('Google Routes returned an invalid response.');
  }
  if (!result.routes.every(isRouteOption)) {
    throw new Error('Google Routes returned invalid route details.');
  }
  return result.routes;
}

export async function getGoogleDrivingDuration(
  origin: MapPoint,
  destination: MapPoint,
  signal: AbortSignal,
): Promise<number> {
  const routes = await getGoogleRoutes(origin, destination, 'DRIVING', signal);
  const durationMillis = routes[0]?.durationMillis;
  if (typeof durationMillis !== 'number') {
    throw new Error('Google Maps could not calculate a driving duration.');
  }
  return durationMillis / 1000;
}
