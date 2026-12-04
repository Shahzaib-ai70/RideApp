import type { MapPoint, RideRouteOption, RouteTravelMode } from './ride-map.types';
import { loadGoogleMaps } from './google-maps-loader.web';

function throwIfAborted(signal?: AbortSignal) {
  if (!signal?.aborted) return;
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  throw error;
}

function googleTravelMode(mode: RouteTravelMode) {
  switch (mode) {
    case 'WALKING': return 'WALKING';
    case 'BICYCLING': return 'BICYCLING';
    default: return 'DRIVING';
  }
}

export async function getGoogleDirections(
  origin: MapPoint,
  destination: MapPoint,
  travelMode: RouteTravelMode,
  signal: AbortSignal,
): Promise<RideRouteOption[]> {
  await loadGoogleMaps();
  throwIfAborted(signal);

  const { routes } = await google.maps.routes.Route.computeRoutes({
    origin: { lat: origin.latitude, lng: origin.longitude },
    destination: { lat: destination.latitude, lng: destination.longitude },
    travelMode: googleTravelMode(travelMode),
    computeAlternativeRoutes: true,
    fields: ['distanceMeters', 'durationMillis', 'path'],
  });
  throwIfAborted(signal);

  const options = (routes ?? []).flatMap((route) => {
    const distanceMeters = route.distanceMeters;
    const durationMillis = route.durationMillis;
    const path = route.path?.map((point) => ({
      latitude: point.lat,
      longitude: point.lng,
    })) ?? [];
    if (!distanceMeters || !durationMillis || path.length < 2) return [];
    return [{ distanceMeters, durationMillis, path }];
  });

  if (options.length === 0) {
    throw new Error('Google Maps could not find a route between these locations.');
  }
  return options.slice(0, 3);
}

export async function getGoogleDrivingDuration(
  origin: MapPoint,
  destination: MapPoint,
  signal: AbortSignal,
): Promise<number> {
  await loadGoogleMaps();
  throwIfAborted(signal);

  const { routes } = await google.maps.routes.Route.computeRoutes({
    origin: { lat: origin.latitude, lng: origin.longitude },
    destination: { lat: destination.latitude, lng: destination.longitude },
    travelMode: 'DRIVING',
    fields: ['durationMillis'],
  });
  throwIfAborted(signal);

  const durationMillis = routes?.[0]?.durationMillis;
  if (!durationMillis || durationMillis <= 0) {
    throw new Error('Google Maps could not estimate a driving time to pickup.');
  }
  return durationMillis / 1000;
}

export async function reverseGoogleGeocode(point: MapPoint, signal?: AbortSignal) {
  await loadGoogleMaps();
  throwIfAborted(signal);

  const response = await new google.maps.Geocoder().geocode({
    location: { lat: point.latitude, lng: point.longitude },
  });
  throwIfAborted(signal);
  return response.results[0]?.formatted_address ?? '';
}
