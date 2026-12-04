import assert from 'node:assert/strict';
import test from 'node:test';
import { getGooglePlaceDetails, searchGooglePlaces } from './google-places.mjs';

test('autocomplete returns Google place predictions biased to Pakistan and the pickup area', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), ...options };
    return Response.json({
      suggestions: [
        {
          placePrediction: {
            placeId: 'ChIJ-test-place',
            text: { text: 'Lahore Fort, Lahore, Pakistan' },
            structuredFormat: {
              mainText: { text: 'Lahore Fort' },
              secondaryText: { text: 'Lahore, Pakistan' },
            },
          },
        },
        { queryPrediction: { text: { text: 'Lahore' } } },
      ],
    });
  };

  try {
    const suggestions = await searchGooglePlaces({
      apiKey: 'server-key',
      query: 'Lahore Fort',
      scope: 'Pakistan',
      proximity: { latitude: 31.52, longitude: 74.36 },
      sessionToken: 'sawaari-session-1',
    });

    assert.equal(request.url, 'https://places.googleapis.com/v1/places:autocomplete');
    assert.equal(request.headers['X-Goog-Api-Key'], 'server-key');
    assert.match(request.headers['X-Goog-FieldMask'], /suggestions\.placePrediction\.placeId/);
    const body = JSON.parse(request.body);
    assert.deepEqual(body.includedRegionCodes, ['pk']);
    assert.deepEqual(body.locationBias.circle.center, { latitude: 31.52, longitude: 74.36 });
    assert.equal(body.sessionToken, 'sawaari-session-1');
    assert.deepEqual(suggestions, [{
      id: 'ChIJ-test-place',
      label: 'Lahore Fort',
      detail: 'Lahore, Pakistan',
      country: '',
      point: null,
      precisionNote: 'Google Maps place',
    }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('place details return a validated Google coordinate and preserve the session token', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), ...options };
    return Response.json({
      id: 'ChIJ-test-place',
      displayName: { text: 'Lahore Fort' },
      formattedAddress: 'Fort Road, Lahore, Pakistan',
      location: { latitude: 31.588, longitude: 74.31 },
    });
  };

  try {
    const place = await getGooglePlaceDetails({
      apiKey: 'server-key',
      placeId: 'ChIJ-test-place',
      sessionToken: 'sawaari-session-1',
    });

    assert.equal(request.url, 'https://places.googleapis.com/v1/places/ChIJ-test-place?sessionToken=sawaari-session-1');
    assert.equal(request.method, 'GET');
    assert.equal(request.headers['X-Goog-FieldMask'], 'id,displayName,formattedAddress,location');
    assert.deepEqual(place.point, { latitude: 31.588, longitude: 74.31 });
    assert.equal(place.formattedAddress, 'Fort Road, Lahore, Pakistan');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('missing server API key fails explicitly without making a provider request', async () => {
  await assert.rejects(
    searchGooglePlaces({
      apiKey: '',
      query: 'Lahore',
      scope: 'Pakistan',
      proximity: null,
      sessionToken: '',
    }),
    (error) => error.status === 503 && /not configured/.test(error.message),
  );
});
