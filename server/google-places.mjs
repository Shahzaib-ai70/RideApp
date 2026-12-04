const PLACES_API = 'https://places.googleapis.com/v1';
const AUTOCOMPLETE_FIELD_MASK = [
  'suggestions.placePrediction.placeId',
  'suggestions.placePrediction.text.text',
  'suggestions.placePrediction.structuredFormat.mainText.text',
  'suggestions.placePrediction.structuredFormat.secondaryText.text',
].join(',');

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

async function requestGooglePlaces({ apiKey, url, fieldMask, body }) {
  if (!apiKey) {
    throw Object.assign(new Error('Google Places is not configured on the API server.'), {
      status: 503,
    });
  }

  let response;
  try {
    response = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': fieldMask,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError';
    throw Object.assign(
      new Error(timedOut
        ? 'Google Places timed out. Try again.'
        : 'Google Places is temporarily unreachable. Try again.'),
      { status: timedOut ? 504 : 502 },
    );
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw Object.assign(new Error(
        'Google Places rejected its server key. Check Places API (New), billing, and the key restrictions.',
      ), { status: 503 });
    }
    if (response.status === 429) {
      throw Object.assign(new Error('Google Places is rate-limited. Try again shortly.'), {
        status: 429,
      });
    }
    console.error('Google Places request failed:', response.status);
    throw Object.assign(new Error('Google Places could not complete this request.'), {
      status: 502,
    });
  }
  if (!isRecord(payload)) {
    throw Object.assign(new Error('Google Places returned an invalid response.'), {
      status: 502,
    });
  }
  return payload;
}

export async function searchGooglePlaces({
  apiKey,
  query,
  scope,
  proximity,
  sessionToken,
}) {
  const body = {
    input: query,
    languageCode: 'en',
    regionCode: 'pk',
    ...(scope === 'Pakistan' ? { includedRegionCodes: ['pk'] } : {}),
    ...(validPoint(proximity) ? {
      locationBias: {
        circle: {
          center: {
            latitude: proximity.latitude,
            longitude: proximity.longitude,
          },
          radius: 50000,
        },
      },
    } : {}),
    ...(sessionToken ? { sessionToken } : {}),
  };
  const payload = await requestGooglePlaces({
    apiKey,
    url: `${PLACES_API}/places:autocomplete`,
    fieldMask: AUTOCOMPLETE_FIELD_MASK,
    body,
  });

  if (!Array.isArray(payload.suggestions)) {
    throw Object.assign(new Error('Google Places returned an invalid response.'), {
      status: 502,
    });
  }

  return payload.suggestions.flatMap((item) => {
    const prediction = item?.placePrediction;
    const id = prediction?.placeId;
    const label = prediction?.structuredFormat?.mainText?.text
      || prediction?.text?.text;
    if (typeof id !== 'string' || !id || typeof label !== 'string' || !label) return [];
    return [{
      id,
      label,
      detail: prediction?.structuredFormat?.secondaryText?.text ?? '',
      country: '',
      point: null,
      precisionNote: 'Google Maps place',
    }];
  });
}

export async function getGooglePlaceDetails({ apiKey, placeId, sessionToken }) {
  const url = new URL(`${PLACES_API}/places/${encodeURIComponent(placeId)}`);
  if (sessionToken) url.searchParams.set('sessionToken', sessionToken);
  const payload = await requestGooglePlaces({
    apiKey,
    url,
    fieldMask: 'id,displayName,formattedAddress,location',
  });
  const location = payload.location;
  if (typeof payload.id !== 'string' || !validPoint(location)) {
    throw Object.assign(new Error('Google Places did not return valid coordinates.'), {
      status: 502,
    });
  }

  const formattedAddress = typeof payload.formattedAddress === 'string'
    ? payload.formattedAddress
    : '';
  const label = typeof payload.displayName?.text === 'string'
    ? payload.displayName.text
    : formattedAddress;
  if (!label) {
    throw Object.assign(new Error('Google Places did not return a place name.'), {
      status: 502,
    });
  }

  return {
    id: payload.id,
    label,
    detail: formattedAddress,
    country: '',
    point: { latitude: location.latitude, longitude: location.longitude },
    formattedAddress: formattedAddress || undefined,
    precisionNote: 'Google Maps place',
  };
}
