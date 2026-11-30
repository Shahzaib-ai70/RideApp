import type { MapPoint } from './ride-map.types';

export type SearchScope = 'Pakistan' | 'Worldwide';

export type PlaceSuggestion = {
  id: string;
  label: string;
  detail: string;
  country: string;
  point: MapPoint | null;
  formattedAddress?: string;
  precisionNote?: string;
  prediction?: google.maps.places.PlacePrediction;
};
