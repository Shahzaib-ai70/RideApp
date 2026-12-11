import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import { Link, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Pressable, Text, TextInput } from './AppText';
import RideMap from './RideMap';
import type {
  MapPoint,
  MapType,
  NearbyMapDriver,
  RideRouteOption,
  RouteTravelMode,
} from './ride-map.types';
import type { PlaceSuggestion, SearchScope } from './place-search.types';
import {
  getGoogleDrivingDuration as getDrivingDuration,
  getGoogleDirections as getRideDirections,
  reverseGoogleGeocode as reverseGeocode,
} from './maps-services';
import { useInAppNotice } from './InAppNoticeProvider';
import AccountPanel from './AccountPanel';
import { useAuth } from '../lib/AuthContext';
import { apiRequest } from '../lib/api';
import { RIDES_STORAGE_KEY } from '../lib/storageKeys';
import { useLanguage } from '../lib/LanguageContext';
import type { AppLanguage } from '../lib/LanguageContext';
import VehicleArt from './VehicleArt';
import RideChatModal from './RideChatModal';
import SupportChatModal from './SupportChatModal';

type Coordinate = MapPoint;
type MapViewport = Coordinate & { latitudeDelta: number; longitudeDelta: number };

type Vehicle = 'Bike' | 'Rickshaw' | 'Car' | 'Premium';
type Screen = 'Ride' | 'Trips' | 'Profile';
type RouteField = 'pickup' | 'destination';
type SafetyTopicKey =
  | 'proactive_support'
  | 'driver_review'
  | 'privacy'
  | 'ride_safety'
  | 'accident_steps'
  | 'emergency_contacts';

const SAFETY_TOPICS: {
  key: SafetyTopicKey;
  title: string;
  summary: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  instructions: string[];
}[] = [
  {
    key: 'proactive_support',
    title: 'Support when you need it',
    summary: 'How to reach Sawaari and what support is available.',
    icon: 'chatbubbles-outline',
    instructions: [
      'Use Help & support in your Profile to start a chat with the Sawaari support team.',
      'For a faster response, include your ride details and a clear description of the issue. Never send your password or one-time verification code.',
      'Sawaari support is not an emergency service. If anyone is in immediate danger, call local emergency services first.',
    ],
  },
  {
    key: 'driver_review',
    title: 'Driver and vehicle review',
    summary: 'What Sawaari checks before driver mode is approved.',
    icon: 'shield-checkmark-outline',
    instructions: [
      'Driver applications and submitted identity and vehicle documents are reviewed by Sawaari administrators before driver mode is approved.',
      'This is a manual platform review, not a government identity check or a guarantee of a person’s conduct or document authenticity.',
      'After a ride is accepted, check that the driver and vehicle details shown in the app match the person and vehicle arriving.',
    ],
  },
  {
    key: 'privacy',
    title: 'Keep your information private',
    summary: 'Simple ways to protect your account and personal details.',
    icon: 'lock-closed-outline',
    instructions: [
      'Never share your password or one-time verification codes, including with someone claiming to be support.',
      'Share pickup and destination details only as needed for your ride. Address search and map features may send search text or coordinates to the map provider.',
      'Review the Privacy Policy from your Profile to see what information the service uses and shares.',
    ],
  },
  {
    key: 'ride_safety',
    title: 'Before and during every ride',
    summary: 'Practical checks for riders and drivers.',
    icon: 'car-outline',
    instructions: [
      'Before starting, confirm the pickup, destination, vehicle, and final fare with the other person.',
      'Check the arriving vehicle and driver details against the accepted ride in the app. Do not start if they do not match.',
      'Use a seat belt or helmet where available, keep belongings with you, and tell someone you trust about your trip if you feel safer doing so.',
      'Sawaari does not currently provide SOS or live trip monitoring. Contact local emergency services if you need urgent help.',
    ],
  },
  {
    key: 'accident_steps',
    title: 'If there is an accident',
    summary: 'Immediate steps to help keep people safe.',
    icon: 'warning-outline',
    instructions: [
      'Move away from traffic or other immediate danger if it is safe to do so. Do not put yourself at risk.',
      'Call the local ambulance or rescue service. In Punjab, Rescue 1122 lists 1122 as its emergency number; availability and numbers can vary by area.',
      'For police assistance in Punjab, Punjab Police lists 15. Give responders your exact location, the number of people involved, and any immediate hazards.',
      'Do not move an injured person unless there is an immediate danger. Follow the emergency operator’s instructions.',
      'Once everyone is safe, contact Sawaari support about the ride. Support cannot dispatch emergency responders.',
    ],
  },
  {
    key: 'emergency_contacts',
    title: 'Plan an emergency contact',
    summary: 'Prepare a trusted person before your trip.',
    icon: 'people-outline',
    instructions: [
      'Save a trusted person’s phone number in your device before you travel.',
      'If you want someone to know your plans, send them your pickup, destination, and expected arrival time yourself.',
      'Sawaari does not currently store emergency contacts or automatically share trips with them.',
      'If you need immediate help, call your local emergency service directly.',
    ],
  },
];

type Ride = {
  id: string;
  createdAt: string;
  pickup: Coordinate;
  pickupAddress: string;
  destination: Coordinate;
  destinationAddress: string;
  vehicle: Vehicle;
  offer: number;
  cloud?: boolean;
};
type NearbyDriver = NearbyMapDriver & {
  driver_id: string;
  driver_name: string;
  vehicle: Vehicle;
  distance_m: number;
  updated_at: string;
};
type RideServerStatus = {
  status: string;
  rider_report_status?: 'open' | 'reviewing' | 'resolved' | 'dismissed' | null;
  agreed_fare: number | null;
  driver_name: string;
  driver_vehicle: string;
  driver_vehicle_make?: string;
  driver_vehicle_model?: string;
  driver_vehicle_year?: number | null;
  driver_vehicle_color?: string;
  driver_vehicle_registration_number?: string;
  driver_photo_url?: string | null;
  driver_rating?: number | null;
  driver_rating_count?: number;
  driver_completed_rides?: number;
  rider_rating?: number | null;
  driver_location_updated_at: string | null;
  driver_location: Coordinate | null;
  driver_offer_status: 'pending' | 'rejected' | 'accepted' | null;
  offer_driver_name: string;
  offer_driver_vehicle: string;
  driver_offer_fare: number | null;
};
type DriverArrivalEstimate = {
  rideId: string;
  state: 'ready' | 'unavailable';
  durationSeconds: number | null;
};

const ROUTING_CONFIGURED = Platform.OS !== 'web'
  || Boolean(process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY);
const ROUTING_PROVIDER = 'Google Maps';
const ROUTING_SETUP_MESSAGE = Platform.OS === 'web'
  ? 'Add EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY to .env.'
  : 'Configure GOOGLE_MAPS_SERVER_API_KEY on the VPS and enable Routes API, Geocoding API, and Places API (New).';
const SEARCH_SCOPE: SearchScope = Platform.OS === 'web' ? 'Worldwide' : 'Pakistan';
const WHATSAPP_SUPPORT_NUMBER = (process.env.EXPO_PUBLIC_WHATSAPP_SUPPORT_NUMBER ?? '')
  .replace(/\D/g, '');
const DEFAULT_REGION: MapViewport = {
  latitude: 24.8607,
  longitude: 67.0011,
  latitudeDelta: 0.045,
  longitudeDelta: 0.045,
};
const VEHICLES: { name: Vehicle; detail: string }[] = [
  { name: 'Bike', detail: '1 seat' },
  { name: 'Rickshaw', detail: '3 seats' },
  { name: 'Car', detail: '4 seats' },
  { name: 'Premium', detail: 'Comfort' },
];
const FARE_RATES: Record<Vehicle, { base: number; perKm: number }> = {
  Bike: { base: 50, perKm: 30 },
  Rickshaw: { base: 80, perKm: 45 },
  Car: { base: 120, perKm: 55 },
  Premium: { base: 200, perKm: 80 },
};
const COLORS = {
  ink: '#12273A',
  muted: '#63798A',
  green: '#0B786F',
  lime: '#D9F5EA',
  paper: '#F1F6F5',
  line: '#DCE8E5',
  white: '#FFFFFF',
  orange: '#E79A54',
  red: '#C34242',
};

function coordinatesLabel(point: Coordinate | null) {
  if (!point) return '';
  return `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`;
}

function formatRouteDuration(durationMillis: number) {
  const minutes = Math.max(1, Math.round(durationMillis / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return remaining ? `${hours} hr ${remaining} min` : `${hours} hr`;
}

function estimateStraightLineDistance(pickup: Coordinate, destination: Coordinate) {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(destination.latitude - pickup.latitude);
  const longitudeDelta = radians(destination.longitude - pickup.longitude);
  const latitude1 = radians(pickup.latitude);
  const latitude2 = radians(destination.latitude);
  const rawHaversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(latitude1) * Math.cos(latitude2) * Math.sin(longitudeDelta / 2) ** 2;
  const haversine = Math.min(1, Math.max(0, rawHaversine));
  return Math.max(0.1, 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine)));
}

function estimateFare(distanceKm: number, rideVehicle: Vehicle) {
  const { base, perKm } = FARE_RATES[rideVehicle];
  return Math.ceil((base + distanceKm * perKm) / 10) * 10;
}

