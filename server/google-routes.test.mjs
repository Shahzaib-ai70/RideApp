import assert from 'node:assert/strict';
import test from 'node:test';
import { getGoogleRoutes } from './google-routes.mjs';

const SAMPLE_POLYLINE = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';

test('Google Routes returns decoded alternatives and sends the expected request', async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), ...options };
    return Response.json({
      routes: [{
        distanceMeters: 1234,
        duration: '165.5s',
        polyline: { encodedPolyline: SAMPLE_POLYLINE },
      }],
    });
  };

  try {
    const routes = await getGoogleRoutes({
      apiKey: 'server-key',
      origin: { latitude: 38.5, longitude: -120.2 },
      destination: { latitude: 43.252, longitude: -126.453 },
      travelMode: 'DRIVING',
    });

    assert.equal(request.url, 'https://routes.googleapis.com/directions/v2:computeRoutes');
    assert.equal(request.headers['X-Goog-Api-Key'], 'server-key');
    assert.equal(
      request.headers['X-Goog-FieldMask'],
      'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
    );
    const body = JSON.parse(request.body);
    assert.equal(body.travelMode, 'DRIVE');
    assert.equal(body.computeAlternativeRoutes, true);
    assert.deepEqual(routes, [{
      distanceMeters: 1234,
      durationMillis: 165500,
      path: [
        { latitude: 38.5, longitude: -120.2 },
        { latitude: 40.7, longitude: -120.95 },
        { latitude: 43.252, longitude: -126.453 },
      ],
    }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('walking and bicycling use Routes API mode values without alternative routes', async () => {
  const originalFetch = globalThis.fetch;
  const modes = [];
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    modes.push({ mode: body.travelMode, alternatives: body.computeAlternativeRoutes });
    return Response.json({ routes: [] });
  };

  try {
    await getGoogleRoutes({
      apiKey: 'server-key',
      origin: { latitude: 31.5, longitude: 74.3 },
      destination: { latitude: 31.6, longitude: 74.4 },
      travelMode: 'WALKING',
    });
    await getGoogleRoutes({
      apiKey: 'server-key',
      origin: { latitude: 31.5, longitude: 74.3 },
      destination: { latitude: 31.6, longitude: 74.4 },
      travelMode: 'BICYCLING',
    });

    assert.deepEqual(modes, [
      { mode: 'WALK', alternatives: false },
      { mode: 'BICYCLE', alternatives: false },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('missing server API key fails explicitly without making a provider request', async () => {
  await assert.rejects(
    getGoogleRoutes({
      apiKey: '',
      origin: { latitude: 31.5, longitude: 74.3 },
      destination: { latitude: 31.6, longitude: 74.4 },
      travelMode: 'DRIVING',
    }),
    (error) => error.status === 503 && /not configured/.test(error.message),
  );
});
