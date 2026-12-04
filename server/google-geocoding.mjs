const GEOCODING_URL = 'https://maps.googleapis.com/maps/api/geocode/json';

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validPoint(point) {
  return isRecord(point)
    && Number.isFinite(point.latitude)
    && point.latitude >= -90
    && point.latitude <= 90
    && Number.isFinite(point.longitude)
    && point.longitude >= -180
    && point.longitude <= 180;
}

function geocodingError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export async function reverseGoogleGeocode({ apiKey, point }) {
  if (!apiKey) {
    throw geocodingError('Google Geocoding is not configured on the API server.', 503);
  }
  if (!validPoint(point)) {
    throw geocodingError('Provide valid coordinates for reverse geocoding.', 400);
  }

  const url = new URL(GEOCODING_URL);
  url.searchParams.set('latlng', `${point.latitude},${point.longitude}`);
  url.searchParams.set('language', 'en');
  url.searchParams.set('key', apiKey);

  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError';
    throw geocodingError(
      timedOut ? 'Google Geocoding took too long to respond. Try again.' : 'Could not reach Google Geocoding. Try again.',
      timedOut ? 504 : 502,
    );
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw geocodingError(
        'Google Geocoding rejected the server key. Check Geocoding API, billing, and key restrictions.',
        503,
      );
    }
    if (response.status === 429) {
      throw geocodingError('Google Geocoding is rate-limited. Try again shortly.', 429);
    }
    console.error('Google Geocoding request failed:', response.status);
    throw geocodingError('Google Geocoding could not complete this request.', 502);
  }
  if (!isRecord(payload) || typeof payload.status !== 'string') {
    throw geocodingError('Google Geocoding returned an invalid response.', 502);
  }
  if (payload.status === 'ZERO_RESULTS') {
    throw geocodingError('Google Maps could not find an address for this location.', 404);
  }
  if (payload.status === 'OVER_QUERY_LIMIT') {
    throw geocodingError('Google Geocoding is rate-limited. Try again shortly.', 429);
  }
  if (payload.status === 'REQUEST_DENIED') {
    throw geocodingError(
      'Google Geocoding rejected the server key. Check Geocoding API, billing, and key restrictions.',
      503,
    );
  }
  if (payload.status !== 'OK' || !Array.isArray(payload.results)) {
    console.error('Google Geocoding returned status:', payload.status);
    throw geocodingError('Google Geocoding could not find an address for this location.', 502);
  }

  const formattedAddress = payload.results[0]?.formatted_address;
  if (typeof formattedAddress !== 'string' || !formattedAddress.trim()) {
    throw geocodingError('Google Geocoding returned no formatted address.', 502);
  }
  return formattedAddress;
}