function addressOrCoordinates(address: string, point: Coordinate) {
  return address && address !== 'Finding address...' ? address : coordinatesLabel(point);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isCoordinate(value: unknown): value is Coordinate {
  return isRecord(value)
    && typeof value.latitude === 'number'
    && Number.isFinite(value.latitude)
    && typeof value.longitude === 'number'
    && Number.isFinite(value.longitude);
}

function isSameLocation(left: Coordinate, right: Coordinate) {
  return Math.abs(left.latitude - right.latitude) < 0.000001
    && Math.abs(left.longitude - right.longitude) < 0.000001;
}

function isRide(value: unknown): value is Ride {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string'
    && typeof value.createdAt === 'string'
    && Number.isFinite(Date.parse(value.createdAt))
    && isCoordinate(value.pickup)
    && typeof value.pickupAddress === 'string'
    && isCoordinate(value.destination)
    && typeof value.destinationAddress === 'string'
    && VEHICLES.some((item) => item.name === value.vehicle)
    && typeof value.offer === 'number'
    && Number.isFinite(value.offer)
    && value.offer > 0
    && (!('cloud' in value) || typeof value.cloud === 'boolean');
}

function formatTime(dateString: string, language: AppLanguage) {
  return new Date(dateString).toLocaleString(language === 'ur' ? 'ur-PK' : undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function SawaariApp({ screen }: { screen: Screen }) {
  const router = useRouter();
  const { notify, confirm } = useInAppNotice();
  const { configured, session } = useAuth();
  const { language, setLanguage, t } = useLanguage();
  const { width } = useWindowDimensions();
  const wideLayout = Platform.OS === 'web' && width >= 980;
  const [region, setRegion] = useState(DEFAULT_REGION);
  const [pickup, setPickup] = useState<Coordinate | null>(null);
  const [destination, setDestination] = useState<Coordinate | null>(null);
  const [pickupAddress, setPickupAddress] = useState('');
  const [destinationAddress, setDestinationAddress] = useState('');
  const [searchField, setSearchField] = useState<RouteField | null>(null);
  const [mapPickField, setMapPickField] = useState<RouteField | null>(null);
  const [mapPickPoint, setMapPickPoint] = useState<Coordinate | null>(null);
  const [mapPickAddress, setMapPickAddress] = useState('');
  const [mapType, setMapType] = useState<MapType>('standard');
  const [mapFullscreen, setMapFullscreen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSuggestion[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [vehicle, setVehicle] = useState<Vehicle>('Car');
  const [offer, setOffer] = useState('');
  const [customOffer, setCustomOffer] = useState(false);
  const [rides, setRides] = useState<Ride[]>([]);
  const [activeRideId, setActiveRideId] = useState<string | null>(null);
  const [updatingRideOffer, setUpdatingRideOffer] = useState(false);
  const [respondingToOffer, setRespondingToOffer] = useState(false);
  const [submittingRating, setSubmittingRating] = useState<string | null>(null);
  const [reportingRideId, setReportingRideId] = useState<string | null>(null);
  const [reportCategory, setReportCategory] = useState<'safety' | 'behavior' | 'vehicle' | 'fare' | 'other'>('safety');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState<string | null>(null);
  const [reportError, setReportError] = useState('');
  const [locationGranted, setLocationGranted] = useState(false);
  const [loadingLocation, setLoadingLocation] = useState(false);
  const [locationPromptVisible, setLocationPromptVisible] = useState(false);
  const [supportChatVisible, setSupportChatVisible] = useState(false);
  const [languagePickerVisible, setLanguagePickerVisible] = useState(false);
  const [safetyCentreVisible, setSafetyCentreVisible] = useState(false);
  const [selectedSafetyTopic, setSelectedSafetyTopic] = useState<SafetyTopicKey | null>(null);
  const [safetyActionError, setSafetyActionError] = useState('');
  const [pendingEmergencyNumber, setPendingEmergencyNumber] = useState<'15' | '1122' | null>(null);
  const [rideChatVisible, setRideChatVisible] = useState(false);
  const [rideChatRequestId, setRideChatRequestId] = useState<string | null>(null);
  const [locationCanAskAgain, setLocationCanAskAgain] = useState(true);
  const [loadingRides, setLoadingRides] = useState(true);
  const [storageError, setStorageError] = useState('');
  const [addressError, setAddressError] = useState('');
  const [routeDistanceKm, setRouteDistanceKm] = useState<number | null>(null);
  const [routeError, setRouteError] = useState('');
  const [routeTravelMode, setRouteTravelMode] = useState<RouteTravelMode>('DRIVING');
  const [routeOptions, setRouteOptions] = useState<RideRouteOption[]>([]);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [routeLoading, setRouteLoading] = useState(false);
  const selectedRouteIndexRef = useRef(0);
  const customOfferRef = useRef(false);
  const vehicleRef = useRef<Vehicle>('Car');
  const [nearbyDrivers, setNearbyDrivers] = useState<Record<string, NearbyDriver[]>>({});
  const [rideStatuses, setRideStatuses] = useState<Record<string, RideServerStatus>>({});
  const [driverArrivalEstimate, setDriverArrivalEstimate] = useState<DriverArrivalEstimate | null>(null);
  const arrivalEstimateRequestAtRef = useRef<{ rideId: string; at: number }>({ rideId: '', at: 0 });
  const arrivalEstimateControllerRef = useRef<AbortController | null>(null);
  const [tripMapRegions, setTripMapRegions] = useState<Record<string, MapViewport>>({});
  const [matchingError, setMatchingError] = useState('');
  const showMessage = useCallback((title: string, message: string) => {
    notify({ title, message });
  }, [notify]);
  const chooseLanguage = async (nextLanguage: 'en' | 'ur') => {
    try {
      await setLanguage(nextLanguage);
      setLanguagePickerVisible(false);
    } catch (error) {
      notify({
        title: t('Could not save language'),
        message: error instanceof Error ? error.message : t('Please try again.'),
      });
    }
  };
  const openEmergencyDialer = async (number: '15' | '1122') => {
    try {
      await Linking.openURL(`tel:${number}`);
      setSafetyActionError('');
      setPendingEmergencyNumber(null);
    } catch (error) {
      console.error(`Could not open the phone dialer for ${number}.`, error);
      setSafetyActionError(t('Could not open the phone dialer. Please call your local emergency number directly.'));
    }
  };
  const requestEmergencyDialer = (number: '15' | '1122') => {
    setSafetyActionError('');
    setPendingEmergencyNumber(number);
  };
  const openSafetyTopic = (topic: SafetyTopicKey) => {
    setSafetyActionError('');
    setSelectedSafetyTopic(topic);
  };
  const openRideChat = (rideId: string) => {
    setRideChatRequestId(rideId);
    setRideChatVisible(true);
  };
  const directDistanceKm = pickup && destination
    && (Math.abs(pickup.latitude - destination.latitude) >= 0.0001
      || Math.abs(pickup.longitude - destination.longitude) >= 0.0001)
    ? estimateStraightLineDistance(pickup, destination)
    : null;
  const fareDistanceKm = routeDistanceKm ?? directDistanceKm;
  const suggestedFare = fareDistanceKm === null ? null : estimateFare(fareDistanceKm, vehicle);
  const routeStatusError = !ROUTING_CONFIGURED && pickup && destination
    ? `${ROUTING_PROVIDER} is not configured. ${ROUTING_SETUP_MESSAGE}`
    : routeError;

  useEffect(() => {
    selectedRouteIndexRef.current = selectedRouteIndex;
    customOfferRef.current = customOffer;
    vehicleRef.current = vehicle;
  }, [customOffer, selectedRouteIndex, vehicle]);

  useEffect(() => {
    if (Platform.OS === 'web' || screen !== 'Ride') return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (!pickup || !destination) {
        setRouteOptions([]);
        setRouteDistanceKm(null);
        setRouteError('');
        setRouteLoading(false);
        return;
      }
      if (!ROUTING_CONFIGURED) {
        setRouteOptions([]);
        setRouteDistanceKm(null);
        setRouteError(`${ROUTING_PROVIDER} is not configured. ${ROUTING_SETUP_MESSAGE}`);
        setRouteLoading(false);
        return;
      }
      if (isSameLocation(pickup, destination)) {
        setRouteOptions([]);
        setRouteDistanceKm(null);
        setRouteError('Pickup and destination are the same location. Choose a different destination.');
        setRouteLoading(false);
        return;
      }
      setRouteLoading(true);
      setRouteOptions([]);
      setRouteDistanceKm(null);
      setRouteError('');
      setSelectedRouteIndex(0);
      void getRideDirections(pickup, destination, routeTravelMode, controller.signal)
        .then((options) => {
          if (controller.signal.aborted) return;
          if (options.length === 0) {
            throw new Error(`${ROUTING_PROVIDER} could not find a route for these locations.`);
          }
          setRouteOptions(options);
          const index = Math.min(selectedRouteIndexRef.current, options.length - 1);
          setSelectedRouteIndex(index);
          const distanceKm = options[index].distanceMeters / 1000;
          setRouteDistanceKm(distanceKm);
          if (!customOfferRef.current) {
            setOffer(String(estimateFare(distanceKm, vehicleRef.current)));
          }
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setRouteError(error instanceof Error ? error.message : 'Could not calculate the road route.');
        })
        .finally(() => {
          if (!controller.signal.aborted) setRouteLoading(false);
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [destination, pickup, routeTravelMode, screen]);

  useEffect(() => {
    if (Platform.OS !== 'web' || screen !== 'Ride') return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (!pickup || !destination) {
        setRouteOptions([]);
        setRouteDistanceKm(null);
        setRouteError('');
        setRouteLoading(false);
        return;
      }
      if (!ROUTING_CONFIGURED) {
        setRouteOptions([]);
        setRouteDistanceKm(null);
        setRouteError(`${ROUTING_PROVIDER} is not configured. ${ROUTING_SETUP_MESSAGE}`);
        setRouteLoading(false);
        return;
      }
      if (isSameLocation(pickup, destination)) {
        setRouteOptions([]);
        setRouteDistanceKm(null);
        setRouteError('Pickup and destination are the same location. Choose a different destination.');
        setRouteLoading(false);
        return;
      }
      setRouteLoading(true);
      setRouteOptions([]);
      setRouteDistanceKm(null);
      setRouteError('');
      setSelectedRouteIndex(0);
      void getRideDirections(pickup, destination, routeTravelMode, controller.signal)
        .then((options) => {
          if (controller.signal.aborted) return;
          if (options.length === 0) {
            throw new Error(`${ROUTING_PROVIDER} could not find a route for these locations.`);
          }
          setRouteOptions(options);
          const index = Math.min(selectedRouteIndexRef.current, options.length - 1);
          setSelectedRouteIndex(index);
          const distanceKm = options[index].distanceMeters / 1000;
          setRouteDistanceKm(distanceKm);
          if (!customOfferRef.current) {
            setOffer(String(estimateFare(distanceKm, vehicleRef.current)));
          }
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setRouteError(error instanceof Error ? error.message : `Could not calculate the ${ROUTING_PROVIDER} route.`);
        })
        .finally(() => {
          if (!controller.signal.aborted) setRouteLoading(false);
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [destination, pickup, routeTravelMode, screen]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(RIDES_STORAGE_KEY)
      .then((value) => {
        if (!active || !value) return;
        const savedRides: unknown = JSON.parse(value);
        if (!Array.isArray(savedRides) || !savedRides.every(isRide)) {
          throw new Error('Stored ride history is invalid.');
        }
        setRides(savedRides);
      })
      .catch(() => {
        if (active) setStorageError('Trip history could not be loaded from this device.');
      })
      .finally(() => {
        if (active) setLoadingRides(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if ((screen !== 'Ride' && screen !== 'Trips') || !configured || !session) return undefined;
    let active = true;
    const refreshMatches = async () => {
      const cloudRides = rides.filter((ride) => ride.cloud
        && (screen === 'Trips' || activeRideId === null || ride.id === activeRideId));
      if (cloudRides.length === 0) return;
      const driverResults: Record<string, NearbyDriver[]> = {};
      const statusResults: Record<string, RideServerStatus> = {};
      const errors: string[] = [];

      await Promise.all(cloudRides.map(async (ride) => {
        try {
          const result = await apiRequest<{
            drivers: unknown[];
            status: unknown;
          }>(`/rides/${encodeURIComponent(ride.id)}/matches`);
          if (Array.isArray(result.drivers)) {
            driverResults[ride.id] = result.drivers.filter((candidate: unknown): candidate is NearbyDriver => {
              if (typeof candidate !== 'object' || candidate === null) return false;
              const driver = candidate as Record<string, unknown>;
              return typeof driver.driver_id === 'string'
                && typeof driver.driver_name === 'string'
                && VEHICLES.some((item) => item === driver.vehicle)
                && typeof driver.latitude === 'number'
                && Number.isFinite(driver.latitude)
                && typeof driver.longitude === 'number'
                && Number.isFinite(driver.longitude)
                && typeof driver.distance_m === 'number'
                && Number.isFinite(driver.distance_m)
                && typeof driver.updated_at === 'string';
            });
          }
          if (typeof result.status === 'object' && result.status !== null) {
            const status = result.status as Record<string, unknown>;
            if (typeof status.status === 'string'
              && typeof status.driver_name === 'string'
              && typeof status.driver_vehicle === 'string'
              && typeof status.offer_driver_name === 'string'
              && typeof status.offer_driver_vehicle === 'string') {
              const locationCandidate = {
                latitude: status.driver_latitude,
                longitude: status.driver_longitude,
              };
              const location = isCoordinate(locationCandidate) ? locationCandidate : null;
              const offerStatus = status.driver_offer_status === 'pending'
                || status.driver_offer_status === 'rejected'
                || status.driver_offer_status === 'accepted'
                ? status.driver_offer_status
                : null;
              statusResults[ride.id] = {
                status: status.status,
                rider_report_status: status.rider_report_status === 'open'
                  || status.rider_report_status === 'reviewing'
                  || status.rider_report_status === 'resolved'
                  || status.rider_report_status === 'dismissed'
                  ? status.rider_report_status
                  : null,
                agreed_fare: typeof status.agreed_fare === 'number' && Number.isFinite(status.agreed_fare)
                  ? status.agreed_fare
                  : null,
                driver_name: status.driver_name,
                driver_vehicle: status.driver_vehicle,
                driver_vehicle_make: typeof status.driver_vehicle_make === 'string'
                  ? status.driver_vehicle_make
                  : '',
                driver_vehicle_model: typeof status.driver_vehicle_model === 'string'
                  ? status.driver_vehicle_model
                  : '',
                driver_vehicle_year: typeof status.driver_vehicle_year === 'number'
                  ? status.driver_vehicle_year
                  : null,
                driver_vehicle_color: typeof status.driver_vehicle_color === 'string'
                  ? status.driver_vehicle_color
                  : '',
                driver_vehicle_registration_number:
                  typeof status.driver_vehicle_registration_number === 'string'
                    ? status.driver_vehicle_registration_number
                    : '',
                driver_photo_url: typeof status.driver_photo_url === 'string'
                  ? status.driver_photo_url
                  : null,
                driver_rating: typeof status.driver_rating === 'number'
                  ? status.driver_rating
                  : null,
                driver_rating_count: typeof status.driver_rating_count === 'number'
                  ? status.driver_rating_count
                  : 0,
                driver_completed_rides: typeof status.driver_completed_rides === 'number'
                  ? status.driver_completed_rides
                  : 0,
                rider_rating: typeof status.rider_rating === 'number'
                  ? status.rider_rating
                  : null,
                driver_location_updated_at: typeof status.driver_location_updated_at === 'string'
                  ? status.driver_location_updated_at
                  : null,
                driver_location: location,
                driver_offer_status: offerStatus,
                offer_driver_name: status.offer_driver_name,
                offer_driver_vehicle: status.offer_driver_vehicle,
                driver_offer_fare: typeof status.driver_offer_fare === 'number'
                  && Number.isFinite(status.driver_offer_fare)
                  ? status.driver_offer_fare
                  : null,
              };
            }
          }
        } catch (error: unknown) {
          errors.push(error instanceof Error ? error.message : 'Could not refresh ride status.');
        }
      }));

      if (!active) return;
      setNearbyDrivers(driverResults);
      setRideStatuses(statusResults);
      setMatchingError(errors[0] ?? '');
      if (screen === 'Ride' && activeRideId === null) {
        const resumableRide = rides.find((ride) => ride.cloud
          && ['searching', 'accepted'].includes(statusResults[ride.id]?.status ?? ''));
        if (resumableRide) {
          setActiveRideId(resumableRide.id);
          setOffer(String(resumableRide.offer));
          setRegion({
            latitude: (resumableRide.pickup.latitude + resumableRide.destination.latitude) / 2,
            longitude: (resumableRide.pickup.longitude + resumableRide.destination.longitude) / 2,
            latitudeDelta: Math.max(
              0.02,
              Math.abs(resumableRide.pickup.latitude - resumableRide.destination.latitude) * 1.8,
            ),
            longitudeDelta: Math.max(
              0.02,
              Math.abs(resumableRide.pickup.longitude - resumableRide.destination.longitude) * 1.8,
            ),
          });
        }
      }
    };

    void refreshMatches();
    const timer = setInterval(() => void refreshMatches(), 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [activeRideId, configured, rides, screen, session]);

  useEffect(() => {
    const query = searchQuery.trim();
    if (!searchField || query.length < 3) return undefined;

    const controller = new AbortController();
    let searchRequestTimeout: ReturnType<typeof setTimeout> | null = null;
    let searchTimedOut = false;
    const timeout = setTimeout(() => {
      setSearchingPlaces(true);
      setSearchError('');
      searchRequestTimeout = setTimeout(() => {
        searchTimedOut = true;
        controller.abort();
      }, 15000);
      const searchCenter = searchField === 'destination' ? pickup : destination;
      const proximity = searchCenter ?? { latitude: region.latitude, longitude: region.longitude };
      const searchRequest = Platform.OS === 'web'
        ? import('./google-places.web').then(({ searchGooglePlaces }) => (
          searchGooglePlaces(query, proximity, controller.signal)
        ))
        : import('./google-places.mobile').then(({ searchGooglePlaces }) => (
          searchGooglePlaces(query, SEARCH_SCOPE, proximity, controller.signal)
        ));
      void searchRequest
        .then((suggestions) => {
          if (!controller.signal.aborted) setSearchResults(suggestions);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted && !searchTimedOut) return;
          const errorMessage = error instanceof Error
            ? error.message
            : 'Could not search locations. Check your connection and try again.';
          const googlePlacesDenied = Platform.OS === 'web'
            && /403|permission denied|not authorized|ApiNotActivatedMapError|ApiTargetBlockedMapError/i
              .test(errorMessage);
          setSearchError(searchTimedOut
            ? 'Location search timed out. Try again.'
            : googlePlacesDenied
              ? 'Google Places denied this request. Enable Places API and allow it for this browser key in Google Cloud.'
              : errorMessage);
          setSearchResults([]);
        })
        .finally(() => {
          if (searchRequestTimeout !== null) clearTimeout(searchRequestTimeout);
          if (!controller.signal.aborted || searchTimedOut) setSearchingPlaces(false);
        });
    }, 450);

    return () => {
      clearTimeout(timeout);
      if (searchRequestTimeout !== null) clearTimeout(searchRequestTimeout);
      controller.abort();
    };
  }, [destination, pickup, region.latitude, region.longitude, searchField, searchQuery]);

  const updateSuggestedFare = useCallback((
    nextPickup: Coordinate | null,
    nextDestination: Coordinate | null,
    nextVehicle: Vehicle,
  ) => {
    if (customOffer) return;
    if (!nextPickup || !nextDestination) {
      setOffer('');
      return;
    }
    if (Platform.OS === 'web') {
      setOffer('');
      return;
    }
    const distance = estimateStraightLineDistance(nextPickup, nextDestination);
    setOffer(String(estimateFare(distance, nextVehicle)));
  }, [customOffer]);

  const focusMap = useCallback((point: Coordinate) => {
    const nextRegion = { ...point, latitudeDelta: 0.025, longitudeDelta: 0.025 };
    setRegion(nextRegion);
  }, []);

  const lookupAddress = useCallback(async (field: RouteField, point: Coordinate) => {
    let label = '';
    let lookupError = '';
    try {
      label = await reverseGeocode(point);
    } catch (error: unknown) {
      lookupError = error instanceof Error ? error.message : 'Reverse geocoding failed.';
    }
    if (field === 'pickup') setPickupAddress(label || `Address unavailable · ${coordinatesLabel(point)}`);
    else setDestinationAddress(label || `Address unavailable · ${coordinatesLabel(point)}`);
    setAddressError(label ? '' : lookupError || 'Could not find a street address; the map coordinates are saved.');
  }, []);

  const locateCurrentPosition = useCallback(async (
    requestPermission = true,
    setPickupAsLocation = true,
  ) => {
    setLoadingLocation(true);
    try {
      const permission = requestPermission
        ? await Location.requestForegroundPermissionsAsync()
        : await Location.getForegroundPermissionsAsync();
      setLocationCanAskAgain(permission.canAskAgain);
      if (!permission.granted) {
        setLocationGranted(false);
        setLocationPromptVisible(true);
        if (requestPermission) {
          showMessage(
            'Location permission needed',
            'Allow location access in your browser or device settings to use your current position as pickup, or search for a pickup address.',
          );
        }
        return;
      }

      setLocationGranted(true);
      setLocationPromptVisible(false);
      const result = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const point = {
        latitude: result.coords.latitude,
        longitude: result.coords.longitude,
      };
      if (setPickupAsLocation) {
        setPickup(point);
        setRouteOptions([]);
        setRouteDistanceKm(null);
        setRouteError('');
        updateSuggestedFare(point, destination, vehicle);
        setPickupAddress('Finding address...');
        void lookupAddress('pickup', point);
      } else if (mapPickField) {
        setMapPickPoint(point);
        setMapPickAddress('');
      }
      setSearchField(null);
      focusMap(point);
    } catch (error: unknown) {
      showMessage(
        'Could not get your location',
        error instanceof Error
          ? `${error.message} Check that location services are enabled, or search for a pickup address.`
          : 'Check that location services are enabled, or search for a pickup address.',
      );
    } finally {
      setLoadingLocation(false);
    }
  }, [
    destination,
    focusMap,
    lookupAddress,
    mapPickField,
    showMessage,
    updateSuggestedFare,
    vehicle,
  ]);

  useEffect(() => {
    if (screen !== 'Ride') return undefined;
    let active = true;
    void Location.getForegroundPermissionsAsync()
      .then(async (permission) => {
        if (!active) return;
        setLocationCanAskAgain(permission.canAskAgain);
        if (permission.granted) {
          await locateCurrentPosition(false);
        } else {
          setLocationPromptVisible(true);
        }
      })
      .catch(() => {
        if (active) setLocationPromptVisible(true);
      });
    return () => {
      active = false;
    };
  }, [screen, locateCurrentPosition]);

  const beginPlaceSearch = async (field: RouteField) => {
    if (Platform.OS === 'web') {
      try {
        const { resetGooglePlacesSession } = await import('./google-places.web');
        resetGooglePlacesSession();
      } catch (error: unknown) {
        setSearchError(error instanceof Error
          ? error.message
          : 'Google Places could not start a search session.');
        return;
      }
    } else {
      const { resetGooglePlacesSession } = await import('./google-places.mobile');
      resetGooglePlacesSession();
    }
    Keyboard.dismiss();
    setMapPickField(null);
    setSearchField(field);
    setSearchQuery(field === 'pickup' ? pickupAddress : destinationAddress);
    setSearchResults([]);
    setSearchingPlaces(false);
    setSearchError('');
  };

  const beginMapPick = (field: RouteField | null = searchField, initialAddress?: string) => {
    if (!field) return;
    Keyboard.dismiss();
    setMapPickField(field);
    setMapPickPoint(null);
    setMapPickAddress(initialAddress ?? (field === searchField
      ? searchQuery.trim()
      : field === 'pickup' ? pickupAddress : destinationAddress));
    setSearchField(null);
    setSearchQuery('');
    setSearchResults([]);
    setSearchingPlaces(false);
    setSearchError('');
  };

  const setRouteLocation = (field: RouteField, point: Coordinate, address = '') => {
    const nextPickup = field === 'pickup' ? point : pickup;
    const nextDestination = field === 'destination' ? point : destination;
    if (field === 'pickup') {
      setPickup(point);
      setPickupAddress(address || 'Finding address...');
    } else {
      setDestination(point);
      setDestinationAddress(address || 'Finding address...');
    }
    setRouteOptions([]);
    setRouteDistanceKm(null);
    setRouteError('');
    setSelectedRouteIndex(0);
    updateSuggestedFare(nextPickup, nextDestination, vehicle);
    if (!address) void lookupAddress(field, point);
  };

  const confirmMapPick = () => {
    if (!mapPickField) return;
    const field = mapPickField;
    const point = mapPickPoint ?? { latitude: region.latitude, longitude: region.longitude };
    const address = mapPickAddress.trim();
    setRouteLocation(field, point, address);
    setAddressError('');
    setMapPickField(null);
    setMapPickPoint(null);
    setMapPickAddress('');
  };

  const selectPlace = async (place: PlaceSuggestion) => {
    if (!searchField) return;
    const field = searchField;
    let selectedPlace = place;
    if (!selectedPlace.point) {
      setSearchingPlaces(true);
      setSearchError('');
      try {
        const { resolveGooglePlace } = Platform.OS === 'web'
          ? await import('./google-places.web')
          : await import('./google-places.mobile');
        selectedPlace = await resolveGooglePlace(place, new AbortController().signal);
      } catch (error: unknown) {
        setSearchError(error instanceof Error
          ? error.message
          : 'Could not load Google Places details. Please try another result.');
        return;
      } finally {
        setSearchingPlaces(false);
      }
    }
    const selectedPoint = selectedPlace.point;
    let selectedLabel = selectedPlace.formattedAddress || selectedPlace.label;
    if (!selectedPoint) {
      setSearchError('This search result did not include a usable location. Search again and choose another result.');
      return;
    }
    if (selectedPlace.precisionNote?.startsWith('Approximate')) {
      selectedLabel = `${selectedLabel} (approximate)`;
    }
    const nextPickup = field === 'pickup' ? selectedPoint : pickup;
    const nextDestination = field === 'destination' ? selectedPoint : destination;
    setRouteLocation(field, selectedPoint, selectedLabel);
    if (nextPickup && nextDestination) {
      setRegion({
        latitude: (nextPickup.latitude + nextDestination.latitude) / 2,
        longitude: (nextPickup.longitude + nextDestination.longitude) / 2,
        latitudeDelta: Math.max(0.01, Math.abs(nextPickup.latitude - nextDestination.latitude) * 1.8),
        longitudeDelta: Math.max(0.01, Math.abs(nextPickup.longitude - nextDestination.longitude) * 1.8),
      });
    } else {
      focusMap(selectedPoint);
    }
    Keyboard.dismiss();
    setSearchField(null);
    setSearchQuery('');
    setSearchResults([]);
    setSearchingPlaces(false);
    setSearchError('');
  };

  const createRide = async () => {
    Keyboard.dismiss();
    const parsedOffer = Number(offer.replace(/,/g, ''));
    if (!pickup || !destination) {
      showMessage(
        'Choose both locations',
        'Select pickup and destination, then tap each point on the map.',
      );
      return;
    }
    if (Math.abs(pickup.latitude - destination.latitude) < 0.0001 &&
      Math.abs(pickup.longitude - destination.longitude) < 0.0001) {
      showMessage('Choose a different destination', 'Pickup and destination cannot be the same.');
      return;
    }
    if (!Number.isFinite(parsedOffer) || parsedOffer < 1 || parsedOffer > 1000000) {
      showMessage('Enter a valid fare', 'Offer an amount between PKR 1 and PKR 1,000,000.');
      return;
    }
    if (configured && !session) {
      showMessage(
        'Sign in to find drivers',
        'Open Profile and create or sign in to your account before sending this request to nearby drivers.',
      );
      router.navigate('/profile');
      return;
    }

    const ride: Ride = {
      id: `${Date.now()}`,
      createdAt: new Date().toISOString(),
      pickup,
      pickupAddress: addressOrCoordinates(pickupAddress, pickup),
      destination,
      destinationAddress: addressOrCoordinates(destinationAddress, destination),
      vehicle,
      offer: parsedOffer,
      cloud: false,
    };

    const saveRequest = async () => {
      try {
        let savedRide = ride;
        if (configured) {
          if (!session) {
            showMessage(
              'Sign in to find drivers',
              'Open Profile and create or sign in to your account before sending this request to nearby drivers.',
            );
            router.navigate('/profile');
            return;
          }
          const result = await apiRequest<{ request_id: string }>('/rides', {
            method: 'POST',
            body: JSON.stringify({
              pickup_address: ride.pickupAddress,
              destination_address: ride.destinationAddress,
              pickup_latitude: ride.pickup.latitude,
              pickup_longitude: ride.pickup.longitude,
              destination_latitude: ride.destination.latitude,
              destination_longitude: ride.destination.longitude,
              vehicle: ride.vehicle,
              offered_fare: ride.offer,
            }),
          });
          if (typeof result.request_id !== 'string') {
            throw new Error('The server did not confirm the ride request.');
          }
          savedRide = { ...ride, id: result.request_id, cloud: true };
        }
        const nextRides = [savedRide, ...rides];
        setRides(nextRides);
        setActiveRideId(savedRide.id);
        try {
          await AsyncStorage.setItem(RIDES_STORAGE_KEY, JSON.stringify(nextRides));
          setStorageError('');
        } catch (error: unknown) {
          const detail = error instanceof Error ? error.message : 'Device storage is unavailable.';
          setStorageError(
            savedRide.cloud
              ? `Ride request was sent, but trip history could not be saved on this device: ${detail}`
              : `Draft is available until the app closes, but could not be saved on this device: ${detail}`,
          );
          if (!savedRide.cloud) {
            showMessage(
              'Draft not saved permanently',
              'Your draft is visible on this device for this session, but local storage could not save it.',
            );
          }
          return;
        }
        if (!savedRide.cloud) {
          showMessage(
            'Local draft saved',
            'This request is saved on this device only. Sign in to send a request to nearby drivers.',
          );
        }
      } catch (error: unknown) {
        const detail = error instanceof Error ? error.message : 'Please try again.';
        setStorageError(detail);
        showMessage('Could not send your request', detail);
      }
    };
    const confirmed = await confirm({
      title: 'Review your ride request',
      message: `${vehicle} · PKR ${parsedOffer}\n\nPickup: ${ride.pickupAddress}\n\nDestination: ${ride.destinationAddress}`,
      cancelLabel: 'Change details',
      confirmLabel: configured ? 'Send ride request' : 'Save local draft',
    });
    if (confirmed) await saveRequest();
  };

  const updateRideOffer = async (ride: Ride) => {
    const updatedOffer = Number(offer.replace(/,/g, ''));
    if (!Number.isInteger(updatedOffer) || updatedOffer < 1 || updatedOffer > 1000000) {
      showMessage('Enter a valid fare', 'Offer an amount between PKR 1 and PKR 1,000,000.');
      return;
    }
    if (!ride.cloud) {
      setRides((current) => current.map((item) => item.id === ride.id
        ? { ...item, offer: updatedOffer }
        : item));
      const nextRides = rides.map((item) => item.id === ride.id
        ? { ...item, offer: updatedOffer }
        : item);
      try {
        await AsyncStorage.setItem(RIDES_STORAGE_KEY, JSON.stringify(nextRides));
        setStorageError('');
      } catch (error: unknown) {
        const detail = error instanceof Error ? error.message : 'Device storage is unavailable.';
        setStorageError(`Your fare was updated for this session, but could not be saved on this device: ${detail}`);
      }
      return;
    }

    setUpdatingRideOffer(true);
    setMatchingError('');
    try {
      await apiRequest(`/rides/${encodeURIComponent(ride.id)}/offer`, {
        method: 'POST',
        body: JSON.stringify({ offered_fare: updatedOffer }),
      });
      setRides((current) => current.map((item) => item.id === ride.id
        ? { ...item, offer: updatedOffer }
        : item));
      try {
        await AsyncStorage.setItem(
          RIDES_STORAGE_KEY,
          JSON.stringify(rides.map((item) => item.id === ride.id
            ? { ...item, offer: updatedOffer }
            : item)),
        );
        setStorageError('');
      } catch (error: unknown) {
        const detail = error instanceof Error ? error.message : 'Device storage is unavailable.';
        setStorageError(`Your fare was updated with nearby drivers, but could not be saved on this device: ${detail}`);
      }
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : 'Please try again.';
      setMatchingError(detail);
      showMessage('Could not update fare', detail);
    } finally {
      setUpdatingRideOffer(false);
    }
  };

  const respondToDriverOffer = async (ride: Ride, action: 'accept' | 'reject') => {
    const offeredFare = rideStatuses[ride.id]?.driver_offer_fare;
    if (typeof offeredFare !== 'number' || !Number.isFinite(offeredFare)) {
      showMessage('Offer is unavailable', 'Wait for the latest driver fare to load, then try again.');
      return;
    }
    setRespondingToOffer(true);
    setMatchingError('');
    try {
      const result = await apiRequest<{ offered_fare: number }>(
        `/rides/${encodeURIComponent(ride.id)}/driver-offer/respond`,
        {
          method: 'POST',
          body: JSON.stringify({ action, offered_fare: offeredFare }),
        },
      );
      setRideStatuses((current) => {
        const status = current[ride.id];
        if (!status) return current;
        if (action === 'accept') {
          return {
            ...current,
            [ride.id]: {
              ...status,
              status: 'accepted',
              agreed_fare: result.offered_fare,
              driver_name: status.offer_driver_name,
              driver_vehicle: status.offer_driver_vehicle,
              driver_offer_status: 'accepted',
            },
          };
        }
        return {
          ...current,
          [ride.id]: { ...status, driver_offer_status: 'rejected' },
        };
      });
      if (action === 'accept') {
        showMessage('Fare accepted', 'Your driver is confirmed. Their live location will appear on the map.');
      } else {
        showMessage('Offer declined', 'Your ride is still searching. A driver can send another fare offer.');
      }
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : 'Please try again.';
      setMatchingError(detail);
      showMessage('Could not respond to fare offer', detail);
    } finally {
      setRespondingToOffer(false);
    }
  };

  const rateDriver = async (rideId: string, rating: number) => {
    setSubmittingRating(rideId);
    setMatchingError('');
    try {
      const result = await apiRequest<{ rating: number; rating_count: number }>(
        `/rides/${encodeURIComponent(rideId)}/rating`,
        { method: 'POST', body: JSON.stringify({ rating }) },
      );
      setRideStatuses((current) => {
        const status = current[rideId];
        if (!status) return current;
        return {
          ...current,
          [rideId]: {
            ...status,
            rider_rating: rating,
            driver_rating: result.rating,
            driver_rating_count: result.rating_count,
          },
        };
      });
      showMessage('Rating submitted', 'Thank you for rating your driver.');
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : 'Please try again.';
      setMatchingError(detail);
      showMessage('Could not submit rating', detail);
    } finally {
      setSubmittingRating(null);
    }
  };

  const submitRideReport = async (rideId: string) => {
    if (reportDetails.trim().length < 10) {
      setReportError('Please describe what happened in at least 10 characters.');
      return;
    }
    setSubmittingReport(rideId);
    setReportError('');
    try {
      await apiRequest<{ success: boolean; status: 'open' }>(
        `/rides/${encodeURIComponent(rideId)}/report`,
        {
          method: 'POST',
          body: JSON.stringify({ category: reportCategory, details: reportDetails.trim() }),
        },
      );
      setRideStatuses((current) => ({
        ...current,
        [rideId]: { ...current[rideId], rider_report_status: 'open' },
      }));
      setReportingRideId(null);
      setReportDetails('');
      showMessage('Report sent for review', 'Our support team will review your report.');
    } catch (error: unknown) {
      setReportError(error instanceof Error ? error.message : 'Could not submit your report. Please try again.');
    } finally {
      setSubmittingReport(null);
    }
  };

  const renderRideReport = (rideId: string) => {
    const reportStatus = rideStatuses[rideId]?.rider_report_status;
    if (reportStatus) {
      return (
        <View style={styles.reportSubmitted}>
          <Ionicons name="shield-checkmark-outline" size={16} color={COLORS.green} />
          <Text style={styles.reportSubmittedText}>
            Report submitted · {reportStatus === 'open' || reportStatus === 'reviewing'
              ? 'Under review'
              : reportStatus === 'resolved' ? 'Reviewed' : 'Closed'}
          </Text>
        </View>
      );
    }
    return (
      <View style={styles.rideReport}>
        {reportingRideId !== rideId ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setReportingRideId(rideId);
              setReportError('');
            }}
            style={styles.reportOpenButton}
          >
            <Ionicons name="flag-outline" size={15} color={COLORS.red} />
            <Text style={styles.reportOpenText}>Report a problem with this ride</Text>
          </Pressable>
        ) : (
          <View style={styles.reportForm}>
            <View style={styles.reportFormTitleRow}>
              <Text style={styles.rateDriverPrompt}>Report this driver or ride</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close report form"
                disabled={submittingReport === rideId}
                onPress={() => {
                  setReportingRideId(null);
                  setReportError('');
                }}
              >
                <Ionicons name="close-circle-outline" size={20} color={COLORS.muted} />
              </Pressable>
            </View>
            <View style={styles.reportCategoryList}>
              {([
                ['safety', 'Safety'],
                ['behavior', 'Behavior'],
                ['vehicle', 'Vehicle'],
                ['fare', 'Fare'],
                ['other', 'Other'],
              ] as const).map(([category, label]) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: reportCategory === category }}
                  key={category}
                  onPress={() => setReportCategory(category)}
                  style={[styles.reportCategory, reportCategory === category && styles.reportCategorySelected]}
                >
                  <Text style={[
                    styles.reportCategoryText,
                    reportCategory === category && styles.reportCategoryTextSelected,
                  ]}>{label}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              accessibilityLabel="Describe the ride problem"
              editable={submittingReport !== rideId}
              multiline
              onChangeText={setReportDetails}
              placeholder="Tell us what happened. Reports are reviewed by Sawaari operations."
              style={styles.reportDetailsInput}
              textAlignVertical="top"
              value={reportDetails}
              maxLength={1500}
            />
            {reportError ? <Text style={styles.reportError}>{reportError}</Text> : null}
            <Pressable
              accessibilityRole="button"
              disabled={submittingReport === rideId}
              onPress={() => void submitRideReport(rideId)}
              style={[styles.reportSubmitButton, submittingReport === rideId && styles.reportButtonDisabled]}
            >
              {submittingReport === rideId
                ? <ActivityIndicator size="small" color={COLORS.white} />
                : <Ionicons name="send-outline" size={15} color={COLORS.white} />}
              <Text style={styles.reportSubmitText}>
                {submittingReport === rideId ? 'Sending report…' : 'Submit report'}
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    );
  };

  const cancelRide = (ride: Ride) => {
    const cancel = async () => {
      if (!ride.cloud) {
        setActiveRideId(null);
        showMessage('Local draft closed', 'You can edit your locations and fare to plan another ride.');
        return;
      }
      try {
        await apiRequest(`/rides/${encodeURIComponent(ride.id)}/cancel`, { method: 'POST' });
      } catch (error: unknown) {
        const detail = error instanceof Error ? error.message : 'Please try again.';
        setMatchingError(detail);
        showMessage('Could not cancel request', detail);
        return;
      }
      setRideStatuses((current) => ({
        ...current,
        [ride.id]: {
          status: 'cancelled',
          driver_name: '',
          driver_vehicle: '',
          agreed_fare: null,
          driver_location_updated_at: null,
          driver_location: null,
          driver_offer_status: null,
          offer_driver_name: '',
          offer_driver_vehicle: '',
          driver_offer_fare: null,
        },
      }));
      setNearbyDrivers((current) => ({ ...current, [ride.id]: [] }));
      if (activeRideId === ride.id) setActiveRideId(null);
    };

    void confirm({
      title: 'Cancel ride request?',
      message: 'Nearby drivers will no longer see this request.',
      cancelLabel: 'Keep request',
      confirmLabel: 'Cancel request',
      destructive: true,
    }).then((confirmed) => {
      if (confirmed) void cancel();
    });
  };

  const activeRide = rides.find((ride) => ride.id === activeRideId) ?? null;
  const activeRideStatus = activeRide ? rideStatuses[activeRide.id]?.status ?? 'searching' : '';
  const showActiveRide = Boolean(activeRide
    && !['completed', 'cancelled'].includes(activeRideStatus));
  const activeRideServerStatus = activeRide ? rideStatuses[activeRide.id] : undefined;

  useEffect(() => {
    const status = activeRideServerStatus;
    if (screen !== 'Ride' || !showActiveRide || !activeRide || status?.status !== 'accepted') {
      arrivalEstimateControllerRef.current?.abort();
      arrivalEstimateControllerRef.current = null;
      arrivalEstimateRequestAtRef.current = { rideId: '', at: 0 };
      return;
    }

    const driverLocation = status.driver_location;
    if (!driverLocation) {
      arrivalEstimateControllerRef.current?.abort();
      arrivalEstimateControllerRef.current = null;
      arrivalEstimateRequestAtRef.current = { rideId: '', at: 0 };
      return;
    }

    const now = Date.now();
    const previousRequest = arrivalEstimateRequestAtRef.current;
    if (previousRequest.rideId === activeRide.id && now - previousRequest.at < 30_000) return;

    arrivalEstimateControllerRef.current?.abort();
    const controller = new AbortController();
    arrivalEstimateControllerRef.current = controller;
    arrivalEstimateRequestAtRef.current = { rideId: activeRide.id, at: now };

    void getDrivingDuration(driverLocation, activeRide.pickup, controller.signal)
      .then((durationSeconds) => {
        if (controller.signal.aborted) return;
        setDriverArrivalEstimate({
          rideId: activeRide.id,
          state: 'ready',
          durationSeconds,
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.warn('Could not calculate the driver pickup ETA:', error);
        setDriverArrivalEstimate({
          rideId: activeRide.id,
          state: 'unavailable',
          durationSeconds: null,
        });
      })
      .finally(() => {
        if (arrivalEstimateControllerRef.current === controller) {
          arrivalEstimateControllerRef.current = null;
        }
      });
  }, [
    activeRide,
    activeRideServerStatus,
    screen,
    showActiveRide,
  ]);

  useEffect(() => () => {
    arrivalEstimateControllerRef.current?.abort();
  }, []);

  const renderMap = () => (
    <View style={[
      styles.mapFrame,
      wideLayout && styles.mapFrameWide,
      mapFullscreen && styles.mapFrameFullscreen,
    ]}>
      <RideMap
        region={region}
        pickup={activeRide && showActiveRide ? activeRide.pickup : pickup}
        destination={activeRide && showActiveRide ? activeRide.destination : destination}
        nearbyDrivers={activeRide && showActiveRide && activeRideStatus !== 'accepted'
          ? nearbyDrivers[activeRide.id] ?? []
          : []}
        acceptedDriverLocation={activeRide && showActiveRide && activeRideStatus === 'accepted'
          ? rideStatuses[activeRide.id]?.driver_location
          : null}
        acceptedDriverVehicle={activeRide && showActiveRide
          ? rideStatuses[activeRide.id]?.driver_vehicle
          : null}
        locationGranted={locationGranted}
        mapType={mapType}
        previewPoint={mapPickPoint}
        previewPointKind={mapPickField ?? 'pickup'}
        routeOptions={activeRide && showActiveRide ? [] : routeOptions}
        selectedRouteIndex={selectedRouteIndex}
        travelMode={routeTravelMode}
        onSelectRoute={(index) => {
          setSelectedRouteIndex(index);
          const route = routeOptions[index];
          if (!route) return;
          const distanceKm = route.distanceMeters / 1000;
          setRouteDistanceKm(distanceKm);
          if (!customOffer) setOffer(String(estimateFare(distanceKm, vehicle)));
        }}
        onRegionChange={setRegion}
        onMapPress={(point) => {
          if (!mapPickField) return;
          setMapPickPoint(point);
          setMapPickAddress('');
        }}
        onMarkerDragEnd={showActiveRide ? undefined : (field, point) => {
          if (mapPickField) {
            if (field === mapPickField) setMapPickPoint(point);
          } else {
            setRouteLocation(field, point);
          }
        }}
        onRouteOptionsChange={(options, error) => {
          setRouteOptions(options);
          setRouteError(error ?? '');
          setRouteLoading(Boolean(pickup && destination && options.length === 0 && !error));
          if (options.length === 0) setSelectedRouteIndex(0);
          const route = options[selectedRouteIndex] ?? options[0];
          if (!route) return;
          const distanceKm = route.distanceMeters / 1000;
          setRouteDistanceKm(distanceKm);
          if (!customOffer) setOffer(String(estimateFare(distanceKm, vehicle)));
        }}
        onRouteDistanceChange={(distanceKm, error) => {
          if (Platform.OS === 'web') {
            setRouteDistanceKm(distanceKm);
            setRouteError(error ?? '');
            setRouteLoading(Boolean(pickup && destination && distanceKm === null && !error));
            if (!customOffer) {
              setOffer(distanceKm === null ? '' : String(estimateFare(distanceKm, vehicle)));
            }
          }
        }}
      />
      <View style={styles.mapControls}>
        {!showActiveRide ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go to my current location"
            disabled={loadingLocation}
            onPress={() => void locateCurrentPosition(true, !mapPickField)}
            style={styles.mapControlButton}
          >
            {loadingLocation
              ? <ActivityIndicator size="small" color={COLORS.green} />
              : <Ionicons name="locate-outline" size={19} color={COLORS.ink} />}
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={mapFullscreen ? 'Exit full-screen map' : 'Open full-screen map'}
          onPress={() => setMapFullscreen((current) => !current)}
          style={styles.mapControlButton}
        >
          <Ionicons
            name={mapFullscreen ? 'contract-outline' : 'expand-outline'}
            size={18}
            color={COLORS.ink}
          />
        </Pressable>
        {Platform.OS === 'web' && ROUTING_CONFIGURED ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Change map type from ${mapType}`}
            onPress={() => {
              const types: MapType[] = ['standard', 'satellite', 'hybrid', 'terrain'];
              setMapType(types[(types.indexOf(mapType) + 1) % types.length]);
            }}
            style={styles.mapControlButton}
          >
            <Ionicons name="layers-outline" size={17} color={COLORS.ink} />
            <Text style={styles.mapTypeLabel}>{mapType === 'standard' ? 'ROAD' : mapType.toUpperCase()}</Text>
          </Pressable>
        ) : null}
      </View>
      {mapPickField ? (
        <>
          {!mapPickPoint ? (
            <View pointerEvents="none" style={styles.mapPinMarker}>
              <Ionicons name="location" size={38} color={COLORS.green} />
              <View style={styles.mapPinDot} />
            </View>
          ) : null}
          <View style={styles.mapPickCard}>
            <Text style={styles.mapPickTitle}>
              Pin exact {mapPickField === 'pickup' ? 'pickup' : 'destination'}
            </Text>
            <Text style={styles.mapPickHint}>Tap the map, drag the pin, or move the map.</Text>
            <Text style={styles.mapCoordinateText}>
              {coordinatesLabel(mapPickPoint ?? { latitude: region.latitude, longitude: region.longitude })}
            </Text>
            <TextInput
              accessibilityLabel="Optional street address or house number"
              autoCapitalize="words"
              autoCorrect={false}
              value={mapPickAddress}
              onChangeText={setMapPickAddress}
              placeholder="House number, street, or landmark (optional)"
              placeholderTextColor="#8996A1"
              returnKeyType="done"
              style={styles.mapPickInput}
            />
            <View style={styles.mapPickActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  Keyboard.dismiss();
                  setMapPickField(null);
                  setMapPickPoint(null);
                  setMapPickAddress('');
                }}
                style={styles.mapPickCancel}
              >
                <Text style={styles.mapPickCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Set ${mapPickField} at map pin`}
                onPress={confirmMapPick}
                style={styles.mapPickConfirm}
              >
                <Ionicons name="checkmark" size={17} color={COLORS.white} />
                <Text style={styles.mapPickConfirmText}>Use this pin</Text>
              </Pressable>
            </View>
          </View>
        </>
      ) : null}
      {locationPromptVisible && !mapPickField ? (
        <View style={styles.locationPrompt}>
          <View style={styles.locationPromptCopy}>
            <Text style={styles.locationPromptTitle}>Use your current location?</Text>
            <Text style={styles.locationPromptText}>
              {locationCanAskAgain
                ? 'Allow location to set your pickup on the map.'
                : 'Allow location for this site in your browser or device settings, then try again.'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={loadingLocation || !locationCanAskAgain}
            onPress={() => void locateCurrentPosition()}
            style={styles.locationPromptButton}
          >
            {loadingLocation ? (
              <ActivityIndicator size="small" color={COLORS.white} />
            ) : (
              <Text style={styles.locationPromptButtonText}>Enable</Text>
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss location prompt"
            onPress={() => setLocationPromptVisible(false)}
            style={styles.locationPromptClose}
          >
            <Ionicons name="close" size={17} color={COLORS.muted} />
          </Pressable>
        </View>
      ) : null}
      <View style={styles.mapLabel}>
        <Ionicons name="map" size={14} color={COLORS.green} />
        <Text style={styles.mapLabelText}>SAWAARI · LIVE MAP</Text>
      </View>
      {!mapPickField ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Use my current location"
          style={styles.myLocationButton}
          onPress={() => void locateCurrentPosition()}
          disabled={loadingLocation}
        >
          {loadingLocation ? (
            <ActivityIndicator size="small" color={COLORS.green} />
          ) : (
            <Ionicons name="navigate" size={19} color={COLORS.green} />
          )}
        </Pressable>
      ) : null}
    </View>
  );

  const renderPlaceSearch = () => {
    if (!searchField) return null;
    const fieldTitle = searchField === 'pickup' ? 'Pickup location' : 'Destination';

    return (
      <View style={styles.searchOverlay}>
        <View style={styles.searchHeader}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close place search"
            onPress={() => {
              Keyboard.dismiss();
              setSearchField(null);
              setSearchQuery('');
              setSearchResults([]);
              setSearchingPlaces(false);
              setSearchError('');
            }}
            style={styles.searchBackButton}
          >
            <Ionicons name="arrow-back" size={21} color={COLORS.ink} />
          </Pressable>
          <View>
            <Text style={styles.searchTitle}>Search {fieldTitle.toLowerCase()}</Text>
            <Text style={styles.searchSubtitle}>
              {Platform.OS === 'web' ? 'Search places with Google Maps' : 'Search places across Pakistan'}
            </Text>
          </View>
        </View>
        <View style={styles.searchInputWrap}>
          <Ionicons name="search" size={19} color={COLORS.green} />
          <TextInput
            accessibilityLabel={`Search ${fieldTitle.toLowerCase()} address`}
            autoFocus
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="search"
            value={searchQuery}
            onChangeText={(text) => {
              setSearchQuery(text);
              setSearchResults([]);
              setSearchError('');
              setSearchingPlaces(false);
            }}
            placeholder="Search any city, address, or landmark"
            placeholderTextColor="#8996A1"
            style={styles.searchInput}
          />
          {searchQuery.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear place search"
              onPress={() => {
                setSearchQuery('');
                setSearchResults([]);
                setSearchError('');
                setSearchingPlaces(false);
              }}
            >
              <Ionicons name="close-circle" size={19} color={COLORS.muted} />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Pin ${searchField} location on map`}
            onPress={() => beginMapPick(searchField)}
            style={styles.searchMapPinButton}
          >
            <Ionicons name="map-outline" size={19} color={COLORS.green} />
          </Pressable>
        </View>
        <ScrollView
          style={styles.searchResults}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {searchingPlaces ? (
            <ActivityIndicator color={COLORS.green} style={styles.searchLoading} />
          ) : searchError ? (
            <Text style={styles.searchMessage}>{searchError}</Text>
          ) : searchQuery.trim().length < 3 ? (
            <Text style={styles.searchMessage}>
              Type at least 3 letters to search.
            </Text>
          ) : searchResults.length === 0 ? (
            <Text style={styles.searchMessage}>No places found. Try a nearby area or landmark.</Text>
          ) : (
            searchResults.map((place) => (
              <Pressable
                key={place.id}
                accessibilityRole="button"
                accessibilityLabel={`Select ${place.label}`}
                onPress={() => selectPlace(place)}
                style={styles.searchResult}
              >
                <View style={styles.searchResultIcon}>
                  <Ionicons name="location-outline" size={19} color={COLORS.green} />
                </View>
                <View style={styles.searchResultCopy}>
                  <Text numberOfLines={2} style={styles.searchResultTitle}>{place.label}</Text>
                  <Text numberOfLines={1} style={styles.searchResultDetail}>{place.detail}</Text>
                  {place.precisionNote ? (
                    <Text numberOfLines={1} style={styles.searchResultPrecision}>{place.precisionNote}</Text>
                  ) : null}
                </View>
                <Ionicons name="chevron-forward" size={17} color={COLORS.muted} />
              </Pressable>
            ))
          )}
          <Text style={styles.searchAttribution}>Place search by Google Maps</Text>
        </ScrollView>
      </View>
    );
  };

  const renderActiveRidePanel = (ride: Ride) => {
    const status = rideStatuses[ride.id]?.status ?? 'searching';
    const drivers = nearbyDrivers[ride.id] ?? [];
    const accepted = status === 'accepted';
    const cloudRide = ride.cloud === true;
    const agreedFare = rideStatuses[ride.id]?.agreed_fare ?? ride.offer;
    const arrivalEstimate = driverArrivalEstimate?.rideId === ride.id
      ? driverArrivalEstimate
      : null;
    const arrivalEstimateState = rideStatuses[ride.id]?.driver_location
      ? arrivalEstimate?.state ?? 'calculating'
      : 'waiting';

    return (
      <ScrollView
        style={[styles.bookingScroll, wideLayout && styles.bookingScrollWide]}
        contentContainerStyle={styles.trackingContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.trackingHeading}>
          <View style={styles.trackingHeadingIcon}>
            <Ionicons
              name={accepted ? 'checkmark-circle' : 'radio-outline'}
              size={22}
              color={COLORS.green}
            />
          </View>
          <View style={styles.trackingHeadingCopy}>
            <Text style={styles.sheetTitle}>
              {accepted ? 'Driver accepted' : cloudRide ? 'Finding nearby drivers' : 'Ride draft'}
            </Text>
            <Text style={styles.sheetSubtitle}>
              {!cloudRide
                ? 'This request is saved on this device only.'
                : accepted
                ? 'Your assigned driver is shown on the map.'
                : `${drivers.length} nearby ${drivers.length === 1 ? 'driver' : 'drivers'} · refreshes every 10 seconds`}
            </Text>
          </View>
        </View>

        <View style={styles.trackingRouteCard}>
          <View style={styles.trackingRoutePoint}>
            <View style={styles.routeCircleSmall} />
            <View style={styles.trackingRouteCopy}>
              <Text style={styles.trackingRouteCaption}>PICKUP</Text>
              <Text numberOfLines={2} style={styles.trackingRouteAddress}>
                {addressOrCoordinates(ride.pickupAddress, ride.pickup)}
              </Text>
            </View>
          </View>
          <View style={styles.trackingRouteDivider} />
          <View style={styles.trackingRoutePoint}>
            <View style={styles.routeSquareSmall} />
            <View style={styles.trackingRouteCopy}>
              <Text style={styles.trackingRouteCaption}>DESTINATION</Text>
              <Text numberOfLines={2} style={styles.trackingRouteAddress}>
                {addressOrCoordinates(ride.destinationAddress, ride.destination)}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.trackingFareCard}>
          <View style={styles.trackingFareHeading}>
            <View>
              <Text style={styles.trackingRouteCaption}>{accepted ? 'AGREED FARE' : 'YOUR MANUAL OFFER'}</Text>
              <Text style={styles.trackingFareAmount}>
                PKR {(accepted ? agreedFare : ride.offer).toLocaleString()}
              </Text>
            </View>
            <View style={styles.trackingVehicle}>
              <VehicleArt vehicle={ride.vehicle} size={38} />
              <Text style={styles.trackingVehicleName}>{ride.vehicle}</Text>
            </View>
          </View>
          {!accepted ? (
            <>
              <View style={styles.trackingOfferRow}>
                <Text style={styles.trackingOfferLabel}>Change your offer</Text>
                <View style={styles.trackingOfferInputWrap}>
                  <Text style={styles.currencyMark}>Rs</Text>
                  <TextInput
                    accessibilityLabel="Update your manual fare offer in Pakistani rupees"
                    style={styles.trackingOfferInput}
                    keyboardType="number-pad"
                    value={offer}
                    onChangeText={(text) => setOffer(text.replace(/[^\d]/g, ''))}
                    placeholder="Enter fare"
                    placeholderTextColor="#95A2AD"
                    maxLength={7}
                    returnKeyType="done"
                  />
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={updatingRideOffer}
                onPress={() => void updateRideOffer(ride)}
                style={({ pressed }) => [
                  styles.updateOfferButton,
                  (pressed || updatingRideOffer) && styles.requestButtonPressed,
                ]}
              >
                {updatingRideOffer ? (
                  <ActivityIndicator size="small" color={COLORS.green} />
                ) : (
                  <Text style={styles.updateOfferText}>Update manual offer</Text>
                )}
              </Pressable>
            </>
          ) : null}
        </View>

        {accepted ? (
          <View style={styles.acceptedDriverCard}>
            <View style={styles.acceptedDriverHeader}>
              {rideStatuses[ride.id]?.driver_photo_url ? (
                <Image
                  accessibilityLabel={`${rideStatuses[ride.id]?.driver_name || 'Driver'} profile photo`}
                  source={{ uri: rideStatuses[ride.id]?.driver_photo_url ?? undefined }}
                  style={styles.acceptedDriverPhoto}
                />
              ) : (
                <View style={[styles.acceptedDriverPhoto, styles.acceptedDriverPhotoFallback]}>
                  <Ionicons name="person" size={25} color={COLORS.green} />
                </View>
              )}
              <View style={styles.acceptedDriverIdentity}>
                <View style={styles.acceptedDriverNameRow}>
                  <Text numberOfLines={1} style={styles.acceptedDriverName}>
                    {rideStatuses[ride.id]?.driver_name || 'Your driver'}
                  </Text>
                  <View style={styles.driverVerifiedBadge}>
                    <Ionicons name="checkmark-circle" size={13} color={COLORS.green} />
                    <Text style={styles.driverVerifiedText}>APPROVED</Text>
                  </View>
                </View>
                <View style={styles.driverRatingRow}>
                  <Ionicons
                    name={typeof rideStatuses[ride.id]?.driver_rating === 'number'
                      ? 'star'
                      : 'sparkles'}
                    size={14}
                    color={COLORS.orange}
                  />
                  <Text style={styles.driverRatingText}>
                    {typeof rideStatuses[ride.id]?.driver_rating === 'number'
                      && (rideStatuses[ride.id]?.driver_rating_count ?? 0) > 0
                      ? `${rideStatuses[ride.id]?.driver_rating?.toFixed(1)} · ${rideStatuses[ride.id]?.driver_rating_count} rider ratings`
                      : 'New driver · no ratings yet'}
                  </Text>
                </View>
                <Text style={styles.driverRidesText}>
                  {rideStatuses[ride.id]?.driver_completed_rides ?? 0} completed Sawaari rides
                </Text>
              </View>
            </View>
            <View style={styles.driverVehicleDetails}>
              <View style={styles.driverVehicleTitleRow}>
                <Ionicons name="car-sport-outline" size={17} color={COLORS.green} />
                <Text style={styles.driverVehicleTitle}>
                  {[
                    rideStatuses[ride.id]?.driver_vehicle_year,
                    rideStatuses[ride.id]?.driver_vehicle_make,
                    rideStatuses[ride.id]?.driver_vehicle_model,
                  ].filter(Boolean).join(' ') || rideStatuses[ride.id]?.driver_vehicle || ride.vehicle}
                </Text>
              </View>
              <View style={styles.driverVehicleMeta}>
                <Text style={styles.driverVehicleColor}>
                  {rideStatuses[ride.id]?.driver_vehicle_color || 'Color not provided'}
                </Text>
                <View style={styles.driverPlate}>
                  <Text style={styles.driverPlateText}>
                    {rideStatuses[ride.id]?.driver_vehicle_registration_number || 'Plate not provided'}
                  </Text>
                </View>
              </View>
            </View>
            <View style={styles.driverMatchFooter}>
              <Ionicons name="checkmark-circle" size={16} color={COLORS.green} />
              <Text style={styles.driverMatchText}>
                {rideStatuses[ride.id]?.driver_location
                  ? 'Driver accepted · live location on map'
                  : 'Driver accepted · waiting for live location'}
              </Text>
            </View>
            <View style={styles.driverEtaCard}>
              <View style={styles.driverEtaIcon}>
                <Ionicons name="time-outline" size={20} color={COLORS.green} />
              </View>
              <View style={styles.driverEtaCopy}>
                <Text style={styles.driverEtaLabel}>ESTIMATED TIME TO PICKUP</Text>
                <Text style={styles.driverEtaValue}>
                  {arrivalEstimateState === 'ready'
                    && arrivalEstimate !== null && arrivalEstimate.durationSeconds !== null
                    ? `About ${formatRouteDuration(arrivalEstimate.durationSeconds * 1000)}`
                    : arrivalEstimateState === 'calculating'
                      ? 'Calculating arrival time...'
                      : arrivalEstimateState === 'unavailable'
                        ? 'Arrival estimate unavailable'
                        : 'Waiting for driver location'}
                </Text>
                <Text style={styles.driverEtaHint}>
                  Estimate only · actual arrival may vary.
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => openRideChat(ride.id)}
              style={styles.rideChatButton}
            >
              <Ionicons name="chatbubble-ellipses-outline" size={17} color={COLORS.white} />
              <Text style={styles.rideChatButtonText}>Chat with your driver</Text>
            </Pressable>
          </View>
        ) : !cloudRide ? (
          <Text style={styles.noDrivers}>
            Sign in to send this request to real nearby drivers.
          </Text>
        ) : drivers.length > 0 ? (
          <View style={styles.trackingDrivers}>
            <Text style={styles.trackingRouteCaption}>AVAILABLE NEARBY</Text>
            {drivers.slice(0, 4).map((driver) => (
              <View key={driver.driver_id} style={styles.nearbyDriver}>
                <View style={styles.nearbyAvatar}>
                  <Ionicons
                    name={driver.vehicle === 'Bike' ? 'bicycle' : 'car-sport'}
                    size={15}
                    color={COLORS.green}
                  />
                </View>
                <Text numberOfLines={1} style={styles.nearbyDriverName}>
                  {driver.driver_name || 'Sawaari driver'} · {driver.vehicle}
                </Text>
                <Text style={styles.nearbyDistance}>
                  {(driver.distance_m / 1000).toFixed(1)} km
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={styles.noDrivers}>
            No approved online drivers matching {ride.vehicle} were found within 10 km yet. Your request is still searching; a driver using the same account as you will not see your request.
          </Text>
        )}

        {matchingError ? <Text style={styles.errorBanner}>{matchingError}</Text> : null}
        {!accepted ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => cancelRide(ride)}
            style={styles.cancelRideButton}
          >
            <Text style={styles.cancelRideText}>Cancel ride request</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    );
  };

  const renderRideScreen = () => (
    <View style={[styles.rideScreen, wideLayout && styles.rideScreenWide]}>
      <View style={[
        styles.mapColumn,
        wideLayout && styles.mapColumnWide,
        mapFullscreen && styles.mapColumnFullscreen,
        mapFullscreen && wideLayout && styles.mapColumnFullscreenWide,
      ]}>
        {!mapFullscreen ? <View style={styles.header}>
          <View style={styles.brandLockup}>
            <View style={styles.brandMark}>
              <Ionicons name="navigate" size={19} color={COLORS.green} />
            </View>
            <View>
              <Text style={styles.brandName}>sawaari</Text>
              <Text style={styles.brandTagline}>YOUR CITY, YOUR WAY</Text>
            </View>
          </View>
          <View style={styles.headerActions}>
            <View style={styles.cityBadge}>
              <Ionicons name="location-outline" size={14} color={COLORS.green} />
              <Text style={styles.cityBadgeText}>PAKISTAN</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open profile"
              style={styles.avatarButton}
              onPress={() => router.navigate('/profile')}
            >
              <Ionicons name="person-outline" size={19} color={COLORS.green} />
            </Pressable>
          </View>
        </View> : null}
        {renderMap()}
      </View>
      {!mapFullscreen ? <View style={[styles.bookingSheet, wideLayout && styles.bookingSheetWide]}>
        {showActiveRide && activeRide ? renderActiveRidePanel(activeRide) : (
        <ScrollView
          style={[styles.bookingScroll, wideLayout && styles.bookingScrollWide]}
          contentContainerStyle={styles.bookingContent}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.sheetHeading}>
            <View>
              <Text style={styles.sheetEyebrow}>YOUR CITY, IN MOTION</Text>
              <Text style={styles.sheetTitle}>Plan your journey</Text>
              <Text style={styles.sheetSubtitle}>A better ride starts with the right route.</Text>
            </View>
            <View style={styles.cashBadge}>
              <Ionicons name="cash-outline" size={16} color={COLORS.green} />
              <Text style={styles.cashText}>PKR</Text>
            </View>
          </View>

          <View style={styles.routeCard}>
            <View style={styles.routeRail}>
              <View style={styles.routeCircle} />
              <View style={styles.routeConnector} />
              <View style={styles.routeSquare} />
            </View>
            <View style={styles.routeFields}>
              <View style={styles.routeField}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Search pickup address"
                  accessibilityHint="Opens place search for the pickup address."
                  onPress={() => beginPlaceSearch('pickup')}
                  style={styles.routeFieldMain}
                >
                  <View style={styles.routeFieldCopy}>
                    <Text style={styles.routeCaption}>PICKUP</Text>
                    <Text numberOfLines={1} style={[styles.routeValue, !pickup && styles.routePlaceholder]}>
                      {pickup ? addressOrCoordinates(pickupAddress, pickup) : 'Search for pickup address'}
                    </Text>
                    {pickup ? <Text style={styles.routeCoordinates}>{coordinatesLabel(pickup)}</Text> : null}
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={COLORS.muted} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Pin pickup on map"
                  onPress={() => beginMapPick('pickup')}
                  style={styles.routePinButton}
                >
                  <Ionicons name="map-outline" size={18} color={COLORS.green} />
                </Pressable>
              </View>
              <View style={styles.routeDivider} />
              <View style={styles.routeField}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Search destination address"
                  accessibilityHint="Opens place search for the destination address."
                  onPress={() => beginPlaceSearch('destination')}
                  style={styles.routeFieldMain}
                >
                  <View style={styles.routeFieldCopy}>
                    <Text style={styles.routeCaption}>DESTINATION</Text>
                    <Text
                      numberOfLines={1}
                      style={[styles.routeValue, !destination && styles.routePlaceholder]}
                    >
                      {destination
                        ? addressOrCoordinates(destinationAddress, destination)
                        : 'Search for destination address'}
                    </Text>
                    {destination
                      ? <Text style={styles.routeCoordinates}>{coordinatesLabel(destination)}</Text>
                      : null}
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={COLORS.muted} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Pin destination on map"
                  onPress={() => beginMapPick('destination')}
                  style={styles.routePinButton}
                >
                  <Ionicons name="map-outline" size={18} color={COLORS.green} />
                </Pressable>
              </View>
            </View>
          </View>
          {pickup && destination ? (
            <View style={styles.routeOptionsCard}>
              <View style={styles.routeModeRow}>
                {([
                  ['DRIVING', 'Drive', 'car-outline'],
                  ['WALKING', 'Walk', 'walk-outline'],
                  ['BICYCLING', 'Cycle', 'bicycle-outline'],
                ] as const).map(([mode, label, icon]) => (
                  <Pressable
                    key={mode}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: routeTravelMode === mode }}
                    onPress={() => {
                      setRouteTravelMode(mode);
                      setSelectedRouteIndex(0);
                    }}
                    style={[
                      styles.routeModeButton,
                      routeTravelMode === mode && styles.routeModeButtonSelected,
                    ]}
                  >
                    <Ionicons
                      name={icon}
                      size={15}
                      color={routeTravelMode === mode ? COLORS.white : COLORS.green}
                    />
                    <Text style={[
                      styles.routeModeText,
                      routeTravelMode === mode && styles.routeModeTextSelected,
                    ]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
              {routeTravelMode !== 'DRIVING' ? (
                <Text style={styles.routeModeWarning}>
                  Google walking and bicycling routes are in beta and may miss clear sidewalks, pedestrian paths, or bicycle paths. Check the route before travelling.
                </Text>
              ) : null}
              {routeOptions[selectedRouteIndex] ? (
                <View style={styles.routeSummary}>
                  <Text style={styles.routeSummaryLabel}>Selected route</Text>
                  <Text style={styles.routeSummaryValue}>
                    {(routeOptions[selectedRouteIndex].distanceMeters / 1000).toFixed(1)} km
                    {' · '}
                    {formatRouteDuration(routeOptions[selectedRouteIndex].durationMillis)}
                  </Text>
                </View>
              ) : null}
              {routeOptions.length > 1 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.alternativeRouteList}
                >
                  {routeOptions.map((route, index) => (
                    <Pressable
                      key={`route-option-${index}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: selectedRouteIndex === index }}
                      onPress={() => {
                        setSelectedRouteIndex(index);
                        const distanceKm = route.distanceMeters / 1000;
                        setRouteDistanceKm(distanceKm);
                        if (!customOffer) setOffer(String(estimateFare(distanceKm, vehicle)));
                      }}
                      style={[
                        styles.alternativeRouteButton,
                        selectedRouteIndex === index && styles.alternativeRouteButtonSelected,
                      ]}
                    >
                      <Text style={[
                        styles.alternativeRouteText,
                        selectedRouteIndex === index && styles.alternativeRouteTextSelected,
                      ]}>
                        Route {index + 1} · {(route.distanceMeters / 1000).toFixed(1)} km · {formatRouteDuration(route.durationMillis)}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
              {routeLoading ? (
                <View style={styles.routeLoadingRow}>
                  <ActivityIndicator size="small" color={COLORS.green} />
                  <Text style={styles.routeStatusText}>Calculating route…</Text>
                </View>
              ) : routeStatusError ? (
                <Text accessibilityRole="alert" style={styles.routeStatusError}>{routeStatusError}</Text>
              ) : null}
            </View>
          ) : null}
          {storageError ? <Text style={styles.errorBanner}>{storageError}</Text> : null}
          {addressError ? <Text style={styles.addressNotice}>{addressError}</Text> : null}

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Choose your vehicle</Text>
            <Text style={styles.sectionHint}>4 ride styles</Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.vehicleList}
          >
            {VEHICLES.map((item) => {
              const selected = vehicle === item.name;
              return (
                <Pressable
                  key={item.name}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setVehicle(item.name);
                    if (Platform.OS === 'web' && routeDistanceKm !== null && !customOffer) {
                      setOffer(String(estimateFare(routeDistanceKm, item.name)));
                    } else {
                      updateSuggestedFare(pickup, destination, item.name);
                    }
                  }}
                  style={[styles.vehicleCard, selected && styles.vehicleCardSelected]}
                >
                  <VehicleArt vehicle={item.name} selected={selected} size={42} />
                  <Text style={[styles.vehicleName, selected && styles.vehicleNameSelected]}>
                    {item.name}
                  </Text>
                  <Text style={styles.vehicleDetail}>{item.detail}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.offerRow}>
            <View style={styles.offerLabelWrap}>
              <Text style={styles.sectionTitle}>Set your fare</Text>
              <Text style={styles.offerHint}>You decide what feels fair</Text>
            </View>
            <View style={styles.offerInputWrap}>
              <Text style={styles.currencyMark}>Rs</Text>
              <TextInput
                accessibilityLabel="Your fare offer in Pakistani rupees"
                style={styles.offerInput}
                keyboardType="number-pad"
                value={offer}
                onChangeText={(text) => {
                  setOffer(text.replace(/[^\d]/g, ''));
                  setCustomOffer(true);
                }}
                placeholder="Enter fare"
                placeholderTextColor="#95A2AD"
                maxLength={7}
                returnKeyType="done"
              />
            </View>
          </View>
          {suggestedFare !== null && fareDistanceKm !== null ? (
            <View style={styles.fareEstimate}>
              <View style={styles.fareEstimateCopy}>
                <Text style={styles.fareEstimateTitle}>
                  Suggested fare: PKR {suggestedFare}
                </Text>
                <Text style={styles.fareEstimateNote}>
                  {routeDistanceKm !== null
                    ? `${ROUTING_PROVIDER} road route`
                    : Platform.OS === 'web' && !ROUTING_CONFIGURED
                      ? 'Approximate direct-distance estimate; Google Maps route unavailable'
                      : 'Approximate direct-distance estimate'} · {fareDistanceKm.toFixed(1)} km · fare estimate only.
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Use suggested fare, ${suggestedFare} Pakistani rupees`}
                onPress={() => {
                  setOffer(String(suggestedFare));
                  setCustomOffer(false);
                }}
                style={styles.useSuggestionButton}
              >
                <Text style={styles.useSuggestionText}>Use</Text>
              </Pressable>
            </View>
          ) : pickup && destination ? (
            <Text style={styles.fareEstimateNote}>
              {routeStatusError || `Calculating ${ROUTING_PROVIDER} road route...`}
            </Text>
          ) : (
            <Text style={styles.fareEstimateNote}>
              Choose pickup and destination to see a distance and fare suggestion.
            </Text>
          )}

          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [styles.requestButton, pressed && styles.requestButtonPressed]}
            onPress={createRide}
          >
            <Text style={styles.requestButtonText}>Find my ride</Text>
            <Ionicons name="arrow-forward" size={19} color={COLORS.white} />
          </Pressable>
        </ScrollView>
        )}
      </View> : null}
      {activeRide
        && activeRideStatus === 'searching'
        && rideStatuses[activeRide.id]?.driver_offer_status === 'pending'
        && typeof rideStatuses[activeRide.id]?.driver_offer_fare === 'number' ? (
        <View pointerEvents="box-none" style={styles.driverOfferPopupLayer}>
          <View style={styles.driverOfferPopupScrim} />
          <View accessibilityLiveRegion="polite" style={styles.driverOfferPopup}>
            <View style={styles.driverOfferPopupHeader}>
              <View style={styles.driverOfferPopupIcon}>
                <Ionicons
                  name={rideStatuses[activeRide.id]?.offer_driver_vehicle === 'Bike' ? 'bicycle' : 'car-sport'}
                  size={20}
                  color={COLORS.ink}
                />
              </View>
              <View style={styles.driverOfferPopupCopy}>
                <Text style={styles.driverOfferPopupEyebrow}>FARE OFFER RECEIVED</Text>
                <Text numberOfLines={1} style={styles.driverOfferPopupName}>
                  {rideStatuses[activeRide.id]?.offer_driver_name || 'Nearby driver'}
                </Text>
                <Text style={styles.driverOfferPopupVehicle}>
                  {rideStatuses[activeRide.id]?.offer_driver_vehicle || activeRide.vehicle} · Verified Sawaari driver
                </Text>
              </View>
              <View style={styles.newOfferBadge}>
                <View style={styles.newOfferDot} />
                <Text style={styles.newOfferText}>NEW</Text>
              </View>
            </View>
            <View style={styles.driverOfferFarePanel}>
              <View>
                <Text style={styles.driverOfferFareLabel}>PROPOSED FARE</Text>
                <Text style={styles.driverOfferPopupFare}>
                  PKR {rideStatuses[activeRide.id].driver_offer_fare?.toLocaleString()}
                </Text>
              </View>
              <View style={styles.cashOnlyBadge}>
                <Ionicons name="cash-outline" size={14} color={COLORS.green} />
                <Text style={styles.cashOnlyText}>CASH</Text>
              </View>
            </View>
            <View style={styles.driverOfferRoute}>
              <View style={styles.driverOfferRouteRail}>
                <View style={styles.routeCircleSmall} />
                <View style={styles.tripConnector} />
                <View style={styles.routeSquareSmall} />
              </View>
              <View style={styles.driverOfferRouteCopy}>
                <View>
                  <Text style={styles.driverOfferRouteLabel}>PICKUP</Text>
                  <Text numberOfLines={1} style={styles.driverOfferRouteValue}>
                    {addressOrCoordinates(activeRide.pickupAddress, activeRide.pickup)}
                  </Text>
                </View>
                <View style={styles.driverOfferRouteDivider} />
                <View>
                  <Text style={styles.driverOfferRouteLabel}>DESTINATION</Text>
                  <Text numberOfLines={1} style={styles.driverOfferRouteValue}>
                    {addressOrCoordinates(activeRide.destinationAddress, activeRide.destination)}
                  </Text>
                </View>
              </View>
            </View>
            <Text style={styles.driverOfferPopupHint}>
              Accept to confirm this driver at the proposed fare, or decline to continue searching.
            </Text>
            <View style={styles.driverOfferPopupActions}>
              <Pressable
                accessibilityRole="button"
                disabled={respondingToOffer}
                onPress={() => void respondToDriverOffer(activeRide, 'reject')}
                style={({ pressed }) => [
                  styles.rejectDriverOfferButton,
                  (pressed || respondingToOffer) && styles.requestButtonPressed,
                ]}
              >
                <Ionicons name="close-circle-outline" size={17} color={COLORS.red} />
                <Text style={styles.rejectDriverOfferText}>Decline</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={respondingToOffer}
                onPress={() => void respondToDriverOffer(activeRide, 'accept')}
                style={({ pressed }) => [
                  styles.acceptDriverOfferButton,
                  (pressed || respondingToOffer) && styles.requestButtonPressed,
                ]}
              >
                {respondingToOffer
                  ? <ActivityIndicator size="small" color={COLORS.white} />
                  : (
                    <>
                      <Ionicons name="checkmark-circle-outline" size={17} color={COLORS.white} />
                      <Text style={styles.acceptDriverOfferText}>Accept fare</Text>
                    </>
                  )}
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
      {renderPlaceSearch()}
    </View>
  );

  const renderTripsScreen = () => (
    <View style={styles.secondaryScreen}>
      <View style={styles.secondaryHeader}>
        <Text style={styles.secondaryTitle}>Your trips</Text>
        <Text style={styles.secondarySubtitle}>Ride requests and nearby driver matches</Text>
      </View>
      {storageError ? <Text style={styles.errorBanner}>{storageError}</Text> : null}
      {matchingError ? <Text style={styles.errorBanner}>{matchingError}</Text> : null}
      {loadingRides ? (
        <ActivityIndicator color={COLORS.green} style={styles.loadingIndicator} />
      ) : rides.length === 0 ? (
        <View style={styles.emptyState}>
          <View style={styles.emptyIcon}>
            <VehicleArt vehicle="Car" size={42} />
          </View>
          <Text style={styles.emptyTitle}>No trips yet</Text>
          <Text style={styles.emptyCopy}>Your ride requests will appear here after you create one.</Text>
          <Pressable style={styles.secondaryButton} onPress={() => router.navigate('/')}>
            <Text style={styles.secondaryButtonText}>Plan a ride</Text>
            <Ionicons name="arrow-forward" size={16} color={COLORS.green} />
          </Pressable>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.tripList}>
          <View style={styles.localNotice}>
            <Ionicons name="information-circle-outline" size={17} color={COLORS.green} />
            <Text style={styles.localNoticeText}>
              {rides.some((ride) => ride.cloud)
                ? 'Searching for real online drivers near your pickup. Matches refresh every 10 seconds.'
                : 'These are local drafts. Sign in to send a request to nearby drivers.'}
            </Text>
          </View>
          {rides.map((ride) => (
            <View key={ride.id} style={styles.tripCard}>
              <View style={styles.tripCardHeader}>
                <View style={styles.tripVehicle}>
                  <VehicleArt vehicle={ride.vehicle} size={30} />
                </View>
                <View style={styles.tripSummary}>
                  <Text style={styles.tripVehicleName}>{ride.vehicle} · PKR {ride.offer}</Text>
                  <Text style={styles.tripTime}>{formatTime(ride.createdAt, language)}</Text>
                </View>
                <View style={[styles.draftBadge, ride.cloud && styles.liveBadge]}>
                  <Text style={[styles.draftText, ride.cloud && styles.liveBadgeText]}>
                    {!ride.cloud
                      ? 'LOCAL'
                      : rideStatuses[ride.id]?.status === 'accepted'
                        ? 'MATCHED'
                        : rideStatuses[ride.id]?.status === 'completed'
                          ? 'COMPLETED'
                          : rideStatuses[ride.id]?.status === 'cancelled'
                            ? 'CANCELLED'
                            : 'SEARCHING'}
                  </Text>
                </View>
              </View>
              <View style={styles.tripRoute}>
                <View style={styles.tripDots}>
                  <View style={styles.routeCircleSmall} />
                  <View style={styles.tripConnector} />
                  <View style={styles.routeSquareSmall} />
                </View>
                <View style={styles.tripAddresses}>
                  <Text numberOfLines={1} style={styles.tripAddress}>
                    {addressOrCoordinates(ride.pickupAddress, ride.pickup)}
                  </Text>
                  <View style={styles.tripAddressDivider} />
                  <Text numberOfLines={1} style={styles.tripAddress}>
                    {addressOrCoordinates(ride.destinationAddress, ride.destination)}
                  </Text>
                </View>
              </View>
              {ride.cloud && !['completed', 'cancelled'].includes(rideStatuses[ride.id]?.status ?? '') ? (
                <View style={styles.tripMapFrame}>
                  <RideMap
                    region={tripMapRegions[ride.id] ?? {
                      latitude: (ride.pickup.latitude + ride.destination.latitude) / 2,
                      longitude: (ride.pickup.longitude + ride.destination.longitude) / 2,
                      latitudeDelta: Math.max(
                        0.02,
                        Math.abs(ride.pickup.latitude - ride.destination.latitude) * 1.8,
                      ),
                      longitudeDelta: Math.max(
                        0.02,
                        Math.abs(ride.pickup.longitude - ride.destination.longitude) * 1.8,
                      ),
                    }}
                    pickup={ride.pickup}
                    destination={ride.destination}
                    nearbyDrivers={rideStatuses[ride.id]?.status === 'accepted'
                      ? []
                      : nearbyDrivers[ride.id] ?? []}
                    acceptedDriverLocation={rideStatuses[ride.id]?.driver_location}
                    acceptedDriverVehicle={rideStatuses[ride.id]?.driver_vehicle}
                    locationGranted={false}
                    onRegionChange={(nextRegion) => {
                      setTripMapRegions((current) => ({ ...current, [ride.id]: nextRegion }));
                    }}
                  />
                </View>
              ) : null}
              {ride.cloud && rideStatuses[ride.id]?.status === 'accepted' ? (
                <View>
                  <View style={styles.tripAcceptedDriver}>
                    {rideStatuses[ride.id].driver_photo_url ? (
                      <Image
                        accessibilityLabel={`${rideStatuses[ride.id].driver_name || 'Driver'} profile photo`}
                        source={{ uri: rideStatuses[ride.id].driver_photo_url ?? undefined }}
                        style={styles.tripDriverPhoto}
                      />
                    ) : (
                      <View style={[styles.tripDriverPhoto, styles.acceptedDriverPhotoFallback]}>
                        <Ionicons name="person" size={19} color={COLORS.green} />
                      </View>
                    )}
                    <View style={styles.tripDriverCopy}>
                      <Text style={styles.acceptedDriverName}>
                        {rideStatuses[ride.id].driver_name || 'Your driver'}
                      </Text>
                      <Text style={styles.driverRidesText}>
                        {[
                          rideStatuses[ride.id].driver_vehicle_year,
                          rideStatuses[ride.id].driver_vehicle_make,
                          rideStatuses[ride.id].driver_vehicle_model,
                        ].filter(Boolean).join(' ') || rideStatuses[ride.id].driver_vehicle}
                        {rideStatuses[ride.id].driver_vehicle_color
                          ? ` · ${rideStatuses[ride.id].driver_vehicle_color}`
                          : ''}
                      </Text>
                      <View style={styles.tripDriverMeta}>
                        <Ionicons name="star" size={13} color={COLORS.orange} />
                        <Text style={styles.driverRatingText}>
                          {rideStatuses[ride.id].driver_rating_count
                            ? `${rideStatuses[ride.id].driver_rating?.toFixed(1)} (${rideStatuses[ride.id].driver_rating_count})`
                            : 'New driver · no ratings'}
                        </Text>
                        <Text style={styles.tripDriverPlate}>
                          {rideStatuses[ride.id].driver_vehicle_registration_number || 'Plate not provided'}
                        </Text>
                      </View>
                    </View>
                  </View>
                  <View style={styles.matchNotice}>
                    <Ionicons name="checkmark-circle" size={18} color={COLORS.green} />
                    <Text style={styles.matchText}>
                      Accepted by {rideStatuses[ride.id].driver_name || 'a nearby driver'}
                      {rideStatuses[ride.id].driver_vehicle
                        ? ` · ${rideStatuses[ride.id].driver_vehicle}`
                        : ''}
                    </Text>
                  </View>
                  <Text style={styles.liveLocationNote}>
                    {rideStatuses[ride.id].driver_location
                      ? 'Live driver location · updates while the driver app is open and location is enabled.'
                      : 'Waiting for a fresh driver location. Updates require the driver app to stay open with location enabled.'}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openRideChat(ride.id)}
                    style={styles.tripRideChatButton}
                  >
                    <Ionicons name="chatbubble-ellipses-outline" size={16} color={COLORS.green} />
                    <Text style={styles.tripRideChatText}>Message your driver</Text>
                  </Pressable>
                  {renderRideReport(ride.id)}
                </View>
              ) : ride.cloud && rideStatuses[ride.id]?.status === 'completed' ? (
                <View style={styles.completedRideCard}>
                  <Text style={styles.matchText}>This ride has been marked complete.</Text>
                  {rideStatuses[ride.id]?.rider_rating ? (
                    <View style={styles.ratingThanksRow}>
                      <Ionicons name="star" size={15} color={COLORS.orange} />
                      <Text style={styles.driverRatingText}>
                        You rated this driver {rideStatuses[ride.id]?.rider_rating}/5
                      </Text>
                    </View>
                  ) : (
                    <>
                      <Text style={styles.rateDriverPrompt}>How was your driver?</Text>
                      <View style={styles.rateDriverStars}>
                        {[1, 2, 3, 4, 5].map((rating) => (
                          <Pressable
                            key={rating}
                            accessibilityRole="button"
                            accessibilityLabel={`Rate driver ${rating} out of 5 stars`}
                            disabled={submittingRating === ride.id}
                            onPress={() => void rateDriver(ride.id, rating)}
                            style={styles.rateDriverStarButton}
                          >
                            {submittingRating === ride.id ? (
                              <ActivityIndicator size="small" color={COLORS.orange} />
                            ) : (
                              <Ionicons name="star" size={26} color={COLORS.orange} />
                            )}
                          </Pressable>
                        ))}
                      </View>
                    </>
                  )}
                  {renderRideReport(ride.id)}
                </View>
              ) : ride.cloud && rideStatuses[ride.id]?.status === 'cancelled' ? (
                <Text style={styles.noDrivers}>This request was cancelled.</Text>
              ) : ride.cloud ? (
                (nearbyDrivers[ride.id] ?? []).length > 0 ? (
                  <View style={styles.nearbyDrivers}>
                    <Text style={styles.nearbyHeading}>
                      {nearbyDrivers[ride.id].length} online driver
                      {nearbyDrivers[ride.id].length === 1 ? '' : 's'} nearby
                    </Text>
                    {nearbyDrivers[ride.id].slice(0, 3).map((driver) => (
                      <View key={driver.driver_id} style={styles.nearbyDriver}>
                        <View style={styles.nearbyAvatar}>
                          <Ionicons name="person" size={15} color={COLORS.green} />
                        </View>
                        <Text numberOfLines={1} style={styles.nearbyDriverName}>
                          {driver.driver_name || 'Sawaari driver'} · {driver.vehicle}
                        </Text>
                        <Text style={styles.nearbyDistance}>
                          {(driver.distance_m / 1000).toFixed(1)} km
                        </Text>
                      </View>
                    ))}
                    <Text style={styles.nearbyHint}>
                      Driver acceptance is still pending. Matching updates automatically.
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => cancelRide(ride)}
                      style={styles.cancelRideButton}
                    >
                      <Text style={styles.cancelRideText}>Cancel request</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View>
                    <Text style={styles.noDrivers}>No online drivers found nearby yet. We are still searching.</Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => cancelRide(ride)}
                      style={styles.cancelRideButton}
                    >
                      <Text style={styles.cancelRideText}>Cancel request</Text>
                    </Pressable>
                  </View>
                )
              ) : null}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );

  const renderSafetyCentre = () => {
    const activeTopic = SAFETY_TOPICS.find((topic) => topic.key === selectedSafetyTopic);
    const renderDialerConfirmation = () => pendingEmergencyNumber ? (
      <View style={styles.safetyCallConfirm}>
        <Text style={styles.safetyCallConfirmTitle}>
          {t(pendingEmergencyNumber === '15' ? 'Call Punjab Police?' : 'Call Rescue 1122?')}
        </Text>
        <Text style={styles.safetyCallConfirmCopy}>
          {t('This will open your phone dialer. Check your local emergency number and confirm the call there.')}
        </Text>
        <View style={styles.safetyCallConfirmActions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPendingEmergencyNumber(null)}
            style={styles.safetyCallCancel}
          >
            <Text style={styles.safetyCallCancelText}>{t('Cancel')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => void openEmergencyDialer(pendingEmergencyNumber)}
            style={styles.safetyCallConfirmButton}
          >
            <Text style={styles.safetyCallConfirmButtonText}>{t('Open dialer')}</Text>
          </Pressable>
        </View>
      </View>
    ) : null;
    const closeSafetyCentre = () => {
      setSafetyCentreVisible(false);
      setSelectedSafetyTopic(null);
      setSafetyActionError('');
      setPendingEmergencyNumber(null);
    };

    return (
      <Modal
        visible={safetyCentreVisible}
        animationType="slide"
        onRequestClose={() => {
          if (selectedSafetyTopic) setSelectedSafetyTopic(null);
          else closeSafetyCentre();
        }}
      >
        <SafeAreaView edges={['top', 'left', 'right']} style={styles.safetyPage}>
          <View style={styles.safetyHeader}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={selectedSafetyTopic ? 'Back to safety topics' : 'Close safety centre'}
              onPress={() => {
                if (selectedSafetyTopic) setSelectedSafetyTopic(null);
                else closeSafetyCentre();
              }}
              style={styles.safetyBackButton}
            >
              <Ionicons
                name={selectedSafetyTopic ? 'arrow-back' : 'close'}
                size={21}
                color={COLORS.ink}
              />
            </Pressable>
            <Text style={styles.safetyHeaderTitle}>
              {activeTopic ? t(activeTopic.title) : t('Safety centre')}
            </Text>
            <View style={styles.safetyHeaderSpacer} />
          </View>

          <ScrollView
            contentContainerStyle={styles.safetyContent}
            keyboardShouldPersistTaps="handled"
          >
            {activeTopic ? (
              <>
                <View style={styles.safetyDetailHero}>
                  <View style={styles.safetyDetailIcon}>
                    <Ionicons name={activeTopic.icon} size={27} color={COLORS.green} />
                  </View>
                  <Text style={styles.safetyDetailTitle}>{t(activeTopic.title)}</Text>
                  <Text style={styles.safetyDetailSubtitle}>{t(activeTopic.summary)}</Text>
                </View>
                <View style={styles.safetyInstructions}>
                  {activeTopic.instructions.map((instruction, index) => (
                    <View key={instruction} style={styles.safetyInstruction}>
                      <View style={styles.safetyStepNumber}>
                        <Text style={styles.safetyStepNumberText}>{index + 1}</Text>
                      </View>
                      <Text style={styles.safetyInstructionText}>{t(instruction)}</Text>
                    </View>
                  ))}
                </View>
                {activeTopic.key === 'accident_steps' ? (
                  <View style={styles.safetyEmergencyActions}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => requestEmergencyDialer('1122')}
                      style={styles.safetyRescueButton}
                    >
                      <Ionicons name="call-outline" size={18} color={COLORS.white} />
                      <Text style={styles.safetyRescueButtonText}>{t('Call Rescue 1122')}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => requestEmergencyDialer('15')}
                      style={styles.safetyPoliceButton}
                    >
                      <Ionicons name="call-outline" size={18} color={COLORS.green} />
                      <Text style={styles.safetyPoliceButtonText}>{t('Call Police 15')}</Text>
                    </Pressable>
                  </View>
                ) : null}
                {renderDialerConfirmation()}
                {safetyActionError ? (
                  <Text accessibilityRole="alert" style={styles.safetyActionError}>
                    {safetyActionError}
                  </Text>
                ) : null}
                <View style={styles.safetyLimitNote}>
                  <Ionicons name="information-circle-outline" size={19} color={COLORS.orange} />
                  <Text style={styles.safetyLimitText}>
                    {t('Sawaari does not currently provide an in-app SOS button or live trip monitoring.')}
                  </Text>
                </View>
              </>
            ) : (
              <>
                <View style={styles.safetyWelcome}>
                  <View style={styles.safetyWelcomeMark}>
                    <Ionicons name="shield-checkmark" size={27} color={COLORS.green} />
                  </View>
                  <Text style={styles.safetyWelcomeTitle}>{t('Safety, with clear steps')}</Text>
                  <Text style={styles.safetyWelcomeCopy}>
                    {t('Explore practical guidance and the protections Sawaari currently provides. This page is guidance, not emergency monitoring.')}
                  </Text>
                </View>

                <View style={styles.safetyQuickActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      closeSafetyCentre();
                      setSupportChatVisible(true);
                    }}
                    style={styles.safetyQuickCard}
                  >
                    <View style={styles.safetyQuickIcon}>
                      <Ionicons name="chatbubbles-outline" size={21} color={COLORS.green} />
                    </View>
                    <Text style={styles.safetyQuickTitle}>{t('Contact support')}</Text>
                    <Text style={styles.safetyQuickSubtitle}>{t('Open a private support chat')}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openSafetyTopic('emergency_contacts')}
                    style={styles.safetyQuickCard}
                  >
                    <View style={styles.safetyQuickIcon}>
                      <Ionicons name="people-outline" size={21} color={COLORS.green} />
                    </View>
                    <Text style={styles.safetyQuickTitle}>{t('Trusted contact')}</Text>
                    <Text style={styles.safetyQuickSubtitle}>{t('Prepare someone you trust')}</Text>
                  </Pressable>
                </View>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => requestEmergencyDialer('15')}
                  style={styles.safetyPoliceCall}
                >
                  <View style={styles.safetyPoliceCallIcon}>
                    <Ionicons name="call" size={20} color={COLORS.white} />
                  </View>
                  <View style={styles.safetyPoliceCallCopy}>
                    <Text style={styles.safetyPoliceCallTitle}>{t('Call Police 15')}</Text>
                    <Text style={styles.safetyPoliceCallSubtitle}>
                      {t('Punjab Police lists 15. Your local emergency number may differ.')}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={19} color={COLORS.white} />
                </Pressable>
                {renderDialerConfirmation()}
                {safetyActionError ? (
                  <Text accessibilityRole="alert" style={styles.safetyActionError}>
                    {safetyActionError}
                  </Text>
                ) : null}

                <View style={styles.safetyTopicsHeading}>
                  <Text style={styles.safetyTopicsTitle}>{t('Safety guides')}</Text>
                  <Text style={styles.safetyTopicsSubtitle}>{t('Choose a topic for step-by-step guidance')}</Text>
                </View>
                <View style={styles.safetyTopics}>
                  {SAFETY_TOPICS.filter((topic) => topic.key !== 'emergency_contacts').map((topic) => (
                    <Pressable
                      key={topic.key}
                      accessibilityRole="button"
                      accessibilityLabel={t(topic.title)}
                      onPress={() => openSafetyTopic(topic.key)}
                      style={styles.safetyTopicCard}
                    >
                      <View style={styles.safetyTopicIcon}>
                        <Ionicons name={topic.icon} size={21} color={COLORS.green} />
                      </View>
                      <View style={styles.safetyTopicCopy}>
                        <Text style={styles.safetyTopicTitle}>{t(topic.title)}</Text>
                        <Text style={styles.safetyTopicSummary}>{t(topic.summary)}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
                    </Pressable>
                  ))}
                </View>
              </>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    );
  };

  const renderProfileScreen = () => (
    <ScrollView
      style={styles.secondaryScreen}
      contentContainerStyle={styles.profileScreenContent}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.profilePageHeading}>
        <Text style={styles.profilePageEyebrow}>YOUR SAWAARI</Text>
        <Text style={styles.secondaryTitle}>Profile & preferences</Text>
        <Text style={styles.secondarySubtitle}>Everything for your next journey, in one place.</Text>
      </View>
      <View style={styles.profileHero}>
        <View style={styles.profileHeroGlow} />
        <View style={styles.profileAvatar}>
          <Ionicons name="person" size={25} color={COLORS.green} />
        </View>
        <View style={styles.profileCopy}>
          <Text style={styles.profileEyebrow}>SAWAARI ACCOUNT</Text>
          <Text style={styles.profileName}>
            {session?.user.email ? 'Your travel profile' : 'Your journey, your account'}
          </Text>
          <Text style={styles.profileSubtext}>
            {session?.user.email ?? 'One account for rides and driver mode.'}
          </Text>
        </View>
        <Ionicons name="sparkles" size={19} color="#B5F1DF" />
      </View>
      <AccountPanel
        onAccountDeleted={() => {
          setRides([]);
          setActiveRideId(null);
          setStorageError('');
        }}
      />
      <View style={styles.profileLegalLinks}>
        <Link href="/privacy"><Text style={styles.profileLegalLink}>Privacy Policy</Text></Link>
        <Text style={styles.profileLegalSeparator}>·</Text>
        <Link href="/terms"><Text style={styles.profileLegalLink}>Terms & Conditions</Text></Link>
        <Text style={styles.profileLegalSeparator}>·</Text>
        <Link href="/delete-account"><Text style={styles.profileLegalLink}>Delete account</Text></Link>
      </View>
      <View style={styles.profileMenu}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Language settings')}
          onPress={() => setLanguagePickerVisible(true)}
          style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
        >
          <View style={styles.menuIcon}>
            <Ionicons name="language-outline" size={19} color={COLORS.green} />
          </View>
          <View style={styles.menuCopy}>
            <Text style={styles.menuTitle}>{t('Language')}</Text>
            <Text style={styles.menuSubtitle}>{language === 'ur' ? t('Urdu') : t('English')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
        </Pressable>
        <View style={styles.menuDivider} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open safety centre"
          onPress={() => {
            setSelectedSafetyTopic(null);
            setSafetyCentreVisible(true);
          }}
          style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
        >
          <View style={styles.menuIcon}>
            <Ionicons name="shield-checkmark-outline" size={19} color={COLORS.green} />
          </View>
          <View style={styles.menuCopy}>
            <Text style={styles.menuTitle}>Safety centre</Text>
            <Text style={styles.menuSubtitle}>Driver review and safety information</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
        </Pressable>
        <View style={styles.menuDivider} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open help and support centre"
          onPress={() => setSupportChatVisible(true)}
          style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
        >
          <View style={styles.menuIcon}>
            <Ionicons name="help-buoy-outline" size={19} color={COLORS.green} />
          </View>
          <View style={styles.menuCopy}>
            <Text style={styles.menuTitle}>Help & support</Text>
            <Text style={styles.menuSubtitle}>
              Live chat · WhatsApp contact
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
        </Pressable>
      </View>
      <View style={styles.profileFootnote}>
        <Ionicons name="information-circle-outline" size={18} color={COLORS.orange} />
        <Text style={styles.profileFootnoteText}>
          Driver applications are reviewed. Emergency support and online payments are not available yet.
        </Text>
      </View>
      <SupportChatModal
        visible={supportChatVisible}
        onClose={() => setSupportChatVisible(false)}
        customerEmail={session?.user.email}
        whatsappNumber={WHATSAPP_SUPPORT_NUMBER}
        onSignIn={() => {
          setSupportChatVisible(false);
          router.navigate('/profile');
        }}
      />
    </ScrollView>
  );

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={styles.app}>
        {screen === 'Ride' && renderRideScreen()}
        {screen === 'Trips' && renderTripsScreen()}
        {screen === 'Profile' && renderProfileScreen()}
      </View>
      <RideChatModal
        visible={rideChatVisible}
        onClose={() => setRideChatVisible(false)}
        requestId={rideChatRequestId}
        participantName={rideChatRequestId
          ? rideStatuses[rideChatRequestId]?.driver_name || 'Your driver'
          : 'Your driver'}
      />
      {renderSafetyCentre()}
      <Modal
        visible={languagePickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setLanguagePickerVisible(false)}
      >
        <View style={styles.languageModalOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Close language selection')}
            onPress={() => setLanguagePickerVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.languageModalCard}>
            <Text style={styles.languageModalTitle}>{t('Choose language')}</Text>
            {([
              ['en', 'English'],
              ['ur', 'Urdu'],
            ] as const).map(([nextLanguage, label]) => (
              <Pressable
                key={nextLanguage}
                accessibilityRole="radio"
                accessibilityState={{ checked: language === nextLanguage }}
                onPress={() => void chooseLanguage(nextLanguage)}
                style={[
                  styles.languageOption,
                  language === nextLanguage && styles.languageOptionSelected,
                ]}
              >
                <Text style={styles.languageOptionText}>{t(label)}</Text>
                {language === nextLanguage
                  ? <Ionicons name="checkmark-circle" size={21} color={COLORS.green} />
                  : null}
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={() => setLanguagePickerVisible(false)}
              style={styles.languageCancelButton}
            >
              <Text style={styles.languageCancelText}>{t('Cancel')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#11283A' },
  app: { flex: 1, backgroundColor: COLORS.paper },
  rideScreen: { flex: 1, minHeight: 0, position: 'relative' },
  rideScreenWide: {
    width: '100%',
    maxWidth: 1440,
    alignSelf: 'center',
    padding: 22,
    flexDirection: 'row-reverse',
    gap: 22,
  },
  mapColumn: { flex: 1, minHeight: 0 },
  mapColumnWide: { flex: 1, flexBasis: 0, minWidth: 0 },
  mapColumnFullscreen: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 20,
  },
  mapColumnFullscreenWide: { top: -22, right: -22, bottom: -22, left: -22 },
  header: {
    height: 72,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#11283A',
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  cityBadge: {
    height: 35,
    paddingHorizontal: 11,
    borderRadius: 13,
    backgroundColor: '#1C394A',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  cityBadgeText: { color: '#B5F1DF', fontSize: 9, fontWeight: '800', letterSpacing: 0.8 },
  brandLockup: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: {
    width: 41,
    height: 41,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#B5F1DF',
    transform: [{ rotate: '-8deg' }],
  },
  brandName: { fontSize: 22, fontWeight: '800', letterSpacing: -0.9, color: COLORS.white },
  brandTagline: { marginTop: 1, fontSize: 8, fontWeight: '700', letterSpacing: 1.4, color: '#A8C1C8' },
  avatarButton: {
    width: 39,
    height: 39,
    borderRadius: 20,
    backgroundColor: '#1C394A',
    borderWidth: 1,
    borderColor: '#355162',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapFrame: {
    flex: 1,
    minHeight: 220,
    marginHorizontal: 12,
    marginBottom: 12,
    overflow: 'hidden',
    borderRadius: 25,
    backgroundColor: '#DCE9E5',
    borderWidth: 3,
    borderColor: '#11283A',
  },
  mapFrameWide: {
    marginHorizontal: 0,
    marginBottom: 0,
    borderRadius: 29,
  },
  mapFrameFullscreen: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    margin: 0,
    borderRadius: 0,
  },
  mapControls: {
    position: 'absolute',
    zIndex: 5,
    top: 13,
    right: 13,
    gap: 8,
  },
  mapControlButton: {
    minWidth: 43,
    height: 43,
    paddingHorizontal: 5,
    borderRadius: 14,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.white,
    elevation: 4,
    shadowColor: '#07151E',
    shadowOpacity: 0.13,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  mapTypeLabel: { color: COLORS.ink, fontSize: 7, fontWeight: '800', letterSpacing: 0.4 },
  mapLabel: {
    position: 'absolute',
    top: 13,
    left: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
    backgroundColor: COLORS.white,
    elevation: 3,
    shadowColor: '#07151E',
    shadowOpacity: 0.12,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
  },
  mapLabelText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.8, color: COLORS.ink },
  locationPrompt: {
    position: 'absolute',
    top: 60,
    left: 12,
    right: 12,
    zIndex: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 16,
    backgroundColor: COLORS.white,
    elevation: 4,
    shadowColor: '#07151E',
    shadowOpacity: 0.14,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 3 },
  },
  locationPromptCopy: { flex: 1 },
  locationPromptTitle: { color: COLORS.ink, fontSize: 11, fontWeight: '800' },
  locationPromptText: { marginTop: 3, color: COLORS.muted, fontSize: 9, lineHeight: 13 },
  locationPromptButton: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.green,
  },
  locationPromptButtonText: { color: COLORS.white, fontSize: 10, fontWeight: '800' },
  locationPromptClose: {
    width: 28,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapPinMarker: {
    position: 'absolute',
    zIndex: 2,
    top: '50%',
    left: '50%',
    width: 42,
    height: 48,
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginLeft: -21,
    marginTop: -42,
  },
  mapPinDot: {
    position: 'absolute',
    bottom: 2,
    width: 7,
    height: 7,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: COLORS.white,
    backgroundColor: COLORS.orange,
  },
  mapPickCard: {
    position: 'absolute',
    zIndex: 3,
    left: 12,
    right: 12,
    bottom: 12,
    padding: 13,
    borderRadius: 17,
    backgroundColor: COLORS.white,
    elevation: 5,
    shadowColor: '#07151E',
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  mapPickTitle: { color: COLORS.ink, fontSize: 13, fontWeight: '800' },
  mapPickHint: { marginTop: 3, color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  mapCoordinateText: { marginTop: 5, color: COLORS.green, fontSize: 9, fontWeight: '700' },
  mapPickInput: {
    minHeight: 42,
    marginTop: 9,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 11,
    color: COLORS.ink,
    fontSize: 12,
  },
  mapPickActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    marginTop: 9,
  },
  mapPickCancel: {
    minHeight: 38,
    paddingHorizontal: 13,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapPickCancelText: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
  mapPickConfirm: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 13,
    borderRadius: 11,
    backgroundColor: COLORS.green,
  },
  mapPickConfirmText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
  myLocationButton: {
    position: 'absolute',
    bottom: 14,
    right: 13,
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: '#183448',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: '#1C2A21',
    shadowOpacity: 0.12,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
  },
  searchOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 2000,
    elevation: 20,
    paddingHorizontal: 18,
    paddingTop: 10,
    backgroundColor: COLORS.paper,
  },
  searchHeader: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginBottom: 15,
  },
  searchBackButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.white,
  },
  searchTitle: { color: COLORS.ink, fontSize: 17, fontWeight: '800' },
  searchSubtitle: { marginTop: 3, color: COLORS.muted, fontSize: 11 },
  searchInputWrap: {
    minHeight: 54,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.white,
  },
  searchMapPinButton: {
    width: 40,
    height: 40,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F6FAF8',
    elevation: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 12,
    color: COLORS.ink,
    fontSize: 14,
  },
  searchResults: { flex: 1, marginTop: 8 },
  searchLoading: { marginTop: 28 },
  searchMessage: {
    paddingHorizontal: 6,
    paddingVertical: 20,
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  searchResult: {
    minHeight: 76,
    marginBottom: 9,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: COLORS.white,
    elevation: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
  },
  searchResultIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#DDF3EC',
  },
  searchResultCopy: { flex: 1 },
  searchResultTitle: { color: COLORS.ink, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  searchResultDetail: { marginTop: 4, color: COLORS.muted, fontSize: 10 },
  searchResultPrecision: { marginTop: 4, color: COLORS.orange, fontSize: 9, fontWeight: '700' },
  searchAttribution: {
    paddingVertical: 14,
    color: COLORS.ink,
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
  },
  mapZoomPill: {
    position: 'absolute',
    left: 13,
    bottom: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.white,
  },
  mapZoomText: { color: COLORS.green, fontSize: 10, fontWeight: '700' },
  bookingSheet: {
    flexGrow: 0,
    flexShrink: 1,
    maxHeight: '58%',
    marginHorizontal: 12,
    marginBottom: 6,
    paddingHorizontal: 15,
    paddingTop: 14,
    paddingBottom: 10,
    borderRadius: 25,
    borderWidth: 1,
    borderColor: '#FFFFFF',
    backgroundColor: '#FBFDFC',
    elevation: 9,
    shadowColor: '#10293A',
    shadowOpacity: 0.15,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
  },
  bookingSheetWide: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 410,
    width: 410,
    maxHeight: '100%',
    marginHorizontal: 0,
    borderRadius: 27,
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 20,
  },
  bookingScroll: { flexGrow: 0, flexShrink: 1 },
  bookingScrollWide: { flex: 1, flexGrow: 1, minHeight: 0 },
  bookingContent: { paddingBottom: 10 },
  trackingContent: { gap: 12, paddingBottom: 8 },
  trackingHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  trackingHeadingIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E2F5EF',
  },
  trackingHeadingCopy: { flex: 1 },
  trackingRouteCard: {
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.white,
  },
  trackingRoutePoint: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  trackingRouteCopy: { flex: 1 },
  trackingRouteCaption: { color: COLORS.muted, fontSize: 8, fontWeight: '800', letterSpacing: 1 },
  trackingRouteAddress: { marginTop: 3, color: COLORS.ink, fontSize: 11, fontWeight: '700' },
  trackingRouteDivider: {
    height: 1,
    marginVertical: 9,
    marginLeft: 19,
    backgroundColor: COLORS.line,
  },
  trackingFareCard: {
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.white,
    gap: 10,
  },
  trackingFareHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  trackingFareAmount: { marginTop: 3, color: COLORS.ink, fontSize: 20, fontWeight: '800' },
  trackingVehicle: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  trackingVehicleName: { color: COLORS.green, fontSize: 10, fontWeight: '800' },
  trackingOfferRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  trackingOfferLabel: { color: COLORS.muted, fontSize: 10, fontWeight: '600' },
  trackingOfferInputWrap: {
    width: 145,
    height: 40,
    paddingHorizontal: 9,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  trackingOfferInput: {
    flex: 1,
    minWidth: 0,
    padding: 0,
    color: COLORS.ink,
    textAlign: 'right',
    fontSize: 13,
    fontWeight: '800',
  },
  updateOfferButton: {
    minHeight: 39,
    borderRadius: 11,
    backgroundColor: COLORS.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  updateOfferText: { color: COLORS.green, fontSize: 11, fontWeight: '800' },
  trackingDrivers: { gap: 9, padding: 12, borderRadius: 14, backgroundColor: '#F4F7FA' },
  sheetHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 15,
  },
  sheetEyebrow: { marginBottom: 7, color: COLORS.green, fontSize: 9, fontWeight: '800', letterSpacing: 1.6 },
  sheetTitle: { color: COLORS.ink, fontSize: 25, fontWeight: '800', letterSpacing: -0.9 },
  sheetSubtitle: { marginTop: 3, color: COLORS.muted, fontSize: 12, fontWeight: '500' },
  cashBadge: {
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 13,
    backgroundColor: COLORS.white,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  cashText: { color: COLORS.green, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  routeCard: {
    flexDirection: 'row',
    minHeight: 116,
    backgroundColor: COLORS.white,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  routeRail: { width: 22, alignItems: 'center', paddingTop: 20, paddingBottom: 18 },
  routeCircle: {
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: '#0B786F',
  },
  routeConnector: { width: 1, flex: 1, minHeight: 16, borderStyle: 'dashed', borderWidth: 0.7, borderColor: '#A8B6C2' },
  routeSquare: { width: 8, height: 8, borderRadius: 3, backgroundColor: COLORS.orange },
  routeFields: { flex: 1 },
  routeField: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 11,
  },
  routeFieldMain: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    elevation: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
  },
  routePinButton: {
    width: 40,
    height: 40,
    marginLeft: 8,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F6FAF8',
    elevation: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
  },
  routeFieldCopy: { flex: 1, minWidth: 0, paddingRight: 8 },
  routeCaption: { fontSize: 9, fontWeight: '800', letterSpacing: 1, color: COLORS.green },
  routeValue: { marginTop: 4, fontSize: 13, fontWeight: '700', color: COLORS.ink },
  routeCoordinates: { marginTop: 3, color: COLORS.muted, fontSize: 9, fontWeight: '500' },
  routePlaceholder: { fontWeight: '500', color: '#8996A1' },
  routeDivider: { height: 1, marginLeft: 9, backgroundColor: '#E9EFED' },
  routeOptionsCard: {
    marginTop: 9,
    padding: 9,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 15,
    backgroundColor: COLORS.white,
  },
  routeModeRow: { flexDirection: 'row', gap: 7 },
  routeModeWarning: {
    marginTop: 7,
    borderRadius: 8,
    backgroundColor: '#FFF5D9',
    color: '#765400',
    paddingHorizontal: 9,
    paddingVertical: 7,
    fontSize: 10,
    lineHeight: 14,
  },
  routeModeButton: {
    minHeight: 36,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: 10,
    backgroundColor: '#EEF6F3',
  },
  routeModeButtonSelected: { backgroundColor: COLORS.green },
  routeModeText: { color: COLORS.green, fontSize: 10, fontWeight: '800' },
  routeModeTextSelected: { color: COLORS.white },
  routeSummary: {
    marginTop: 8,
    paddingHorizontal: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  routeSummaryLabel: { color: COLORS.muted, fontSize: 10, fontWeight: '600' },
  routeSummaryValue: { color: COLORS.ink, fontSize: 11, fontWeight: '800' },
  alternativeRouteList: { gap: 7, paddingTop: 8, paddingRight: 4 },
  alternativeRouteButton: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 9,
    backgroundColor: COLORS.white,
  },
  alternativeRouteButtonSelected: { borderColor: COLORS.green, backgroundColor: '#EAF7F3' },
  alternativeRouteText: { color: COLORS.muted, fontSize: 9, fontWeight: '700' },
  alternativeRouteTextSelected: { color: COLORS.green },
  routeLoadingRow: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingTop: 8 },
  routeStatusText: { color: COLORS.muted, fontSize: 9, fontWeight: '600' },
  routeStatusError: { paddingTop: 8, color: COLORS.red, fontSize: 9, lineHeight: 14 },
  sectionHeader: { marginTop: 18, marginBottom: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: COLORS.ink, fontSize: 13, fontWeight: '800' },
  sectionHint: { color: COLORS.muted, fontSize: 10, fontWeight: '600' },
  vehicleList: { gap: 9, paddingRight: 8 },
  vehicleCard: {
    width: 82,
    height: 83,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
    borderWidth: 1,
    borderColor: '#E6EFEC',
    backgroundColor: COLORS.white,
    elevation: 3,
    shadowColor: '#1B3A4B',
    shadowOpacity: 0.08,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 3 },
  },
  vehicleCardSelected: { borderWidth: 1.5, borderColor: COLORS.green, backgroundColor: '#E7F7F1' },
  vehicleName: { marginTop: 5, color: COLORS.ink, fontSize: 11, fontWeight: '700' },
  vehicleNameSelected: { color: COLORS.green },
  vehicleDetail: { marginTop: 2, color: COLORS.muted, fontSize: 9, fontWeight: '500' },
  offerRow: {
    width: '100%',
    marginTop: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  offerLabelWrap: { flex: 1, minWidth: 0, paddingRight: 2 },
  offerHint: { marginTop: 4, color: COLORS.muted, fontSize: 10, fontWeight: '500' },
  offerInputWrap: {
    width: 145,
    maxWidth: '52%',
    minWidth: 118,
    flexShrink: 0,
    height: 47,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.line,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: COLORS.white,
  },
  currencyMark: { flexShrink: 0, color: COLORS.green, fontSize: 12, fontWeight: '800' },
  offerInput: {
    flex: 1,
    minWidth: 0,
    width: 0,
    padding: 0,
    textAlign: 'right',
    color: COLORS.ink,
    fontSize: 15,
    fontWeight: '800',
  },
  fareEstimate: {
    minHeight: 44,
    marginTop: -4,
    marginBottom: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: '#EAF7F3',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  fareEstimateCopy: { flex: 1 },
  fareEstimateTitle: { color: COLORS.green, fontSize: 10, fontWeight: '800' },
  fareEstimateNote: { marginTop: 3, marginBottom: 8, color: COLORS.muted, fontSize: 9, lineHeight: 13 },
  useSuggestionButton: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: COLORS.white,
  },
  useSuggestionText: { color: COLORS.green, fontSize: 10, fontWeight: '800' },
  requestButton: {
    height: 54,
    borderRadius: 16,
    paddingHorizontal: 18,
    backgroundColor: '#0B786F',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  requestButtonPressed: { opacity: 0.82, transform: [{ scale: 0.99 }] },
  requestButtonText: { color: COLORS.white, fontSize: 14, fontWeight: '800', letterSpacing: 0.2 },
  secondaryScreen: { flex: 1, paddingHorizontal: 20, paddingTop: 19, backgroundColor: COLORS.paper },
  profileScreenContent: { paddingBottom: 24 },
  secondaryHeader: { marginBottom: 20 },
  profilePageHeading: { marginBottom: 17 },
  profilePageEyebrow: { marginBottom: 7, color: COLORS.green, fontSize: 9, fontWeight: '800', letterSpacing: 1.5 },
  secondaryTitle: { color: COLORS.ink, fontSize: 26, fontWeight: '800', letterSpacing: -0.8 },
  secondarySubtitle: { marginTop: 4, color: COLORS.muted, fontSize: 12 },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 35, paddingBottom: 65 },
  emptyIcon: { width: 68, height: 68, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF1F7' },
  emptyTitle: { marginTop: 17, color: COLORS.ink, fontSize: 18, fontWeight: '800' },
  emptyCopy: { marginTop: 7, color: COLORS.muted, textAlign: 'center', fontSize: 12, lineHeight: 18 },
  secondaryButton: { marginTop: 19, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 13, backgroundColor: COLORS.lime, flexDirection: 'row', alignItems: 'center', gap: 8 },
  secondaryButtonText: { color: COLORS.green, fontSize: 12, fontWeight: '800' },
  loadingIndicator: { marginTop: 36 },
  tripList: { gap: 11, paddingBottom: 22 },
  localNotice: { padding: 12, borderRadius: 12, backgroundColor: '#EAF1F7', flexDirection: 'row', alignItems: 'center', gap: 8 },
  localNoticeText: { flex: 1, color: COLORS.green, fontSize: 10, fontWeight: '600' },
  tripCard: { padding: 15, borderRadius: 19, borderWidth: 1, borderColor: '#E6EFEC', backgroundColor: COLORS.white, elevation: 3, shadowColor: '#173A4B', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  tripCardHeader: { flexDirection: 'row', alignItems: 'center' },
  tripVehicle: { width: 39, height: 39, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E2F5EF' },
  tripSummary: { flex: 1, marginLeft: 10 },
  tripVehicleName: { color: COLORS.ink, fontSize: 12, fontWeight: '800' },
  tripTime: { marginTop: 3, color: COLORS.muted, fontSize: 9 },
  draftBadge: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 10, backgroundColor: '#FFF2E5' },
  draftText: { color: '#A96021', fontSize: 8, fontWeight: '800', letterSpacing: 0.7 },
  liveBadge: { backgroundColor: '#EAF1F7' },
  liveBadgeText: { color: COLORS.green },
  tripRoute: { marginTop: 13, flexDirection: 'row' },
  tripMapFrame: {
    height: 190,
    marginTop: 13,
    overflow: 'hidden',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: '#DCE9E5',
  },
  tripDots: { width: 18, alignItems: 'center', paddingTop: 3, paddingBottom: 4 },
  routeCircleSmall: { width: 8, height: 8, borderRadius: 5, borderWidth: 2, borderColor: COLORS.green },
  tripConnector: { width: 1, flex: 1, minHeight: 20, marginVertical: 3, borderWidth: 0.7, borderStyle: 'dashed', borderColor: '#A8B6C2' },
  routeSquareSmall: { width: 7, height: 7, borderRadius: 2, backgroundColor: COLORS.orange },
  tripAddresses: { flex: 1, marginLeft: 7 },
  tripAddress: { minHeight: 23, color: COLORS.ink, fontSize: 10, fontWeight: '600' },
  tripAddressDivider: { height: 1, marginBottom: 8, backgroundColor: COLORS.line },
  matchNotice: {
    marginTop: 12,
    padding: 11,
    borderRadius: 11,
    backgroundColor: '#EAF1F7',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  acceptedDriverCard: {
    marginTop: 12,
    padding: 13,
    gap: 11,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.white,
  },
  acceptedDriverHeader: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  acceptedDriverPhoto: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#E8F4EE' },
  acceptedDriverPhotoFallback: { alignItems: 'center', justifyContent: 'center' },
  acceptedDriverIdentity: { flex: 1, minWidth: 0, gap: 3 },
  acceptedDriverNameRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  acceptedDriverName: { flexShrink: 1, color: COLORS.ink, fontSize: 14, fontWeight: '900' },
  driverVerifiedBadge: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  driverVerifiedText: { color: COLORS.green, fontSize: 8, fontWeight: '900', letterSpacing: 0.4 },
  driverRatingRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  driverRatingText: { color: COLORS.ink, fontSize: 10, fontWeight: '700' },
  driverRidesText: { color: COLORS.muted, fontSize: 9, fontWeight: '600' },
  driverVehicleDetails: { padding: 10, borderRadius: 11, backgroundColor: '#F4F7FA', gap: 7 },
  driverVehicleTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  driverVehicleTitle: { flex: 1, color: COLORS.ink, fontSize: 11, fontWeight: '800' },
  driverVehicleMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  driverVehicleColor: { color: COLORS.muted, fontSize: 10, fontWeight: '700' },
  driverPlate: { paddingHorizontal: 8, paddingVertical: 4, borderWidth: 1, borderColor: '#BAC8CE', borderRadius: 5, backgroundColor: COLORS.white },
  driverPlateText: { color: COLORS.ink, fontSize: 10, fontWeight: '900', letterSpacing: 0.6 },
  driverMatchFooter: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 9, borderRadius: 9, backgroundColor: '#EAF1F7' },
  driverMatchText: { flex: 1, color: COLORS.green, fontSize: 10, fontWeight: '700' },
  driverEtaCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, borderRadius: 11, backgroundColor: '#F1F7F4' },
  driverEtaIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#E2F0E9' },
  driverEtaCopy: { flex: 1, gap: 2 },
  driverEtaLabel: { color: COLORS.muted, fontSize: 8, fontWeight: '900', letterSpacing: 0.7 },
  driverEtaValue: { color: COLORS.ink, fontSize: 14, fontWeight: '900' },
  driverEtaHint: { color: COLORS.muted, fontSize: 9, fontWeight: '600' },
  rideChatButton: { minHeight: 42, borderRadius: 11, backgroundColor: COLORS.green, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  rideChatButtonText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
  tripAcceptedDriver: { marginTop: 10, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white },
  tripDriverPhoto: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#E8F4EE' },
  tripDriverCopy: { flex: 1, minWidth: 0, gap: 3 },
  tripDriverMeta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tripDriverPlate: { marginLeft: 'auto', paddingHorizontal: 5, paddingVertical: 2, borderWidth: 1, borderColor: '#BAC8CE', borderRadius: 4, color: COLORS.ink, fontSize: 8, fontWeight: '900' },
  completedRideCard: { marginTop: 8, padding: 11, borderRadius: 11, backgroundColor: '#F4F7FA', gap: 8 },
  rateDriverPrompt: { color: COLORS.ink, fontSize: 11, fontWeight: '800' },
  rateDriverStars: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  rateDriverStarButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  ratingThanksRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rideReport: { marginTop: 6 },
  reportOpenButton: { alignSelf: 'flex-start', minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, borderRadius: 9, backgroundColor: '#FBE9E8' },
  reportOpenText: { color: COLORS.red, fontSize: 10, fontWeight: '800' },
  reportForm: { gap: 9, padding: 11, borderWidth: 1, borderColor: '#E8C7C4', borderRadius: 11, backgroundColor: '#FFF9F8' },
  reportFormTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reportCategoryList: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  reportCategory: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: COLORS.line, borderRadius: 18, backgroundColor: COLORS.white },
  reportCategorySelected: { borderColor: COLORS.red, backgroundColor: '#FBE9E8' },
  reportCategoryText: { color: COLORS.muted, fontSize: 9, fontWeight: '700' },
  reportCategoryTextSelected: { color: COLORS.red, fontWeight: '900' },
  reportDetailsInput: { minHeight: 92, padding: 10, borderWidth: 1, borderColor: COLORS.line, borderRadius: 9, backgroundColor: COLORS.white, color: COLORS.ink, fontSize: 11, lineHeight: 16 },
  reportError: { color: COLORS.red, fontSize: 10 },
  reportSubmitButton: { alignSelf: 'flex-start', minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, borderRadius: 9, backgroundColor: COLORS.red },
  reportSubmitText: { color: COLORS.white, fontSize: 10, fontWeight: '900' },
  reportButtonDisabled: { opacity: 0.6 },
  reportSubmitted: { flexDirection: 'row', alignItems: 'center', gap: 7, padding: 9, borderRadius: 9, backgroundColor: '#E8F4EA' },
  reportSubmittedText: { color: COLORS.green, fontSize: 10, fontWeight: '800' },
  driverOfferPopupLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 20,
    elevation: 10,
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  driverOfferPopupScrim: {
    position: 'absolute',
    top: 72,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(17, 40, 58, 0.18)',
  },
  driverOfferPopup: {
    width: '100%',
    maxWidth: 520,
    marginTop: 82,
    padding: 15,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#D5E4E0',
    backgroundColor: COLORS.white,
    gap: 12,
    shadowColor: '#10283A',
    shadowOpacity: 0.24,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  driverOfferPopupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 11,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  driverOfferPopupIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.lime },
  driverOfferPopupCopy: { flex: 1, minWidth: 0 },
  driverOfferPopupEyebrow: { color: COLORS.green, fontSize: 9, fontWeight: '900', letterSpacing: 1 },
  driverOfferPopupName: { marginTop: 3, color: COLORS.ink, fontSize: 14, fontWeight: '900' },
  driverOfferPopupVehicle: { marginTop: 2, color: COLORS.muted, fontSize: 10, fontWeight: '600' },
  newOfferBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 20, backgroundColor: '#E8F4EE' },
  newOfferDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.green },
  newOfferText: { color: COLORS.green, fontSize: 8, fontWeight: '900', letterSpacing: 0.5 },
  driverOfferFarePanel: {
    minHeight: 67,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 13,
    backgroundColor: '#F4F8F6',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  driverOfferFareLabel: { color: COLORS.muted, fontSize: 8, fontWeight: '900', letterSpacing: 1 },
  driverOfferPopupFare: { marginTop: 2, color: COLORS.green, fontSize: 23, fontWeight: '900', letterSpacing: -0.5 },
  cashOnlyBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 9, backgroundColor: COLORS.lime },
  cashOnlyText: { color: COLORS.green, fontSize: 8, fontWeight: '900', letterSpacing: 0.6 },
  driverOfferRoute: { flexDirection: 'row', gap: 10, paddingHorizontal: 3 },
  driverOfferRouteRail: { width: 10, alignItems: 'center', paddingTop: 3, paddingBottom: 4 },
  driverOfferRouteCopy: { flex: 1, gap: 8 },
  driverOfferRouteLabel: { color: COLORS.muted, fontSize: 8, fontWeight: '900', letterSpacing: 0.8 },
  driverOfferRouteValue: { marginTop: 2, color: COLORS.ink, fontSize: 10, fontWeight: '700' },
  driverOfferRouteDivider: { height: 1, backgroundColor: COLORS.line },
  driverOfferPopupHint: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  driverOfferPopupActions: { flexDirection: 'row', gap: 10, paddingTop: 2 },
  rejectDriverOfferButton: { flex: 1, minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: '#F0D8D6', backgroundColor: '#FFF8F7', flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  rejectDriverOfferText: { color: COLORS.red, fontSize: 11, fontWeight: '900' },
  acceptDriverOfferButton: { flex: 1.3, minHeight: 46, borderRadius: 12, backgroundColor: COLORS.green, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', elevation: 2 },
  acceptDriverOfferText: { color: COLORS.white, fontSize: 11, fontWeight: '900' },
  matchText: { flex: 1, color: COLORS.green, fontSize: 11, fontWeight: '700' },
  liveLocationNote: { marginTop: 6, color: COLORS.muted, fontSize: 9, lineHeight: 14 },
  tripRideChatButton: { minHeight: 39, marginTop: 8, borderRadius: 10, borderWidth: 1, borderColor: COLORS.green, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  tripRideChatText: { color: COLORS.green, fontSize: 10, fontWeight: '800' },
  nearbyDrivers: { marginTop: 12, padding: 11, borderRadius: 11, backgroundColor: '#F4F7FA', gap: 8 },
  nearbyHeading: { color: COLORS.green, fontSize: 11, fontWeight: '800' },
  nearbyDriver: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  nearbyAvatar: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EAF1F7' },
  nearbyDriverName: { flex: 1, color: COLORS.ink, fontSize: 10, fontWeight: '700' },
  nearbyDistance: { color: COLORS.green, fontSize: 10, fontWeight: '800' },
  nearbyHint: { color: COLORS.muted, fontSize: 9, lineHeight: 14 },
  cancelRideButton: { alignSelf: 'flex-start', paddingHorizontal: 11, paddingVertical: 8, borderRadius: 9, backgroundColor: '#FBE9E8' },
  cancelRideText: { color: COLORS.red, fontSize: 10, fontWeight: '700' },
  noDrivers: { marginTop: 11, padding: 10, borderRadius: 10, color: COLORS.muted, backgroundColor: '#F4F7FA', fontSize: 10, lineHeight: 15 },
  errorBanner: { padding: 11, borderRadius: 11, backgroundColor: '#FBE9E8', color: COLORS.red, fontSize: 11 },
  addressNotice: { marginTop: 6, color: '#A96021', fontSize: 9, lineHeight: 13 },
  profileHero: { position: 'relative', overflow: 'hidden', padding: 18, borderRadius: 23, backgroundColor: '#11283A', flexDirection: 'row', alignItems: 'center', elevation: 7, shadowColor: '#11283A', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } },
  profileHeroGlow: { position: 'absolute', top: -38, right: 24, width: 128, height: 128, borderRadius: 64, backgroundColor: '#1C4E55', opacity: 0.75 },
  profileAvatar: { width: 54, height: 54, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#B5F1DF', borderWidth: 3, borderColor: '#FFFFFF' },
  profileCopy: { flex: 1, marginLeft: 12 },
  profileEyebrow: { marginBottom: 4, color: '#B5F1DF', fontSize: 8, fontWeight: '800', letterSpacing: 1.3 },
  profileName: { color: COLORS.white, fontSize: 13, fontWeight: '800' },
  profileSubtext: { marginTop: 4, color: '#C4D5DA', fontSize: 10, lineHeight: 15 },
  profileLegalLinks: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingVertical: 8 },
  profileLegalLink: { color: COLORS.green, fontSize: 10, fontWeight: '700' },
  profileLegalSeparator: { color: COLORS.muted, fontSize: 10 },
  profileMenu: { marginTop: 14, gap: 8 },
  menuItem: { minHeight: 66, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, borderColor: '#E7EFED', backgroundColor: COLORS.white, flexDirection: 'row', alignItems: 'center', elevation: 2, shadowColor: '#173A4B', shadowOpacity: 0.05, shadowRadius: 5, shadowOffset: { width: 0, height: 2 } },
  menuItemPressed: { opacity: 0.72 },
  menuIcon: { width: 39, height: 39, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E2F5EF' },
  menuCopy: { flex: 1, marginLeft: 10 },
  menuTitle: { color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  menuSubtitle: { marginTop: 3, color: COLORS.muted, fontSize: 9 },
  menuDivider: { height: 0 },
  languageModalOverlay: { flex: 1, padding: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(10, 28, 38, 0.55)' },
  languageModalCard: { width: '100%', maxWidth: 420, padding: 20, borderRadius: 22, backgroundColor: COLORS.white, gap: 10 },
  languageModalTitle: { marginBottom: 4, color: COLORS.ink, fontSize: 17, fontWeight: '800' },
  languageOption: { minHeight: 52, paddingHorizontal: 13, borderRadius: 13, borderWidth: 1, borderColor: COLORS.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  languageOptionSelected: { borderColor: COLORS.green, backgroundColor: '#EAF7F3' },
  languageOptionText: { color: COLORS.ink, fontSize: 14, fontWeight: '700' },
  languageCancelButton: { minHeight: 42, marginTop: 2, alignItems: 'center', justifyContent: 'center' },
  languageCancelText: { color: COLORS.muted, fontSize: 12, fontWeight: '700' },
  safetyPage: { flex: 1, backgroundColor: COLORS.paper },
  safetyHeader: { minHeight: 58, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: COLORS.line, backgroundColor: COLORS.white },
  safetyBackButton: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.paper },
  safetyHeaderTitle: { flex: 1, marginHorizontal: 10, color: COLORS.ink, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  safetyHeaderSpacer: { width: 40 },
  safetyContent: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: 18, paddingBottom: 34, gap: 16 },
  safetyWelcome: { padding: 18, borderRadius: 22, backgroundColor: '#11283A', gap: 9 },
  safetyWelcomeMark: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#B5F1DF' },
  safetyWelcomeTitle: { color: COLORS.white, fontSize: 20, fontWeight: '800' },
  safetyWelcomeCopy: { color: '#D5E3E5', fontSize: 12, lineHeight: 19 },
  safetyQuickActions: { flexDirection: 'row', gap: 10 },
  safetyQuickCard: { flex: 1, minHeight: 125, padding: 13, borderRadius: 18, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, justifyContent: 'center', gap: 7 },
  safetyQuickIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E2F5EF' },
  safetyQuickTitle: { color: COLORS.ink, fontSize: 12, fontWeight: '800' },
  safetyQuickSubtitle: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  safetyPoliceCall: { minHeight: 76, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 18, backgroundColor: '#C34242', flexDirection: 'row', alignItems: 'center', gap: 11 },
  safetyPoliceCallIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
  safetyPoliceCallCopy: { flex: 1, gap: 3 },
  safetyPoliceCallTitle: { color: COLORS.white, fontSize: 15, fontWeight: '900' },
  safetyPoliceCallSubtitle: { color: '#FFF1F1', fontSize: 10, lineHeight: 15 },
  safetyCallConfirm: { padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#F0D8B9', backgroundColor: '#FFF8EF', gap: 8 },
  safetyCallConfirmTitle: { color: COLORS.ink, fontSize: 14, fontWeight: '900' },
  safetyCallConfirmCopy: { color: COLORS.muted, fontSize: 11, lineHeight: 17 },
  safetyCallConfirmActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 2 },
  safetyCallCancel: { minHeight: 40, paddingHorizontal: 13, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  safetyCallCancelText: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
  safetyCallConfirmButton: { minHeight: 40, paddingHorizontal: 14, borderRadius: 11, backgroundColor: '#C34242', alignItems: 'center', justifyContent: 'center' },
  safetyCallConfirmButtonText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
  safetyTopicsHeading: { marginTop: 3, gap: 4 },
  safetyTopicsTitle: { color: COLORS.ink, fontSize: 18, fontWeight: '900' },
  safetyTopicsSubtitle: { color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  safetyTopics: { gap: 9 },
  safetyTopicCard: { minHeight: 76, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, flexDirection: 'row', alignItems: 'center', gap: 11 },
  safetyTopicIcon: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E2F5EF' },
  safetyTopicCopy: { flex: 1, gap: 3 },
  safetyTopicTitle: { color: COLORS.ink, fontSize: 12, fontWeight: '800' },
  safetyTopicSummary: { color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  safetyDetailHero: { padding: 18, borderRadius: 20, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.line, gap: 9 },
  safetyDetailIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E2F5EF' },
  safetyDetailTitle: { color: COLORS.ink, fontSize: 19, fontWeight: '900' },
  safetyDetailSubtitle: { color: COLORS.muted, fontSize: 12, lineHeight: 18 },
  safetyInstructions: { padding: 15, borderRadius: 18, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.line, gap: 14 },
  safetyInstruction: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  safetyStepNumber: { width: 25, height: 25, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E2F5EF' },
  safetyStepNumberText: { color: COLORS.green, fontSize: 11, fontWeight: '900' },
  safetyInstructionText: { flex: 1, color: COLORS.ink, fontSize: 12, lineHeight: 19 },
  safetyEmergencyActions: { gap: 9 },
  safetyRescueButton: { minHeight: 48, paddingHorizontal: 14, borderRadius: 14, backgroundColor: COLORS.green, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  safetyRescueButtonText: { color: COLORS.white, fontSize: 13, fontWeight: '800' },
  safetyPoliceButton: { minHeight: 48, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: COLORS.green, backgroundColor: COLORS.white, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  safetyPoliceButtonText: { color: COLORS.green, fontSize: 13, fontWeight: '800' },
  safetyActionError: { color: COLORS.red, fontSize: 12, lineHeight: 18 },
  safetyLimitNote: { padding: 13, borderRadius: 15, backgroundColor: '#FFF3E7', flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  safetyLimitText: { flex: 1, color: '#775333', fontSize: 11, lineHeight: 17 },
  profileFootnote: { marginTop: 13, padding: 13, borderRadius: 16, backgroundColor: '#FFF3E7', flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  profileFootnoteText: { flex: 1, color: '#775333', fontSize: 10, lineHeight: 15 },
});
