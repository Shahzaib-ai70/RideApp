const ROUTES_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const FIELD_MASK = 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline';

function isRecord(value) {
  return typeof value === 'object' && value !== null;
}

function decodePolyline(encoded) {
  if (typeof encoded !== 'string' || encoded.length === 0) {
    const error = new Error('Google Routes returned invalid route geometry.');
    error.status = 502;
    throw error;
  }

  const coordinates = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;

  function readDelta() {
    let result = 0;
    let shift = 0;
    let byte = 0;
    do {
      if (index >= encoded.length || shift > 30) {
        const error = new Error('Google Routes returned invalid route geometry.');
        error.status = 502;
        throw error;
      }
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) {
        const error = new Error('Google Routes returned invalid route geometry.');
        error.status = 502;
        throw error;
      }
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    return result & 1 ? ~(result >> 1) : result >> 1;
  }

  while (index < encoded.length) {
    latitude += readDelta();
    longitude += readDelta();
    const point = { latitude: latitude / 1e5, longitude: longitude / 1e5 };
    if (point.latitude < -90 || point.latitude > 90
      || point.longitude < -180 || point.longitude > 180) {
      const error = new Error('Google Routes returned invalid route geometry.');
      error.status = 502;
      throw error;
    }
    coordinates.push(point);
  }

  return coordinates;
}

function googleTravelMode(mode) {
  if (mode === 'DRIVING') return 'DRIVE';
  if (mode === 'WALKING') return 'WALK';
  if (mode === 'BICYCLING') return 'BICYCLE';
  const error = new Error('Unsupported Google Routes travel mode.');
  error.status = 400;
  throw error;
}

function parseDurationMillis(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(value);
  if (!match) return null;
  const durationMillis = Number(match[1]) * 1000;
  return Number.isFinite(durationMillis) && durationMillis > 0 ? durationMillis : null;
}

export async function getGoogleRoutes({ apiKey, origin, destination, travelMode }) {
  if (!apiKey) {
    const error = new Error('Google Routes is not configured on the API server.');
    error.status = 503;
    throw error;
  }

  const googleMode = googleTravelMode(travelMode);
  let response;
  try {
    response = await fetch(ROUTES_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': FIELD_MASK,
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin.latitude, longitude: origin.longitude } } },
        destination: { location: { latLng: { latitude: destination.latitude, longitude: destination.longitude } } },
        travelMode: googleMode,
        computeAlternativeRoutes: googleMode === 'DRIVE',
        languageCode: 'en',
        units: 'METRIC',
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError') {
      const timeoutError = new Error('Google Routes took too long to respond. Please try again.');
      timeoutError.status = 504;
      throw timeoutError;
    }
    const requestError = new Error('Could not reach Google Routes. Please try again.');
    requestError.status = 502;
    throw requestError;
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      const keyError = new Error('Google Routes rejected the server key. Check Routes API, billing, and key restrictions.');
      keyError.status = 503;
      throw keyError;
    }
    if (response.status === 429) {
      const quotaError = new Error('Google Routes is temporarily rate-limited. Please try again shortly.');
      quotaError.status = 429;
      throw quotaError;
    }
    console.error('Google Routes request failed:', response.status);
    const upstreamError = new Error('Google Routes could not calculate this trip. Please try again.');
    upstreamError.status = 502;
    throw upstreamError;
  }

  if (!isRecord(payload) || !Array.isArray(payload.routes)) {
    const responseError = new Error('Google Routes returned an invalid response.');
    responseError.status = 502;
    throw responseError;
  }

  return payload.routes.map((route) => {
    if (!isRecord(route) || !isRecord(route.polyline)) {
      const error = new Error('Google Routes returned invalid route details.');
      error.status = 502;
      throw error;
    }
    const distanceMeters = route.distanceMeters;
    const durationMillis = parseDurationMillis(route.duration);
    if (typeof distanceMeters !== 'number' || !Number.isFinite(distanceMeters) || distanceMeters <= 0
      || durationMillis === null) {
      const error = new Error('Google Routes returned invalid route details.');
      error.status = 502;
      throw error;
    }

    const path = decodePolyline(route.polyline.encodedPolyline);
    if (path.length < 2) {
      const error = new Error('Google Routes returned invalid route geometry.');
      error.status = 502;
      throw error;
    }
    return { distanceMeters, durationMillis, path };
  });
}
