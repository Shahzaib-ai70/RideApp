import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  getDriverRideRegion,
  parseDestinationPoint,
  parsePickupPoint,
} = await import('./driver-pickup-map.ts');

test('pickup map uses exact valid coordinates returned by the API', () => {
  assert.deepEqual(
    parsePickupPoint({ pickup_latitude: '31.5497', pickup_longitude: 74.3436 }),
    { latitude: 31.5497, longitude: 74.3436 },
  );
});

test('pickup map rejects missing or out-of-range coordinates', () => {
  assert.equal(parsePickupPoint({ pickup_latitude: '', pickup_longitude: 74.3436 }), null);
  assert.equal(parsePickupPoint({ pickup_latitude: 91, pickup_longitude: 74.3436 }), null);
});

test('active ride map parses exact destination coordinates returned by the API', () => {
  assert.deepEqual(
    parseDestinationPoint({ destination_latitude: 31.6, destination_longitude: '74.4' }),
    { latitude: 31.6, longitude: 74.4 },
  );
  assert.equal(parseDestinationPoint({ destination_latitude: 91, destination_longitude: 74.4 }), null);
});

test('active ride map region includes the driver, pickup, and destination', () => {
  const region = getDriverRideRegion(
    { latitude: 31.5, longitude: 74.3 },
    { latitude: 31.6, longitude: 74.4 },
    { latitude: 31.7, longitude: 74.5 },
  );
  assert.deepEqual(
    { latitude: region.latitude, longitude: region.longitude },
    { latitude: 31.6, longitude: 74.4 },
  );
  assert.ok(region.latitudeDelta >= 0.35);
  assert.ok(region.longitudeDelta >= 0.35);
});
