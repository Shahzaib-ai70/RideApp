import type { MapPoint } from './ride-map.types';

export type MapRegion = MapPoint & {
  latitudeDelta: number;
  longitudeDelta: number;
};

function parseMapPoint(
  value: unknown,
  latitudeKey: string,
  longitudeKey: string,
): MapPoint | null {
  if (typeof value !== 'object' || value === null) return null;
  const coordinates = value as Record<string, unknown>;
  const latitudeValue = coordinates[latitudeKey];
  const longitudeValue = coordinates[longitudeKey];
  if ((typeof latitudeValue !== 'number' && typeof latitudeValue !== 'string')
    || (typeof longitudeValue !== 'number' && typeof longitudeValue !== 'string')
    || (typeof latitudeValue === 'string' && !latitudeValue.trim())
    || (typeof longitudeValue === 'string' && !longitudeValue.trim())) {
    return null;
  }
  const latitude = Number(latitudeValue);
  const longitude = Number(longitudeValue);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return null;
  }
  return { latitude, longitude };
}

export function parsePickupPoint(value: unknown): MapPoint | null {
  return parseMapPoint(value, 'pickup_latitude', 'pickup_longitude');
}

export function parseDestinationPoint(value: unknown): MapPoint | null {
  return parseMapPoint(value, 'destination_latitude', 'destination_longitude');
}

export function getDriverRideRegion(
  driver: MapPoint | null,
  pickup: MapPoint,
  destination: MapPoint | null = null,
): MapRegion {
  const points = [driver, pickup, destination].filter((point): point is MapPoint => point !== null);
  const latitudes = points.map((point) => point.latitude);
  const longitudes = points.map((point) => point.longitude);
  const minLatitude = Math.min(...latitudes);
  const maxLatitude = Math.max(...latitudes);
  const minLongitude = Math.min(...longitudes);
  const maxLongitude = Math.max(...longitudes);

  return {
    latitude: (minLatitude + maxLatitude) / 2,
    longitude: (minLongitude + maxLongitude) / 2,
    latitudeDelta: Math.max((maxLatitude - minLatitude) * 1.8, 0.015),
    longitudeDelta: Math.max((maxLongitude - minLongitude) * 1.8, 0.015),
  };
}
