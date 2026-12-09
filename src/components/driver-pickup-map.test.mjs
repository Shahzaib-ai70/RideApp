import assert from 'node:assert/strict';
import { test } from 'node:test';

const { getDriverPickupRegion, parsePickupPoint } = await import('./driver-pickup-map.ts');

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

test('pickup map region includes both the driver and rider pickup', () => {
  const region = getDriverPickupRegion(
    { latitude: 31.5, longitude: 74.3 },
    { latitude: 31.6, longitude: 74.4 },
  );
  assert.deepEqual(
    { latitude: region.latitude, longitude: region.longitude },
    { latitude: 31.55, longitude: 74.35 },
  );
  assert.ok(region.latitudeDelta >= 0.1);
  assert.ok(region.longitudeDelta >= 0.1);
});
