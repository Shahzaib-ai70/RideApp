import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Pressable, Text, TextInput } from './AppText';
import AccountPanel from './AccountPanel';
import DriverVerification from './DriverVerification';
import RideMap from './RideMap';
import RideChatModal from './RideChatModal';
import type { DriverApplicationStatus, DriverApplicationSummary } from './DriverVerification';
import { useAuth } from '../lib/AuthContext';
import { apiRequest } from '../lib/api';
import { useLanguage } from '../lib/LanguageContext';
import { getGoogleRoutes } from './google-routes.mobile';
import type { MapPoint, RideRouteOption } from './ride-map.types';
import {
  getDriverRideRegion,
  parseDestinationPoint,
  parsePickupPoint,
} from './driver-pickup-map';
import { useInAppNotice } from './InAppNoticeProvider';

type Vehicle = 'Bike' | 'Rickshaw' | 'Car' | 'Premium';
type NearbyRequest = {
  request_id: string;
  rider_name: string;
  pickup_address: string;
  destination_address: string;
  vehicle: Vehicle;
  offered_fare: number;
  distance_m: number | null;
  created_at: string;
  my_offer_status: 'pending' | 'rejected' | null;
  my_offer_fare: number | null;
  has_other_pending_offer: boolean;
};
type DriverPage = 'dashboard' | 'history' | 'upcoming';
type ActiveRide = NearbyRequest & {
  pickupPoint: MapPoint | null;
  destinationPoint: MapPoint | null;
};
type DriverRideHistory = {
  request_id: string;
  pickup_address: string;
  destination_address: string;
  vehicle: Vehicle;
  offered_fare: number;
  cash_collected: boolean;
  completed_at: string;
};
type DriverPaymentMethod = {
  id: string;
  name: string;
  is_cash: boolean;
};
type DriverDashboard = {
  profile: { display_name: string; email: string };
  application: {
    full_name: string;
    vehicle_type: Vehicle;
    vehicle_make: string;
    vehicle_model: string;
    vehicle_year: number;
    status: DriverApplicationStatus;
    review_note: string;
  } | null;
  summary: {
    completed_rides: number;
    cash_collected: number;
    cash_not_confirmed: number;
  };
  recent_rides: DriverRideHistory[];
  payment_method: 'cash';
  payment_methods: DriverPaymentMethod[];
  selected_payment_method_ids: string[];
};

const VEHICLES: Vehicle[] = ['Bike', 'Rickshaw', 'Car', 'Premium'];
const COLORS = {
  ink: '#12273A',
  muted: '#63798A',
  green: '#0B786F',
  lime: '#D9F5EA',
  paper: '#F1F6F5',
  line: '#DCE8E5',
  white: '#FFFFFF',
  red: '#C34242',
  orange: '#E79A54',
};
const APPLICATION_STATUSES: DriverApplicationStatus[] = [
  'pending',
  'approved',
  'needs_changes',
  'rejected',
];

function isDriverApplication(value: unknown): value is DriverApplicationSummary {
  if (typeof value !== 'object' || value === null) return false;
  const application = value as Record<string, unknown>;
  return typeof application.application_id === 'string'
    && typeof application.full_name === 'string'
    && typeof application.vehicle_type === 'string'
    && typeof application.vehicle_make === 'string'
    && typeof application.vehicle_model === 'string'
    && typeof application.vehicle_year === 'number'
    && typeof application.review_note === 'string'
    && APPLICATION_STATUSES.includes(application.status as DriverApplicationStatus);
}

function isNearbyRequest(value: unknown): value is NearbyRequest {
  if (typeof value !== 'object' || value === null) return false;
  const request = value as Record<string, unknown>;
  return typeof request.request_id === 'string'
    && typeof request.rider_name === 'string'
    && typeof request.pickup_address === 'string'
    && typeof request.destination_address === 'string'
    && VEHICLES.includes(request.vehicle as Vehicle)
    && typeof request.offered_fare === 'number'
    && Number.isFinite(request.offered_fare)
    && (request.distance_m === null
      || (typeof request.distance_m === 'number' && Number.isFinite(request.distance_m)))
    && typeof request.created_at === 'string'
    && typeof request.has_other_pending_offer === 'boolean'
    && (request.my_offer_status === null
      || request.my_offer_status === 'pending'
      || request.my_offer_status === 'rejected')
    && (request.my_offer_fare === null
      || (typeof request.my_offer_fare === 'number' && Number.isFinite(request.my_offer_fare)));
}

function finiteNumber(value: unknown): value is number | string {
  return (typeof value === 'number' || typeof value === 'string')
    && Number.isFinite(Number(value));
}

function formatPkr(amount: number) {
  return `PKR ${Math.round(amount).toLocaleString()}`;
}

function formatDistance(distance: number | null) {
  if (distance === null) return 'Distance unavailable';
  return distance < 1000
    ? `${Math.round(distance)} m away`
    : `${(distance / 1000).toFixed(1)} km away`;
}

function dashboardNumber(value: number | string | undefined) {
  return Number(value ?? 0);
}

function completedToday(completedAt: string, now = new Date()) {
  const completedDate = new Date(completedAt);
  return Number.isFinite(completedDate.getTime())
    && completedDate.toDateString() === now.toDateString();
}

function isDriverDashboard(value: unknown): value is DriverDashboard {
  if (typeof value !== 'object' || value === null) return false;
  const dashboard = value as Record<string, unknown>;
  if (typeof dashboard.profile !== 'object' || dashboard.profile === null
    || typeof dashboard.summary !== 'object' || dashboard.summary === null
    || !Array.isArray(dashboard.recent_rides)
    || !Array.isArray(dashboard.payment_methods)
    || !Array.isArray(dashboard.selected_payment_method_ids)
    || dashboard.payment_method !== 'cash') return false;
  const paymentMethods = dashboard.payment_methods;
  const selectedPaymentMethodIds = dashboard.selected_payment_method_ids;

  const profile = dashboard.profile as Record<string, unknown>;
  const summary = dashboard.summary as Record<string, unknown>;
  const application = dashboard.application;
  const validApplication = application === null
    || (typeof application === 'object'
      && typeof (application as Record<string, unknown>).full_name === 'string'
      && VEHICLES.includes((application as Record<string, unknown>).vehicle_type as Vehicle)
      && typeof (application as Record<string, unknown>).vehicle_make === 'string'
      && typeof (application as Record<string, unknown>).vehicle_model === 'string'
      && typeof (application as Record<string, unknown>).vehicle_year === 'number'
      && APPLICATION_STATUSES.includes(
        (application as Record<string, unknown>).status as DriverApplicationStatus,
      )
      && typeof (application as Record<string, unknown>).review_note === 'string');

  return typeof profile.display_name === 'string'
    && typeof profile.email === 'string'
    && validApplication
    && finiteNumber(summary.completed_rides)
    && finiteNumber(summary.cash_collected)
    && finiteNumber(summary.cash_not_confirmed)
    && paymentMethods.every((method: unknown) =>
      typeof method === 'object'
        && method !== null
        && typeof (method as Record<string, unknown>).id === 'string'
        && typeof (method as Record<string, unknown>).name === 'string'
        && typeof (method as Record<string, unknown>).is_cash === 'boolean')
    && selectedPaymentMethodIds.every((id: unknown) => typeof id === 'string')
    && selectedPaymentMethodIds.every((id: string) =>
      paymentMethods.some((method: unknown) =>
        typeof method === 'object'
          && method !== null
          && (method as Record<string, unknown>).id === id))
    && dashboard.recent_rides.every((ride: unknown) => {
      if (typeof ride !== 'object' || ride === null) return false;
      const item = ride as Record<string, unknown>;
      return typeof item.request_id === 'string'
        && typeof item.pickup_address === 'string'
        && typeof item.destination_address === 'string'
        && VEHICLES.includes(item.vehicle as Vehicle)
        && typeof item.offered_fare === 'number'
        && Number.isFinite(item.offered_fare)
        && typeof item.cash_collected === 'boolean'
        && typeof item.completed_at === 'string';
    });
}

