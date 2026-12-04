import assert from 'node:assert/strict';
import test from 'node:test';
import { reverseGoogleGeocode } from './google-geocoding.mjs';

test('reverse geocoding returns the formatted address using the server key', async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl;
  globalThis.fetch = async (url) => {
    requestUrl = new URL(url);
    return Response.json({
      status: 'OK',
      results: [{ formatted_address: 'Lahore, Punjab, Pakistan' }],
    });
  };

  try {
    const address = await reverseGoogleGeocode({
      apiKey: 'server-key',
      point: { latitude: 31.52, longitude: 74.36 },
    });

    assert.equal(requestUrl.origin + requestUrl.pathname, 'https://maps.googleapis.com/maps/api/geocode/json');
    assert.equal(requestUrl.searchParams.get('latlng'), '31.52,74.36');
    assert.equal(requestUrl.searchParams.get('language'), 'en');
    assert.equal(requestUrl.searchParams.get('key'), 'server-key');
    assert.equal(address, 'Lahore, Punjab, Pakistan');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('reverse geocoding reports zero results explicitly', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ status: 'ZERO_RESULTS', results: [] });

  try {
    await assert.rejects(
      reverseGoogleGeocode({
        apiKey: 'server-key',
        point: { latitude: 31.52, longitude: 74.36 },
      }),
      (error) => error.status === 404 && /could not find an address/.test(error.message),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('missing server API key fails without a provider request', async () => {
  await assert.rejects(
    reverseGoogleGeocode({
      apiKey: '',
      point: { latitude: 31.52, longitude: 74.36 },
    }),
    (error) => error.status === 503 && /not configured/.test(error.message),
  );
});
