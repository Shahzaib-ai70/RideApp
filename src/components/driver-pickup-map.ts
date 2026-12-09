import type { MapPoint } from './ride-map.types';

export type MapRegion = MapPoint & {
  latitudeDelta: number;
  longitudeDelta: number;
};

export function parsePickupPoint(value: unknown): MapPoint | null {
  if (typeof value !== 'object' || value === null) return null;
  const coordinates = value as Record<string, unknown>;
  const latitudeValue = coordinates.pickup_latitude;
  const longitudeValue = coordinates.pickup_longitude;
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

export function getDriverPickupRegion(
  driver: MapPoint | null,
  pickup: MapPoint,
): MapRegion {
  if (!driver) {
    return {
      ...pickup,
      latitudeDelta: 0.015,
      longitudeDelta: 0.015,
    };
  }
  return {
    latitude: (driver.latitude + pickup.latitude) / 2,
    longitude: (driver.longitude + pickup.longitude) / 2,
    latitudeDelta: Math.max(Math.abs(driver.latitude - pickup.latitude) * 1.8, 0.015),
    longitudeDelta: Math.max(Math.abs(driver.longitude - pickup.longitude) * 1.8, 0.015),
  };
}
