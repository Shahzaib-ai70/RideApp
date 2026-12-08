import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY = 'test-android-key';
process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_CERT_SHA1 = '00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00';

const { retrieveGooglePlace, searchGooglePlaces } = await import('./google-places.mobile.ts');

test('Google Places autocomplete and details share an Android-restricted session', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const headers = new Headers(init.headers);
    requests.push({ url, init, headers });
    if (url.pathname.endsWith(':autocomplete')) {
      return new Response(JSON.stringify({
        suggestions: [{
          placePrediction: {
            placeId: 'ChIJ-test-place',
            text: { text: 'Sawaari Market, Lahore, Pakistan' },
            structuredFormat: {
              mainText: { text: 'Sawaari Market' },
              secondaryText: { text: 'Lahore, Pakistan' },
            },
          },
        }],
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      formattedAddress: 'Sawaari Market, Lahore, Pakistan',
      location: { latitude: 31.52, longitude: 74.35 },
    }), { status: 200 });
  };

  try {
    const suggestions = await searchGooglePlaces(
      'Sawaari Market',
      'Pakistan',
      { latitude: 31.5, longitude: 74.3 },
      new AbortController().signal,
    );
    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0].label, 'Sawaari Market');
    assert.equal(suggestions[0].detail, 'Lahore, Pakistan');
    assert.equal(suggestions[0].point, null);

    const details = await retrieveGooglePlace(suggestions[0].googlePlaceId);
    assert.deepEqual(details.point, { latitude: 31.52, longitude: 74.35 });
    assert.equal(details.label, 'Sawaari Market, Lahore, Pakistan');
    assert.equal(requests.length, 2);
    assert.equal(requests[0].headers.get('X-Android-Package'), 'com.sawaari.online');
    assert.equal(requests[0].headers.get('X-Android-Cert'), process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_CERT_SHA1);
    assert.equal(requests[1].url.searchParams.get('sessionToken'), JSON.parse(requests[0].init.body).sessionToken);
    assert.equal(requests[1].headers.get('X-Goog-FieldMask'), 'location,formattedAddress,displayName');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Google Places surfaces API errors instead of showing empty results', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    error: { message: 'Places API is not enabled.' },
  }), { status: 403 });

  try {
    await assert.rejects(
      searchGooglePlaces(
        'Lahore',
        'Pakistan',
        { latitude: 31.5, longitude: 74.3 },
        new AbortController().signal,
      ),
      /Places API is not enabled/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