export default function DriverScreen() {
  const { configured, loading: authLoading, session } = useAuth();
  const { language } = useLanguage();
  const { notify, confirm } = useInAppNotice();
  const [displayName, setDisplayName] = useState('');
  const [vehicle, setVehicle] = useState<Vehicle>('Car');
  const [isOnline, setIsOnline] = useState(false);
  const [availabilityLoading, setAvailabilityLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [requests, setRequests] = useState<NearbyRequest[]>([]);
  const [requestsForUser, setRequestsForUser] = useState<string | null>(null);
  const [offerAmounts, setOfferAmounts] = useState<Record<string, string>>({});
  const [sendingOfferId, setSendingOfferId] = useState<string | null>(null);
  const [activeRide, setActiveRide] = useState<ActiveRide | null>(null);
  const [activeRideLoaded, setActiveRideLoaded] = useState(false);
  const [pickupMapError, setPickupMapError] = useState('');
  const [pickupRoute, setPickupRoute] = useState<{
    requestId: string;
    route: RideRouteOption;
  } | null>(null);
  const [pickupRouteError, setPickupRouteError] = useState<{
    requestId: string;
    message: string;
  } | null>(null);
  const [requestError, setRequestError] = useState('');
  const [requestPopupOpen, setRequestPopupOpen] = useState(true);
  const [application, setApplication] = useState<DriverApplicationSummary | null>(null);
  const [applicationLoading, setApplicationLoading] = useState(true);
  const [applicationError, setApplicationError] = useState('');
  const [dashboard, setDashboard] = useState<DriverDashboard | null>(null);
  const [dashboardError, setDashboardError] = useState('');
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [paymentMethodsExpanded, setPaymentMethodsExpanded] = useState(false);
  const [selectedPaymentMethodIds, setSelectedPaymentMethodIds] = useState<string[]>([]);
  const [savingPaymentMethods, setSavingPaymentMethods] = useState(false);
  const [paymentMethodsError, setPaymentMethodsError] = useState('');
  const [paymentMethodsNotice, setPaymentMethodsNotice] = useState('');
  const [driverPage, setDriverPage] = useState<DriverPage>('dashboard');
  const [rideChatVisible, setRideChatVisible] = useState(false);
  const [lastPoint, setLastPoint] = useState<MapPoint | null>(null);
  const watch = useRef<Location.LocationSubscription | null>(null);
  const activeRideWatch = useRef<Location.LocationSubscription | null>(null);
  const refreshActiveRide = useRef<(() => void) | null>(null);
  const activeRideId = useRef<string | null>(null);
  const pickupRouteRideId = useRef<string | null>(null);
  const pickupRouteRequestedRideId = useRef<string | null>(null);
  const mounted = useRef(true);
  const applicationLoadVersion = useRef(0);
  const availabilityRestoreUser = useRef<string | null>(null);
  const requestPopupUserId = useRef<string | null>(null);
  const knownRequestIds = useRef(new Set<string>());
  const showMessage = useCallback((title: string, message: string) => {
    notify({ title, message });
  }, [notify]);

  const refreshDashboard = useCallback(async () => {
    if (!session) {
      setDashboard(null);
      setSelectedPaymentMethodIds([]);
      setPaymentMethodsExpanded(false);
      setDashboardLoading(false);
      return;
    }

    setDashboardError('');
    try {
      const result: unknown = await apiRequest('/driver/dashboard');
      if (!isDriverDashboard(result)) {
        throw new Error('The server returned invalid driver dashboard data.');
      }
      setDashboard(result);
      const selectedMethodIds = result.selected_payment_method_ids.length
        ? result.selected_payment_method_ids
        : result.payment_methods.filter((method) => method.is_cash).map((method) => method.id);
      setSelectedPaymentMethodIds(selectedMethodIds);
      setDisplayName(result.application?.full_name || result.profile.display_name);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Could not load driver account details.';
      setDashboardError(message === 'Not found.'
        ? 'The API serving this site is missing the driver dashboard route. Update the VPS API from the latest GitHub main branch and restart sawaari-api.'
        : message);
    } finally {
      setDashboardLoading(false);
    }
  }, [session]);

  const togglePaymentMethod = (methodId: string) => {
    setSelectedPaymentMethodIds((current) => current.includes(methodId)
      ? current.filter((id) => id !== methodId)
      : [...current, methodId]);
    setPaymentMethodsError('');
    setPaymentMethodsNotice('');
  };

  const savePaymentMethods = async () => {
    if (!selectedPaymentMethodIds.length) {
      setPaymentMethodsError('Select at least one payment method.');
      return;
    }
    setSavingPaymentMethods(true);
    setPaymentMethodsError('');
    setPaymentMethodsNotice('');
    try {
      const result = await apiRequest<{ selected_payment_method_ids: string[] }>(
        '/driver/payment-methods',
        {
          method: 'POST',
          body: JSON.stringify({ method_ids: selectedPaymentMethodIds }),
        },
      );
      if (!Array.isArray(result.selected_payment_method_ids)
        || !result.selected_payment_method_ids.every((id) => typeof id === 'string')) {
        throw new Error('The server returned invalid saved payment methods.');
      }
      setSelectedPaymentMethodIds(result.selected_payment_method_ids);
      setDashboard((current) => current
        ? { ...current, selected_payment_method_ids: result.selected_payment_method_ids }
        : current);
      setPaymentMethodsNotice('Your accepted payment methods have been saved.');
    } catch (saveError: unknown) {
      setPaymentMethodsError(saveError instanceof Error
        ? saveError.message
        : 'Could not save your payment methods.');
    } finally {
      setSavingPaymentMethods(false);
    }
  };

  const refreshApplication = useCallback(async () => {
    const loadVersion = ++applicationLoadVersion.current;
    if (!session) {
      setApplication(null);
      setApplicationLoading(false);
      return;
    }

    setApplicationError('');
    try {
      const { application: result } = await apiRequest<{ application: unknown }>('/driver/application');
      if (result !== null && !isDriverApplication(result)) {
        throw new Error('The server returned an invalid driver application.');
      }
      if (applicationLoadVersion.current !== loadVersion) return;
      setApplication(result as DriverApplicationSummary | null);
      if (result && isDriverApplication(result) && result.status === 'approved'
        && VEHICLES.includes(result.vehicle_type as Vehicle)) {
        setVehicle(result.vehicle_type as Vehicle);
      }
    } catch (loadError: unknown) {
      if (applicationLoadVersion.current !== loadVersion) return;
      setApplicationError(`Could not load driver verification. ${
        loadError instanceof Error ? loadError.message : 'Please try again.'
      }`);
    } finally {
      if (applicationLoadVersion.current === loadVersion) setApplicationLoading(false);
    }
  }, [session]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      watch.current?.remove();
      watch.current = null;
      activeRideWatch.current?.remove();
      activeRideWatch.current = null;
    };
  }, []);

  useEffect(() => {
    void Promise.resolve().then(refreshApplication);
    return () => {
      applicationLoadVersion.current += 1;
    };
  }, [refreshApplication]);

  useEffect(() => {
    void Promise.resolve().then(refreshDashboard);
  }, [refreshDashboard]);

  useEffect(() => {
    if (!session || application?.status !== 'approved') {
      requestPopupUserId.current = null;
      knownRequestIds.current.clear();
      return undefined;
    }
    let active = true;
    const userId = session.user.id;
    const fetchRequests = async () => {
      try {
        const data = await apiRequest<unknown>('/driver/requests');
        if (!active) return;
        if (!Array.isArray(data) || !data.every(isNearbyRequest)) {
          throw new Error('The server returned an invalid open request list.');
        }
        if (requestPopupUserId.current !== userId) {
          requestPopupUserId.current = userId;
          knownRequestIds.current.clear();
          setRequestPopupOpen(true);
        }
        if (data.some((request) => !knownRequestIds.current.has(request.request_id))) {
          setRequestPopupOpen(true);
        }
        knownRequestIds.current = new Set(data.map((request) => request.request_id));
        setRequests(data);
        setRequestsForUser(userId);
        setRequestError('');
      } catch (error: unknown) {
        if (active) {
          setRequestError(error instanceof Error ? error.message : 'Could not load open ride requests.');
          setRequestsForUser(userId);
        }
      }
    };

    void fetchRequests();
    const timer = setInterval(() => void fetchRequests(), 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [application?.status, session]);

  useEffect(() => {
    if (!session) return undefined;
    let active = true;
    const fetchActiveRide = () => apiRequest<{ ride: unknown }>('/driver/active-ride')
      .then(({ ride }) => {
        if (!active) return;
        if (ride) {
          if (!isNearbyRequest(ride)) {
            setRequestError('The server returned an invalid active ride.');
            return;
          }
          const nextRide: ActiveRide = {
            ...ride,
            pickupPoint: parsePickupPoint(ride),
            destinationPoint: parseDestinationPoint(ride),
          };
          setActiveRide((current) => current?.request_id === ride.request_id
            ? { ...current, ...nextRide }
            : nextRide);
          setPickupMapError(nextRide.pickupPoint
            ? ''
            : 'The server did not provide the rider’s exact pickup coordinates. Update the VPS API to show the pickup map.');
          setIsOnline(false);
          watch.current?.remove();
          watch.current = null;
        } else {
          setActiveRide(null);
          setPickupMapError('');
        }
      })
      .catch((error: unknown) => {
        if (active) setRequestError(error instanceof Error ? error.message : 'Could not load your active ride.');
      })
      .finally(() => {
        if (active) setActiveRideLoaded(true);
      });
    refreshActiveRide.current = fetchActiveRide;
    void fetchActiveRide();
    const timer = setInterval(() => void fetchActiveRide(), 10000);
    return () => {
      active = false;
      if (refreshActiveRide.current === fetchActiveRide) refreshActiveRide.current = null;
      clearInterval(timer);
    };
  }, [session]);

  const activeRideRequestId = activeRide?.request_id ?? null;
  const activePickupLatitude = activeRide?.pickupPoint?.latitude;
  const activePickupLongitude = activeRide?.pickupPoint?.longitude;

  useEffect(() => {
    activeRideId.current = activeRideRequestId;
    if (!activeRideRequestId) {
      pickupRouteRideId.current = null;
      pickupRouteRequestedRideId.current = null;
      return;
    }

    if (pickupRouteRideId.current !== activeRideRequestId) {
      pickupRouteRideId.current = activeRideRequestId;
      pickupRouteRequestedRideId.current = null;
    }
    if (activePickupLatitude === undefined || activePickupLongitude === undefined || !lastPoint
      || pickupRouteRequestedRideId.current === activeRideRequestId) return;

    const requestId = activeRideRequestId;
    pickupRouteRequestedRideId.current = requestId;
    void getGoogleRoutes(
      lastPoint,
      { latitude: activePickupLatitude, longitude: activePickupLongitude },
      'DRIVING',
      new AbortController().signal,
    )
      .then((routes) => {
        if (activeRideId.current !== requestId) return;
        if (routes.length === 0) {
          setPickupRouteError({
            requestId,
            message: 'A driving route could not be found. The map still marks the exact pickup point.',
          });
          return;
        }
        const route = routes[0];
        if (route) setPickupRoute({ requestId, route });
      })
      .catch((error: unknown) => {
        if (activeRideId.current === requestId) {
          setPickupRouteError({
            requestId,
            message: error instanceof Error
              ? `Route unavailable: ${error.message}`
              : 'Route unavailable. The map still marks the exact pickup point.',
          });
        }
      });
  }, [
    activePickupLatitude,
    activePickupLongitude,
    activeRideRequestId,
    lastPoint,
  ]);

  useEffect(() => {
    if (!session || !activeRide) return undefined;
    let active = true;
    let subscription: Location.LocationSubscription | null = null;

    const sendLocation = async (point: MapPoint) => {
      await apiRequest('/driver/location', {
        method: 'POST',
        body: JSON.stringify({
          request_id: activeRide.request_id,
          latitude: point.latitude,
          longitude: point.longitude,
        }),
      });
    };

    const startTracking = async () => {
      try {
        let permission = await Location.getForegroundPermissionsAsync();
        if (!permission.granted) {
          permission = await Location.requestForegroundPermissionsAsync();
        }
        if (!permission.granted) {
          throw new Error('Allow location access to share your live position with the rider.');
        }

        const current = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        const point = {
          latitude: current.coords.latitude,
          longitude: current.coords.longitude,
        };
        if (!active) return;
        await sendLocation(point);
        if (!active) return;
        setLastPoint(point);

        subscription = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 5000,
            distanceInterval: 10,
          },
          (position) => {
            const nextPoint = {
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
            };
            setLastPoint(nextPoint);
            void sendLocation(nextPoint).catch((error: unknown) => {
              if (active) {
                setRequestError(error instanceof Error
                  ? `Live location update failed: ${error.message}`
                  : 'Live location update failed.');
              }
            });
          },
        );
        if (active) activeRideWatch.current = subscription;
        else subscription.remove();
      } catch (error: unknown) {
        if (active) {
          setRequestError(error instanceof Error
            ? `Live location is unavailable: ${error.message}`
            : 'Live location is unavailable.');
        }
      }
    };

    void startTracking();
    return () => {
      active = false;
      subscription?.remove();
      if (activeRideWatch.current === subscription) activeRideWatch.current = null;
    };
  }, [activeRide, session]);

  useEffect(() => {
    if (!session || application?.status !== 'pending') return undefined;
    const timer = setInterval(() => void refreshApplication(), 10000);
    return () => clearInterval(timer);
  }, [application?.status, refreshApplication, session]);

  const setPresence = useCallback(async (
    online: boolean,
    point: MapPoint,
    nextVehicle = vehicle,
  ) => {
    await apiRequest('/driver/presence', {
      method: 'POST',
      body: JSON.stringify({
        display_name: displayName.trim(),
        vehicle: nextVehicle,
        is_online: online,
        latitude: point.latitude,
        longitude: point.longitude,
      }),
    });
  }, [displayName, vehicle]);

  const startOnline = useCallback(async (nextVehicle = vehicle) => {
    if (displayName.trim().length < 2) {
      throw new Error('Enter your name before going online.');
    }
    let permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) {
      throw new Error('Allow location access to receive nearby ride requests.');
    }
    const current = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    const point = { latitude: current.coords.latitude, longitude: current.coords.longitude };
    const subscription = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: 15000,
        distanceInterval: 40,
      },
      (position) => {
        const nextPoint = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        setLastPoint(nextPoint);
        void setPresence(true, nextPoint, nextVehicle).catch((error: unknown) => {
          if (mounted.current) {
            setRequestError(error instanceof Error
              ? `Could not refresh your driver location: ${error.message}`
              : 'Could not refresh your driver location.');
          }
        });
      },
    );
    try {
      await setPresence(true, point, nextVehicle);
    } catch (error: unknown) {
      subscription.remove();
      throw error;
    }
    watch.current?.remove();
    watch.current = subscription;
    setLastPoint(point);
    setIsOnline(true);
    setAvailabilityLoading(false);
  }, [displayName, setPresence, vehicle]);

  const toggleOnline = async () => {
    if (!session) return;
    if (!isOnline && application?.status !== 'approved') {
      showMessage(
        'Driver approval required',
        'Submit your documents and wait for approval before going online.',
      );
      return;
    }
    setBusy(true);
    setRequestError('');
    try {
      if (isOnline) {
        const point = lastPoint;
        if (!point) throw new Error('Your live location is unavailable. Try going offline again.');
        await setPresence(false, point);
        watch.current?.remove();
        watch.current = null;
        setIsOnline(false);
        return;
      }

      await startOnline();
    } catch (error: unknown) {
      watch.current?.remove();
      watch.current = null;
      showMessage(
        'Could not change driver availability',
        error instanceof Error ? error.message : 'Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!session || application?.status !== 'approved' || !activeRideLoaded || dashboardLoading) return;
    const userId = session.user.id;
    if (availabilityRestoreUser.current === userId) return;
    availabilityRestoreUser.current = userId;
    let active = true;

    const restoreAvailability = async () => {
      try {
        const presence = await apiRequest<unknown>('/driver/presence');
        if (typeof presence !== 'object' || presence === null) {
          throw new Error('The server returned invalid driver availability.');
        }
        const value = presence as Record<string, unknown>;
        if (typeof value.is_online !== 'boolean'
          || typeof value.vehicle !== 'string'
          || (value.latitude !== null && typeof value.latitude !== 'number')
          || (value.longitude !== null && typeof value.longitude !== 'number')) {
          throw new Error('The server returned invalid driver availability.');
        }
        if (!active) return;
        if (typeof value.latitude === 'number' && Number.isFinite(value.latitude)
          && typeof value.longitude === 'number' && Number.isFinite(value.longitude)) {
          setLastPoint({ latitude: value.latitude, longitude: value.longitude });
        }
        if (!value.is_online || activeRide) {
          setIsOnline(false);
          return;
        }
        setIsOnline(true);
        if (VEHICLES.includes(value.vehicle as Vehicle)) setVehicle(value.vehicle as Vehicle);
        await startOnline(value.vehicle as Vehicle);
      } catch (error: unknown) {
        if (active) {
          setRequestError(error instanceof Error
            ? `Could not restore online availability: ${error.message}`
            : 'Could not restore online availability.');
        }
      } finally {
        if (active) setAvailabilityLoading(false);
      }
    };

    void restoreAvailability();
    return () => {
      active = false;
    };
  }, [activeRide, activeRideLoaded, application?.status, dashboardLoading, session, startOnline]);

  const sendFareOffer = async (request: NearbyRequest) => {
    const amount = Number(offerAmounts[request.request_id]
      ?? request.my_offer_fare
      ?? request.offered_fare);
    if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) {
      showMessage('Invalid fare offer', 'Enter a whole amount between PKR 1 and PKR 1,000,000.');
      return;
    }

    setSendingOfferId(request.request_id);
    try {
      await apiRequest('/driver/offer', {
        method: 'POST',
        body: JSON.stringify({ request_id: request.request_id, offered_fare: amount }),
      });
      setOfferAmounts((current) => ({ ...current, [request.request_id]: String(amount) }));
      setRequests((current) => current.map((item) => item.request_id === request.request_id
        ? { ...item, my_offer_status: 'pending', my_offer_fare: amount }
        : item));
      showMessage('Fare offer sent', 'The rider can now accept or reject your fare in the app.');
    } catch (error: unknown) {
      showMessage('Could not send fare offer', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSendingOfferId(null);
    }
  };

  const respondToRideRequest = useCallback(async (
    request: NearbyRequest,
    action: 'accept' | 'reject',
  ) => {
    setSendingOfferId(request.request_id);
    try {
      await apiRequest('/driver/request-response', {
        method: 'POST',
        body: JSON.stringify({ request_id: request.request_id, action }),
      });
      if (action === 'accept') {
        watch.current?.remove();
        watch.current = null;
        setIsOnline(false);
        setActiveRide({ ...request, pickupPoint: null, destinationPoint: null });
        setPickupMapError('');
        refreshActiveRide.current?.();
        setRequests([]);
        showMessage('Ride accepted', `You accepted the rider's fare of ${formatPkr(request.offered_fare)}.`);
        return;
      }

      setRequests((current) => current.filter((item) => item.request_id !== request.request_id));
      setOfferAmounts((current) => {
        const next = { ...current };
        delete next[request.request_id];
        return next;
      });
      showMessage('Ride request rejected', 'This request was removed from your list. Other drivers can still respond.');
    } catch (error: unknown) {
      showMessage(
        action === 'accept'
          ? 'Could not accept this fare'
          : 'Could not reject this request',
        error instanceof Error ? error.message : 'Please try again.',
      );
    } finally {
      setSendingOfferId(null);
    }
  }, [showMessage]);

  const completeRide = async () => {
    if (!activeRide) return;
    const cashReceived = await confirm({
      title: 'Confirm cash payment',
      message: `Mark this ride complete and record ${formatPkr(activeRide.offered_fare)} as cash received from the rider?`,
      cancelLabel: 'Not yet',
      confirmLabel: 'Cash received',
    });
    if (!cashReceived) return;
    setBusy(true);
    try {
      await apiRequest('/driver/complete', {
        method: 'POST',
        body: JSON.stringify({ request_id: activeRide.request_id, cash_collected: true }),
      });
      setActiveRide(null);
      await refreshDashboard();
      showMessage('Ride completed', 'This ride was marked complete.');
    } catch (error: unknown) {
      showMessage(
        'Could not complete the ride',
        error instanceof Error ? error.message : 'Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  if (!configured) {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Text style={styles.eyebrow}>DRIVER MODE</Text>
        <Text style={styles.title}>Drive with Sawaari</Text>
        <Text style={styles.subtitle}>
          Driver accounts, live availability, nearby requests, and ride acceptance connect through Sawaari’s VPS service.
        </Text>
        <View style={styles.notice}>
          <Ionicons name="cloud-offline-outline" size={20} color={COLORS.orange} />
          <Text style={styles.noticeText}>
            VPS backend is not responding. Check that the Sawaari API and database are running on the server.
          </Text>
        </View>
        <AccountPanel />
      </ScrollView>
    );
  }

  if (authLoading) {
    return <ActivityIndicator color={COLORS.green} style={styles.loader} />;
  }

  if (!session) {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Text style={styles.eyebrow}>DRIVER MODE</Text>
        <Text style={styles.title}>Sign in to drive</Text>
        <Text style={styles.subtitle}>One Sawaari account works for both rides and driving.</Text>
        <AccountPanel />
      </ScrollView>
    );
  }

  if (applicationLoading) {
    return <ActivityIndicator color={COLORS.green} style={styles.loader} />;
  }

  if (applicationError) {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Text style={styles.eyebrow}>DRIVER MODE</Text>
        <Text style={styles.title}>Driver verification setup</Text>
        <Text style={styles.error}>{applicationError}</Text>
        <Pressable onPress={() => void refreshApplication()} style={styles.acceptButton}>
          <Text style={styles.acceptText}>Try again</Text>
        </Pressable>
      </ScrollView>
    );
  }

  if (application?.status !== 'approved') {
    return (
      <ScrollView contentContainerStyle={styles.screen}>
        <Text style={styles.eyebrow}>DRIVER MODE</Text>
        <Text style={styles.title}>Driver verification</Text>
        <Text style={styles.subtitle}>
          Submit your vehicle details and documents. You can request rides after a reviewer approves them.
        </Text>
        <DriverVerification
          application={application}
          onSubmitted={() => void refreshApplication()}
        />
      </ScrollView>
    );
  }

  const requestsLoading = requestsForUser !== session?.user.id;
  const currentRequests = requestsForUser === session?.user.id ? requests : [];
  const canRespondToRequest = (request: NearbyRequest) => (
    isOnline
      && !activeRide
      && !request.has_other_pending_offer
      && request.vehicle === vehicle
      && request.distance_m !== null
      && request.distance_m <= 10000
  );
  const requestAvailability = (request: NearbyRequest) => {
    if (request.has_other_pending_offer) return 'Another driver has an offer pending with the rider.';
    if (request.vehicle !== vehicle) return `Requires a ${request.vehicle}; your approved vehicle is ${vehicle}.`;
    if (activeRide) return 'Finish your active ride before responding.';
    if (!isOnline) return 'Go online with location enabled to respond.';
    if (request.distance_m === null) return 'Your live location is unavailable.';
    if (request.distance_m > 10000) return 'Outside the 10 km response area.';
    if (request.my_offer_status === 'pending') return 'Your fare offer is pending; you can update it.';
    return 'Available to respond';
  };
  const visibleRequests = currentRequests;
  const todayRides = (dashboard?.recent_rides ?? []).filter((ride) => (
    completedToday(ride.completed_at)
  ));
  const recentHistoryRides = (dashboard?.recent_rides ?? []).filter((ride) => (
    !completedToday(ride.completed_at)
  ));
  const todayFares = todayRides.reduce((total, ride) => total + ride.offered_fare, 0);

  return (
    <View style={styles.screenRoot}>
    <ScrollView contentContainerStyle={styles.screen}>
        <View style={styles.driverTabs}>
          {([
            ['dashboard', 'Dashboard'],
            ['history', 'Ride history'],
            ['upcoming', 'Upcoming rides'],
          ] as const).map(([page, label]) => (
            <Pressable
              key={page}
              accessibilityRole="tab"
              accessibilityState={{ selected: driverPage === page }}
              onPress={() => setDriverPage(page)}
              style={[styles.driverTab, driverPage === page && styles.driverTabSelected]}
            >
              <Text style={[styles.driverTabText, driverPage === page && styles.driverTabTextSelected]}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
        {driverPage === 'dashboard' ? (
        <>
      {dashboardLoading ? <ActivityIndicator color={COLORS.green} /> : null}
      {dashboardError ? (
        <View style={styles.error}>
          <Text style={styles.errorText}>{dashboardError}</Text>
          <Pressable onPress={() => void refreshDashboard()}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}
      {dashboard ? (
        <>
          <View style={styles.card}>
            <View style={styles.sectionHeading}>
              <View style={styles.sectionIcon}>
                <Ionicons name="person-outline" size={18} color={COLORS.green} />
              </View>
              <View style={styles.sectionHeadingCopy}>
                <Text style={styles.cardTitle}>Driver account</Text>
                <Text style={styles.cardSubtitle}>{dashboard.profile.email}</Text>
              </View>
              <View style={styles.verifiedBadge}>
                <Ionicons name="checkmark-circle" size={14} color={COLORS.green} />
                <Text style={styles.verifiedText}>Approved</Text>
              </View>
            </View>
            <View style={styles.infoDivider} />
            <Text style={styles.accountName}>
              {dashboard.application?.full_name || dashboard.profile.display_name || 'Driver'}
            </Text>
            {dashboard.application ? (
              <Text style={styles.vehicleInfo}>
                {dashboard.application.vehicle_year} {dashboard.application.vehicle_make}{' '}
                {dashboard.application.vehicle_model} · {dashboard.application.vehicle_type}
              </Text>
            ) : null}
            <Text style={styles.smallNote}>Identity and vehicle documents are verified by Sawaari admin.</Text>
          </View>

          <View style={styles.earningsCard}>
            <View style={styles.sectionHeading}>
              <View style={styles.sectionIconLight}>
                <Ionicons name="wallet-outline" size={18} color={COLORS.white} />
              </View>
              <View style={styles.sectionHeadingCopy}>
                <Text style={styles.earningsLabel}>CASH COLLECTED</Text>
                <Text style={styles.earningsAmount}>
                  {formatPkr(dashboardNumber(dashboard.summary.cash_collected))}
                </Text>
              </View>
            </View>
            <View style={styles.earningsStats}>
              <View style={styles.earningsStat}>
                <Text style={styles.earningsStatValue}>
                  {dashboardNumber(dashboard.summary.completed_rides).toLocaleString()}
                </Text>
                <Text style={styles.earningsStatLabel}>completed rides</Text>
              </View>
              <View style={styles.earningsStatDivider} />
              <View style={styles.earningsStat}>
                <Text style={styles.earningsStatValue}>
                  {formatPkr(dashboardNumber(dashboard.summary.cash_not_confirmed))}
                </Text>
                <Text style={styles.earningsStatLabel}>cash not confirmed</Text>
              </View>
            </View>
          </View>

          <View style={styles.paymentCard}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: paymentMethodsExpanded }}
              onPress={() => setPaymentMethodsExpanded((expanded) => !expanded)}
              style={styles.paymentCardHeader}
            >
              <View style={styles.sectionIcon}>
                <Ionicons name="cash-outline" size={18} color={COLORS.green} />
              </View>
              <View style={styles.sectionHeadingCopy}>
                <Text style={styles.cardTitle}>Payment method</Text>
                <Text style={styles.cardSubtitle}>
                  {dashboard.payment_methods
                    .filter((method) => selectedPaymentMethodIds.includes(method.id))
                    .map((method) => method.name)
                    .join(', ') || 'Choose payment methods'}
                </Text>
              </View>
              <Ionicons
                name={paymentMethodsExpanded ? 'chevron-up' : 'chevron-down'}
                size={18}
                color={COLORS.green}
              />
            </Pressable>
            {paymentMethodsExpanded ? (
              <View style={styles.paymentOptions}>
                <Text style={styles.smallNote}>
                  Select the payment methods you accept. Payment processing is not connected in the app.
                </Text>
                {dashboard.payment_methods.map((method) => {
                  const selected = selectedPaymentMethodIds.includes(method.id);
                  return (
                    <Pressable
                      key={method.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected, disabled: savingPaymentMethods }}
                      disabled={savingPaymentMethods}
                      onPress={() => togglePaymentMethod(method.id)}
                      style={styles.paymentOption}
                    >
                      <Ionicons
                        name={selected ? 'checkbox' : 'square-outline'}
                        size={19}
                        color={selected ? COLORS.green : COLORS.muted}
                      />
                      <Text style={styles.paymentOptionText}>{method.name}</Text>
                    </Pressable>
                  );
                })}
                {paymentMethodsError ? <Text style={styles.errorText}>{paymentMethodsError}</Text> : null}
                {paymentMethodsNotice ? <Text style={styles.paymentMethodsNotice}>{paymentMethodsNotice}</Text> : null}
                <Pressable
                  accessibilityRole="button"
                  disabled={savingPaymentMethods || !selectedPaymentMethodIds.length}
                  onPress={() => void savePaymentMethods()}
                  style={[
                    styles.savePaymentMethodsButton,
                    (savingPaymentMethods || !selectedPaymentMethodIds.length) && styles.disabledPaymentMethodsButton,
                  ]}
                >
                  {savingPaymentMethods
                    ? <ActivityIndicator color={COLORS.white} />
                    : <Text style={styles.savePaymentMethodsText}>Save payment methods</Text>}
                </Pressable>
              </View>
            ) : null}
          </View>
        </>
      ) : null}
      {activeRide ? (
        <View style={styles.requestCard}>
          <Text style={styles.activeLabel}>ACTIVE RIDE</Text>
          <Text style={styles.requestFare}>PKR {activeRide.offered_fare}</Text>
          <Text style={styles.riderName}>Rider · {activeRide.rider_name || 'Sawaari rider'}</Text>
          <View style={styles.pickupMapCard}>
            <Text style={styles.pickupMapTitle}>Pickup and rider destination</Text>
            <Text style={styles.routeText}>{activeRide.pickup_address}</Text>
            {activeRide.pickupPoint ? (
              <View style={styles.pickupMap}>
                <RideMap
                  region={getDriverRideRegion(
                    lastPoint,
                    activeRide.pickupPoint,
                    activeRide.destinationPoint,
                  )}
                  pickup={activeRide.pickupPoint}
                  destination={activeRide.destinationPoint}
                  locationGranted={Boolean(lastPoint)}
                  onRegionChange={() => undefined}
                  routeOptions={pickupRoute?.requestId === activeRide.request_id
                    ? [pickupRoute.route] : []}
                  acceptedDriverLocation={lastPoint}
                  acceptedDriverVehicle={activeRide.vehicle}
                  acceptedDriverTitle="Your location"
                  acceptedDriverDescription="Your current driver location"
                  followAcceptedDriver={false}
                />
              </View>
            ) : (
              <View style={styles.pickupMapPlaceholder}>
                {pickupMapError
                  ? <Text style={styles.pickupMapError}>{pickupMapError}</Text>
                  : (
                    <>
                      <ActivityIndicator color={COLORS.green} />
                      <Text style={styles.cardSubtitle}>Loading the rider’s exact pickup point…</Text>
                    </>
                  )}
              </View>
            )}
            {activeRide.pickupPoint && !activeRide.destinationPoint ? (
              <Text style={styles.pickupMapError}>
                The rider’s destination coordinates are unavailable. Update the VPS API to show the drop-off pin.
              </Text>
            ) : null}
            {pickupRouteError?.requestId === activeRide.request_id
              ? <Text style={styles.pickupMapError}>{pickupRouteError.message}</Text> : null}
          </View>
          <Text style={styles.routeText}>Pickup: {activeRide.pickup_address}</Text>
          <Text style={styles.routeText}>Drop-off: {activeRide.destination_address}</Text>
          <Text style={styles.routeText}>{activeRide.vehicle}</Text>
          <Text style={styles.paymentHint}>
            Payment: cash · Confirm only after the rider has paid the agreed fare.
          </Text>
          <Text style={styles.locationSharingNote}>
            Live location is shared with this rider while the app is open and location is enabled.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setRideChatVisible(true)}
            style={styles.rideChatButton}
          >
            <Ionicons name="chatbubble-ellipses-outline" size={17} color={COLORS.white} />
            <Text style={styles.rideChatButtonText}>Chat with rider</Text>
          </Pressable>
          <Pressable disabled={busy} onPress={() => void completeRide()} style={styles.acceptButton}>
            {busy ? <ActivityIndicator color={COLORS.green} /> : (
              <Text style={styles.acceptText}>Confirm cash received & complete ride</Text>
            )}
          </Pressable>
        </View>
      ) : null}
      <View style={styles.card}>
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: isOnline, disabled: busy || availabilityLoading }}
          disabled={busy || availabilityLoading || Boolean(activeRide)}
          onPress={() => void toggleOnline()}
          style={[styles.onlineButton, isOnline && styles.offlineButton]}
        >
          {busy || availabilityLoading ? <ActivityIndicator color={COLORS.white} /> : (
            <>
              <Ionicons name={isOnline ? 'pause-circle-outline' : 'radio-outline'} size={19} color={COLORS.white} />
              <Text style={styles.onlineButtonText}>{isOnline ? 'Go offline' : 'Go online'}</Text>
            </>
          )}
        </Pressable>
        <Text style={styles.statusText}>
          {activeRide
            ? 'Offline during active ride'
            : availabilityLoading
              ? 'Restoring saved availability…'
            : isOnline
              ? 'Online · stays online after refresh; keep this screen open to share current location'
              : 'Offline · no ride requests will be sent'}
        </Text>
      </View>

      {requestError ? <Text style={styles.error}>{requestError}</Text> : null}
      </>
      ) : null}
      {driverPage === 'upcoming' ? (
      <>
      <View style={styles.historySection}>
        <View style={styles.historyHeading}>
          <View style={styles.sectionHeadingCopy}>
            <Text style={styles.cardTitle}>Upcoming rides</Text>
            <Text style={styles.cardSubtitle}>
              Open requests from riders, regardless of pickup location.
            </Text>
          </View>
          <View style={styles.upcomingCount}>
            <Text style={styles.upcomingCountText}>{visibleRequests.length}</Text>
          </View>
        </View>
        {requestsLoading ? <ActivityIndicator color={COLORS.green} /> : null}
        {requestError ? <Text style={styles.error}>{requestError}</Text> : null}
        {visibleRequests.length ? visibleRequests.map((request) => (
          <View key={request.request_id} style={styles.upcomingRide}>
            <View style={styles.upcomingRideIcon}>
              <Ionicons
                name={request.vehicle === 'Bike' ? 'bicycle' : 'car-sport'}
                size={17}
                color={COLORS.green}
              />
            </View>
            <View style={styles.historyRideCopy}>
              <View style={styles.upcomingRideRoute}>
                <Text style={styles.upcomingRideRouteText}>
                  <Text style={styles.requestCompactRouteLabel}>FROM </Text>
                  {request.pickup_address}
                </Text>
                <Text style={styles.upcomingRideRouteText}>
                  <Text style={styles.requestCompactRouteLabel}>TO </Text>
                  {request.destination_address}
                </Text>
              </View>
              <Text style={styles.historyMeta}>
                {request.rider_name || 'Sawaari rider'} · {request.vehicle} · {formatDistance(request.distance_m)}
              </Text>
              <Text style={styles.requestAvailability}>{requestAvailability(request)}</Text>
              {request.my_offer_status === 'pending' ? (
                <Text style={styles.offerStatus}>Your counter-offer is waiting for the rider.</Text>
              ) : null}
              <View style={styles.requestActions}>
                <View style={styles.requestPopupActions}>
                  <Pressable
                    disabled={sendingOfferId === request.request_id}
                    onPress={() => void respondToRideRequest(request, 'reject')}
                    style={({ pressed }) => [
                      styles.rejectRequestButton,
                      (pressed || sendingOfferId === request.request_id) && styles.disabledRequestAction,
                    ]}
                  >
                    <Text style={styles.rejectRequestText}>Reject</Text>
                  </Pressable>
                  {request.my_offer_status === 'pending' ? (
                    <View style={[styles.acceptRequestButton, styles.waitingRequestButton]}>
                      <Text style={styles.waitingRequestText}>Offer pending</Text>
                    </View>
                  ) : (
                    <Pressable
                      disabled={!canRespondToRequest(request) || sendingOfferId === request.request_id}
                      onPress={() => void respondToRideRequest(request, 'accept')}
                      style={({ pressed }) => [
                        styles.acceptRequestButton,
                        (pressed || !canRespondToRequest(request)
                          || sendingOfferId === request.request_id) && styles.disabledRequestAction,
                      ]}
                    >
                      <Text style={styles.acceptRequestText}>Accept fare</Text>
                    </Pressable>
                  )}
                </View>
                <View style={styles.offerInputRow}>
                  <TextInput
                    accessibilityLabel={`Offer fare for ${request.pickup_address}`}
                    editable={canRespondToRequest(request)}
                    keyboardType="number-pad"
                    value={offerAmounts[request.request_id] ?? ''}
                    onChangeText={(value) => setOfferAmounts((current) => ({
                      ...current,
                      [request.request_id]: value.replace(/[^0-9]/g, ''),
                    }))}
                    placeholder="Your fare"
                    style={[
                      styles.offerInput,
                      !canRespondToRequest(request) && styles.disabledRequestAction,
                    ]}
                  />
                  <Pressable
                    disabled={!canRespondToRequest(request) || sendingOfferId === request.request_id}
                    onPress={() => void sendFareOffer(request)}
                    style={[
                      styles.offerButton,
                      (!canRespondToRequest(request) || sendingOfferId === request.request_id)
                        && styles.disabledRequestAction,
                    ]}
                  >
                    <Text style={styles.offerButtonText}>
                      {request.my_offer_status === 'pending' ? 'Update offer' : 'Offer fare'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            </View>
            <Text style={styles.historyFare}>{formatPkr(request.offered_fare)}</Text>
          </View>
        )) : (
          <View style={styles.upcomingEmpty}>
            <Ionicons name="search-outline" size={20} color={COLORS.green} />
            <Text style={styles.upcomingEmptyText}>No open ride requests right now.</Text>
          </View>
        )}
      </View>
      </>
      ) : null}
      {driverPage === 'history' ? (
      <>
      {dashboard ? (
        <View style={styles.historySection}>
          <View style={styles.historyHeading}>
            <View style={styles.sectionHeadingCopy}>
              <Text style={styles.cardTitle}>Today’s driver history</Text>
              <Text style={styles.cardSubtitle}>
                {todayRides.length} completed · {formatPkr(todayFares)} in fares
              </Text>
            </View>
            <View style={styles.upcomingCount}>
              <Text style={styles.upcomingCountText}>{todayRides.length}</Text>
            </View>
          </View>
          {todayRides.length ? todayRides.map((ride) => (
            <View key={ride.request_id} style={styles.historyRide}>
              <View style={styles.historyRideCopy}>
                <Text numberOfLines={1} style={styles.historyRoute}>
                  {ride.pickup_address} → {ride.destination_address}
                </Text>
                <Text style={styles.historyMeta}>{ride.vehicle} · Today</Text>
                <Text style={styles.historyPayment}>
                  {ride.cash_collected ? 'Cash received' : 'Cash not confirmed'}
                </Text>
              </View>
              <Text style={styles.historyFare}>{formatPkr(ride.offered_fare)}</Text>
            </View>
          )) : (
            <Text style={styles.upcomingEmptyText}>No completed rides today yet.</Text>
          )}
        </View>
      ) : null}
      {recentHistoryRides.length ? (
        <View style={styles.historySection}>
          <Text style={styles.cardTitle}>Recent ride history</Text>
          <Text style={styles.cardSubtitle}>Your latest completed trips and recorded cash fares.</Text>
          {recentHistoryRides.map((ride) => (
            <View key={ride.request_id} style={styles.historyRide}>
              <View style={styles.historyRideCopy}>
                <Text numberOfLines={1} style={styles.historyRoute}>
                  {ride.pickup_address} → {ride.destination_address}
                </Text>
                <Text style={styles.historyMeta}>
                  {ride.vehicle} · {new Date(ride.completed_at).toLocaleDateString(
                    language === 'ur' ? 'ur-PK' : undefined,
                  )}
                </Text>
                <Text style={styles.historyPayment}>
                  {ride.cash_collected ? 'Cash received' : 'Cash not confirmed'}
                </Text>
              </View>
              <Text style={styles.historyFare}>{formatPkr(ride.offered_fare)}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {!dashboardLoading && todayRides.length === 0 && recentHistoryRides.length === 0 ? (
        <View style={styles.upcomingEmpty}>
          <Ionicons name="time-outline" size={20} color={COLORS.green} />
          <Text style={styles.upcomingEmptyText}>Completed rides will appear here.</Text>
        </View>
      ) : null}
      </>
      ) : null}
    </ScrollView>
    {requestPopupOpen && driverPage === 'dashboard' && isOnline && !activeRide && visibleRequests.length > 0 ? (
      <View pointerEvents="box-none" style={styles.requestPopupLayer}>
        <View style={styles.requestPopupScrim} />
        <View accessibilityLiveRegion="polite" style={styles.requestPopup}>
          <View style={styles.requestPopupListHeading}>
            <View style={styles.requestPopupTitleCopy}>
              <Text style={styles.requestPopupEyebrow}>OPEN RIDE REQUESTS</Text>
              <Text style={styles.requestPopupListSubtitle}>Choose a ride to respond to</Text>
            </View>
            <View style={styles.requestPopupHeaderActions}>
              <View style={styles.requestCountBadge}>
                <Text style={styles.requestCountText}>{visibleRequests.length} OPEN</Text>
              </View>
              <Pressable
                accessibilityLabel="Close ride requests"
                accessibilityRole="button"
                onPress={() => setRequestPopupOpen(false)}
                style={styles.requestPopupCloseButton}
              >
                <Ionicons name="close" size={15} color={COLORS.muted} />
                <Text style={styles.requestPopupCloseText}>Cancel</Text>
              </Pressable>
            </View>
          </View>
          <ScrollView
            style={styles.requestPopupList}
            contentContainerStyle={styles.requestPopupListContent}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
          >
            {visibleRequests.map((request) => (
              <View key={request.request_id} style={styles.requestPopupRequest}>
                <View style={styles.requestPopupCompactHeading}>
                  <View style={styles.requestPopupIcon}>
                    <Ionicons
                      name={request.vehicle === 'Bike' ? 'bicycle' : 'car-sport'}
                      size={20}
                      color={COLORS.ink}
                    />
                  </View>
                  <View style={styles.requestPopupTitleCopy}>
                    <Text numberOfLines={1} style={styles.requestPopupRider}>
                      {request.rider_name || 'Sawaari rider'}
                    </Text>
                    <Text style={styles.requestPopupVehicle}>
                      {request.vehicle} · Pickup {formatDistance(request.distance_m)}
                    </Text>
                  </View>
                  <View style={styles.requestCompactFare}>
                    <Text style={styles.requestCompactRouteLabel}>FARE</Text>
                    <Text style={styles.requestCompactFareText}>{formatPkr(request.offered_fare)}</Text>
                  </View>
                </View>
                <View style={styles.requestPopupCompactRoute}>
                  <Text numberOfLines={1} style={styles.requestPopupCompactRouteText}>
                    <Text style={styles.requestCompactRouteLabel}>FROM </Text>
                    {request.pickup_address}
                  </Text>
                  <Text numberOfLines={1} style={styles.requestPopupCompactRouteText}>
                    <Text style={styles.requestCompactRouteLabel}>TO </Text>
                    {request.destination_address}
                  </Text>
                </View>
                <Text numberOfLines={2} style={styles.requestAvailability}>
                  {requestAvailability(request)}
                </Text>
                {request.my_offer_status === 'pending' ? (
                  <Text numberOfLines={1} style={styles.offerStatus}>Your offer is waiting for the rider.</Text>
                ) : request.my_offer_status === 'rejected' ? (
                  <Text numberOfLines={1} style={styles.offerRejected}>Rider declined your offer. Change the price to resend.</Text>
                ) : null}
                <View style={[styles.driverOfferInputWrap, styles.requestPopupCompactOffer]}>
                  <Text style={styles.driverOfferCurrency}>PKR</Text>
                  <TextInput
                    accessibilityLabel={`Your fare offer for ${request.rider_name || 'ride request'}`}
                    value={offerAmounts[request.request_id]
                      ?? String(request.my_offer_fare ?? request.offered_fare)}
                    editable={canRespondToRequest(request)}
                    onChangeText={(text) => setOfferAmounts((current) => ({
                      ...current,
                      [request.request_id]: text.replace(/[^\d]/g, ''),
                    }))}
                    keyboardType="number-pad"
                    maxLength={7}
                    placeholder="Enter your fare"
                    style={styles.driverOfferInput}
                  />
                  <Pressable
                    accessibilityRole="button"
                    disabled={!canRespondToRequest(request) || sendingOfferId === request.request_id}
                    onPress={() => void sendFareOffer(request)}
                    style={[
                      styles.counterOfferButton,
                      (!canRespondToRequest(request) || sendingOfferId === request.request_id)
                        && styles.disabledRequestAction,
                    ]}
                  >
                    {sendingOfferId === request.request_id
                      ? <ActivityIndicator size="small" color={COLORS.green} />
                      : <Text style={styles.counterOfferText}>
                        {request.my_offer_status === 'pending' ? 'Update' : 'Send offer'}
                      </Text>}
                  </Pressable>
                </View>
                <View style={[styles.requestPopupActions, styles.requestPopupCompactActions]}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={sendingOfferId === request.request_id}
                    onPress={() => void respondToRideRequest(request, 'reject')}
                    style={({ pressed }) => [
                      styles.rejectRequestButton,
                      styles.requestPopupCompactActionButton,
                      (pressed || sendingOfferId === request.request_id) && styles.disabledRequestAction,
                    ]}
                  >
                    <Ionicons name="close-circle-outline" size={17} color={COLORS.red} />
                    <Text style={styles.rejectRequestText}>Reject</Text>
                  </Pressable>
                  {request.my_offer_status === 'pending' ? (
                    <View style={[
                      styles.acceptRequestButton,
                      styles.requestPopupCompactActionButton,
                      styles.waitingRequestButton,
                    ]}>
                      <Text style={styles.waitingRequestText}>Waiting for rider</Text>
                    </View>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      disabled={!canRespondToRequest(request) || sendingOfferId === request.request_id}
                      onPress={() => void respondToRideRequest(request, 'accept')}
                      style={({ pressed }) => [
                        styles.acceptRequestButton,
                        styles.requestPopupCompactActionButton,
                        (pressed || !canRespondToRequest(request)
                          || sendingOfferId === request.request_id) && styles.disabledRequestAction,
                      ]}
                    >
                      {sendingOfferId === request.request_id
                        ? <ActivityIndicator size="small" color={COLORS.white} />
                        : (
                          <>
                            <Ionicons name="checkmark-circle-outline" size={17} color={COLORS.white} />
                            <Text style={styles.acceptRequestText}>Accept fare</Text>
                          </>
                        )}
                    </Pressable>
                  )}
                </View>
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    ) : null}
    <RideChatModal
      visible={rideChatVisible}
      onClose={() => setRideChatVisible(false)}
      requestId={activeRide?.request_id ?? null}
      participantName={activeRide?.rider_name || 'Rider'}
    />
    </View>
  );
}

const styles = StyleSheet.create({
  screenRoot: { flex: 1, position: 'relative', backgroundColor: COLORS.paper },
  screen: { padding: 18, paddingBottom: 36, gap: 14, backgroundColor: COLORS.paper, flexGrow: 1 },
  requestPopupLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 30,
    elevation: 18,
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  requestPopupScrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(17, 40, 58, 0.18)',
  },
  requestPopup: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '68%',
    flexShrink: 1,
    marginTop: 10,
    padding: 11,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: '#D5E4E0',
    backgroundColor: COLORS.white,
    gap: 8,
    shadowColor: '#10283A',
    shadowOpacity: 0.24,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  requestPopupListHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  requestPopupHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  requestPopupListSubtitle: { marginTop: 2, color: COLORS.muted, fontSize: 9 },
  requestCountBadge: { paddingHorizontal: 8, paddingVertical: 6, borderRadius: 20, backgroundColor: '#E8F4EE' },
  requestCountText: { color: COLORS.green, fontSize: 8, fontWeight: '900', letterSpacing: 0.5 },
  requestPopupCloseButton: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    borderRadius: 9,
    backgroundColor: COLORS.paper,
  },
  requestPopupCloseText: { color: COLORS.muted, fontSize: 9, fontWeight: '800' },
  requestPopupList: { maxHeight: '100%', flexShrink: 1 },
  requestPopupListContent: { gap: 7, paddingBottom: 2 },
  requestPopupRequest: {
    padding: 9,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: '#FBFDFC',
    gap: 6,
  },
  requestPopupCompactHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  requestPopupIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.lime },
  requestPopupTitleCopy: { flex: 1, minWidth: 0 },
  requestPopupEyebrow: { color: COLORS.green, fontSize: 8, fontWeight: '900', letterSpacing: 0.8 },
  requestPopupRider: { color: COLORS.ink, fontSize: 12, fontWeight: '900' },
  requestPopupVehicle: { marginTop: 1, color: COLORS.muted, fontSize: 9, fontWeight: '600' },
  requestCompactFare: { alignItems: 'flex-end' },
  requestCompactFareText: { color: COLORS.green, fontSize: 14, fontWeight: '900' },
  requestPopupCompactRoute: { gap: 2 },
  requestPopupCompactRouteText: { color: COLORS.ink, fontSize: 9, lineHeight: 12 },
  requestCompactRouteLabel: { color: COLORS.muted, fontSize: 8, fontWeight: '900' },
  requestPopupCompactOffer: { minHeight: 36, paddingHorizontal: 8, borderRadius: 9 },
  requestPopupActions: { flexDirection: 'row', gap: 8, paddingTop: 0 },
  requestPopupCompactActions: { gap: 7 },
  requestPopupCompactActionButton: { minHeight: 36, borderRadius: 9 },
  acceptRequestButton: { flex: 1.3, minHeight: 46, borderRadius: 12, backgroundColor: COLORS.green, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', elevation: 2 },
  acceptRequestText: { color: COLORS.white, fontSize: 11, fontWeight: '900' },
  rejectRequestButton: { flex: 1, minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: '#F0D8D6', backgroundColor: '#FFF8F7', flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  rejectRequestText: { color: COLORS.red, fontSize: 11, fontWeight: '900' },
  waitingRequestButton: { backgroundColor: '#E8EFED' },
  waitingRequestText: { color: COLORS.muted, fontSize: 10, fontWeight: '800' },
  disabledRequestAction: { opacity: 0.65 },
  counterOfferButton: { minWidth: 78, minHeight: 38, paddingHorizontal: 10, borderRadius: 9, backgroundColor: COLORS.lime, alignItems: 'center', justifyContent: 'center' },
  counterOfferText: { color: COLORS.green, fontSize: 10, fontWeight: '900' },
  eyebrow: { marginTop: 6, color: COLORS.green, fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: COLORS.ink, fontSize: 27, fontWeight: '800', letterSpacing: -0.8 },
  subtitle: { color: COLORS.muted, fontSize: 13, lineHeight: 19 },
  driverTabs: { flexDirection: 'row', gap: 5, padding: 5, borderRadius: 14, backgroundColor: '#E8EFED' },
  driverTab: { flex: 1, minHeight: 42, paddingHorizontal: 5, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  driverTabSelected: { backgroundColor: COLORS.green },
  driverTabText: { color: COLORS.muted, fontSize: 10, fontWeight: '700', textAlign: 'center' },
  driverTabTextSelected: { color: COLORS.white, fontWeight: '800' },
  card: { padding: 16, borderRadius: 20, borderWidth: 1, borderColor: '#E6EFEC', backgroundColor: COLORS.white, elevation: 3, shadowColor: '#173A4B', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sectionHeadingCopy: { flex: 1 },
  sectionIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E2F5EF',
  },
  sectionIconLight: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  cardTitle: { color: COLORS.ink, fontSize: 14, fontWeight: '800' },
  cardSubtitle: { marginTop: 3, color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#E2F5EF',
  },
  verifiedText: { color: COLORS.green, fontSize: 9, fontWeight: '800' },
  infoDivider: { height: 1, marginVertical: 13, backgroundColor: COLORS.line },
  accountName: { color: COLORS.ink, fontSize: 16, fontWeight: '800' },
  vehicleInfo: { marginTop: 4, color: COLORS.green, fontSize: 12, fontWeight: '700' },
  smallNote: { marginTop: 7, color: COLORS.muted, fontSize: 9, lineHeight: 14 },
  earningsCard: { padding: 18, borderRadius: 22, backgroundColor: '#0B786F', elevation: 6, shadowColor: '#0B786F', shadowOpacity: 0.2, shadowRadius: 11, shadowOffset: { width: 0, height: 5 } },
  earningsLabel: { color: '#D8E5EF', fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  earningsAmount: { marginTop: 3, color: COLORS.white, fontSize: 25, fontWeight: '900' },
  earningsStats: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.2)',
  },
  earningsStat: { flex: 1 },
  earningsStatValue: { color: COLORS.white, fontSize: 14, fontWeight: '800' },
  earningsStatLabel: { marginTop: 3, color: '#D8E5EF', fontSize: 9 },
  earningsStatDivider: { width: 1, height: 30, marginHorizontal: 14, backgroundColor: 'rgba(255,255,255,0.2)' },
  paymentCard: {
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.white,
  },
  paymentCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  paymentOptions: { marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.line, gap: 8 },
  paymentOption: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 3 },
  paymentOptionText: { color: COLORS.ink, fontSize: 12, fontWeight: '700' },
  savePaymentMethodsButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center', marginTop: 2, borderRadius: 10, backgroundColor: COLORS.green },
  savePaymentMethodsText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
  disabledPaymentMethodsButton: { opacity: 0.55 },
  paymentMethodsNotice: { color: COLORS.green, fontSize: 11, lineHeight: 16 },
  onlineButton: {
    minHeight: 48,
    marginTop: 0,
    borderRadius: 13,
    backgroundColor: COLORS.green,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  offlineButton: { backgroundColor: COLORS.orange },
  onlineButtonText: { color: COLORS.white, fontSize: 13, fontWeight: '800' },
  statusText: { marginTop: 9, color: COLORS.muted, fontSize: 10, textAlign: 'center' },
  notice: { padding: 13, borderRadius: 13, backgroundColor: '#FFF2E5', flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  noticeText: { flex: 1, color: COLORS.ink, fontSize: 11, lineHeight: 17 },
  loader: { flex: 1 },
  error: { padding: 11, borderRadius: 11, color: COLORS.red, backgroundColor: '#FBE9E8', fontSize: 11, lineHeight: 16 },
  errorText: { color: COLORS.red, fontSize: 11, lineHeight: 16 },
  retryText: { marginTop: 7, color: COLORS.green, fontSize: 11, fontWeight: '800' },
  empty: { alignItems: 'center', padding: 22, borderRadius: 16, backgroundColor: COLORS.white },
  emptyTitle: { marginTop: 9, color: COLORS.ink, fontSize: 14, fontWeight: '800' },
  emptyCopy: { marginTop: 4, color: COLORS.muted, fontSize: 11, textAlign: 'center' },
  requestCard: { padding: 17, borderRadius: 21, borderWidth: 1, borderColor: '#E6EFEC', backgroundColor: COLORS.white, gap: 9, elevation: 4, shadowColor: '#173A4B', shadowOpacity: 0.07, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  pickupMapCard: { marginTop: 4, padding: 11, borderRadius: 15, backgroundColor: '#F1F6F5', gap: 7 },
  pickupMapTitle: { color: COLORS.ink, fontSize: 12, fontWeight: '800' },
  pickupMap: { height: 250, overflow: 'hidden', borderRadius: 12, backgroundColor: '#DCE8E5' },
  pickupMapPlaceholder: { minHeight: 130, alignItems: 'center', justifyContent: 'center', gap: 9, padding: 14, borderRadius: 12, backgroundColor: '#E7EFED' },
  pickupMapError: { color: COLORS.red, fontSize: 10, lineHeight: 15 },
  paymentHint: { color: COLORS.orange, fontSize: 10, lineHeight: 15, fontWeight: '700' },
  locationSharingNote: { color: COLORS.green, fontSize: 10, lineHeight: 15, fontWeight: '600' },
  rideChatButton: { minHeight: 42, borderRadius: 11, backgroundColor: COLORS.green, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  rideChatButtonText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
  requestTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  requestMetaLabel: { color: COLORS.muted, fontSize: 9, fontWeight: '800', letterSpacing: 0.8 },
  requestFare: { color: COLORS.green, fontSize: 18, fontWeight: '800' },
  activeLabel: { color: COLORS.green, fontSize: 10, fontWeight: '800', letterSpacing: 1.1 },
  distance: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
  riderName: { color: COLORS.ink, fontSize: 12, fontWeight: '800' },
  routeText: { color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  historySection: {
    padding: 15,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.white,
  },
  historyHeading: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  upcomingCount: {
    minWidth: 30,
    height: 30,
    paddingHorizontal: 8,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.lime,
  },
  upcomingCountText: { color: COLORS.green, fontSize: 12, fontWeight: '900' },
  upcomingRide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  upcomingRideIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E2F5EF',
  },
  upcomingEmpty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  upcomingEmptyText: { flex: 1, color: COLORS.muted, fontSize: 10, lineHeight: 15 },
  historyRide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
  },
  historyRideCopy: { flex: 1 },
  upcomingRideRoute: { gap: 2 },
  upcomingRideRouteText: { color: COLORS.ink, fontSize: 10, lineHeight: 14, fontWeight: '700' },
  historyRoute: { color: COLORS.ink, fontSize: 11, fontWeight: '700' },
  historyMeta: { marginTop: 4, color: COLORS.muted, fontSize: 9 },
  historyPayment: { marginTop: 4, color: COLORS.green, fontSize: 9, fontWeight: '700' },
  historyFare: { color: COLORS.green, fontSize: 12, fontWeight: '800' },
  offerStatus: { color: COLORS.green, fontSize: 10, lineHeight: 15, fontWeight: '700' },
  requestAvailability: { marginTop: 4, color: COLORS.muted, fontSize: 9, lineHeight: 14 },
  requestActions: { gap: 6, marginTop: 8 },
  offerInputRow: { flexDirection: 'row', gap: 6 },
  offerInput: { flex: 1, minHeight: 38, paddingHorizontal: 9, borderRadius: 9, borderWidth: 1, borderColor: COLORS.line, color: COLORS.ink, fontSize: 11 },
  offerButton: { minWidth: 65, minHeight: 38, paddingHorizontal: 10, borderRadius: 9, backgroundColor: COLORS.green, alignItems: 'center', justifyContent: 'center' },
  offerButtonText: { color: COLORS.white, fontSize: 10, fontWeight: '800' },
  offerRejected: { color: COLORS.orange, fontSize: 10, lineHeight: 15, fontWeight: '700' },
  driverOfferInputWrap: { minHeight: 44, paddingHorizontal: 11, borderRadius: 11, borderWidth: 1, borderColor: COLORS.line, flexDirection: 'row', alignItems: 'center', gap: 8 },
  driverOfferCurrency: { color: COLORS.muted, fontSize: 11, fontWeight: '800' },
  driverOfferInput: { flex: 1, minWidth: 0, paddingVertical: 8, color: COLORS.ink, fontSize: 14, fontWeight: '800', textAlign: 'right' },
  acceptButton: { minHeight: 42, marginTop: 4, borderRadius: 11, backgroundColor: COLORS.lime, alignItems: 'center', justifyContent: 'center' },
  acceptText: { color: COLORS.green, fontSize: 12, fontWeight: '800' },
});
