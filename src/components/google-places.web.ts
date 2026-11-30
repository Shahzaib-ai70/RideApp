import type { MapPoint } from './ride-map.types';
import type { PlaceSuggestion, SearchScope } from './place-search.types';
import { loadGoogleMaps } from './google-maps-loader.web';

let autocompleteSessionToken: google.maps.places.AutocompleteSessionToken | null = null;

function throwIfAborted(signal: AbortSignal) {
  if (!signal.aborted) return;
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  throw error;
}

export function resetGooglePlacesSession() {
  autocompleteSessionToken = null;
}

export async function searchGooglePlaces(
  query: string,
  scope: SearchScope,
  proximity: MapPoint,
  signal: AbortSignal,
): Promise<PlaceSuggestion[]> {
  await loadGoogleMaps();
  throwIfAborted(signal);

  autocompleteSessionToken ??= new google.maps.places.AutocompleteSessionToken();
  const { suggestions } = await google.maps.places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
    input: query,
    language: 'en',
    sessionToken: autocompleteSessionToken,
    locationBias: {
      center: { lat: proximity.latitude, lng: proximity.longitude },
      radius: 50000,
    },
    ...(scope === 'Pakistan' ? { includedRegionCodes: ['pk'] } : {}),
  });
  throwIfAborted(signal);

  return suggestions.flatMap((suggestion): PlaceSuggestion[] => {
    const prediction = suggestion.placePrediction;
    if (!prediction) return [];
    return [{
      id: prediction.placeId,
      label: prediction.mainText?.text || prediction.text.text,
      detail: prediction.secondaryText?.text ?? '',
      country: scope === 'Pakistan' ? 'Pakistan' : '',
      point: null,
      precisionNote: 'Google Maps place',
      prediction,
    }];
  });
}

export async function resolveGooglePlace(
  suggestion: PlaceSuggestion,
  signal: AbortSignal,
): Promise<PlaceSuggestion> {
  throwIfAborted(signal);
  if (!suggestion.prediction) {
    throw new Error('This Google Maps result is no longer available. Search again and select a result.');
  }

  const place = suggestion.prediction.toPlace();
  try {
    await place.fetchFields({
      fields: ['displayName', 'formattedAddress', 'location'],
    });
  } finally {
    autocompleteSessionToken = null;
  }
  throwIfAborted(signal);

  const location = place.location;
  if (!location) {
    throw new Error('Google Maps did not return coordinates for this place. Choose another result.');
  }

  const point = { latitude: location.lat(), longitude: location.lng() };
  if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) {
    throw new Error('Google Maps returned invalid coordinates for this place.');
  }

  return {
    ...suggestion,
    label: place.displayName || suggestion.label,
    detail: place.formattedAddress || suggestion.detail,
    point,
    formattedAddress: place.formattedAddress ?? undefined,
    prediction: undefined,
  };
}
