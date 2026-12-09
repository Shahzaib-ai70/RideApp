import { useEffect, useRef, useState } from 'react';
import type { RideMapProps } from './ride-map.types';
import { loadGoogleMaps } from './google-maps-loader.web';
import './ride-map.web.css';

function mapTypeId(type: RideMapProps['mapType']): google.maps.MapTypeId {
  switch (type) {
    case 'satellite': return google.maps.MapTypeId.SATELLITE;
    case 'hybrid': return google.maps.MapTypeId.HYBRID;
    case 'terrain': return google.maps.MapTypeId.TERRAIN;
    default: return google.maps.MapTypeId.ROADMAP;
  }
}

function markerIcon(color: string, scale: number): google.maps.Symbol {
  return {
    path: google.maps.SymbolPath.CIRCLE,
    scale,
    fillColor: color,
    fillOpacity: 1,
    strokeColor: '#ffffff',
    strokeWeight: 3,
  };
}

function vehicleGlyph(vehicle: string) {
  if (vehicle === 'Bike') return '🏍️';
  if (vehicle === 'Rickshaw') return '🛺';
  if (vehicle === 'Premium') return '🚙';
  return '🚗';
}

function acceptedVehicleIcon(vehicle: string): google.maps.Icon | google.maps.Symbol {
  if (vehicle !== 'Car' && vehicle !== 'Premium') return markerIcon('#0b786f', 14);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">
    <circle cx="24" cy="24" r="22" fill="#0b786f" stroke="#fff" stroke-width="3"/>
    <path d="M18 7c1.7-2 8.3-2 12 0l3 7 3 5v15c0 4-2 7-6 8H18c-4-1-6-4-6-8V19l3-5z" fill="#f8fffd" stroke="#b9dcd5" stroke-width="1"/>
    <path d="M17 11h14l2 5H15z" fill="#d9f5ea"/>
    <path d="M16 17c1-2 2-3 4-3h8c2 0 3 1 4 3l1 4H15z" fill="#16564f"/>
    <path d="M15 23h18v5H15z" fill="#d9f5ea"/>
    <path d="M16 30h16l-2 5H18z" fill="#16564f"/>
    <path d="M18 36h12l-2 3h-8z" fill="#d9f5ea"/>
    <rect x="10" y="14" width="4" height="8" rx="2" fill="#183241"/>
    <rect x="34" y="14" width="4" height="8" rx="2" fill="#183241"/>
    <rect x="10" y="27" width="4" height="8" rx="2" fill="#183241"/>
    <rect x="34" y="27" width="4" height="8" rx="2" fill="#183241"/>
    <rect x="15" y="8" width="3" height="3" rx="1" fill="#fff3c4"/>
    <rect x="30" y="8" width="3" height="3" rx="1" fill="#fff3c4"/>
    <rect x="15" y="37" width="3" height="2" rx="1" fill="#e79a54"/>
    <rect x="30" y="37" width="3" height="2" rx="1" fill="#e79a54"/>
  </svg>`;
  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new google.maps.Size(48, 48),
    anchor: new google.maps.Point(24, 24),
  };
}

function SetupMessage() {
  return (
    <div className="sawaari-google-map-setup" role="status">
      <strong>Google Maps browser key required</strong>
      <span>
        Add a browser-restricted key as <code>EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY</code>
        {' '}in <code>.env</code>, then restart the web app.
      </span>
      <a href="https://console.cloud.google.com/google/maps-apis/credentials" target="_blank" rel="noreferrer">
        Configure a Google Maps key
      </a>
    </div>
  );
}

export default function RideMapGoogle(props: RideMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const propsRef = useRef(props);
  const pickupMarkerRef = useRef<google.maps.Marker | null>(null);
  const destinationMarkerRef = useRef<google.maps.Marker | null>(null);
  const previewMarkerRef = useRef<google.maps.Marker | null>(null);
  const nearbyMarkersRef = useRef(new Map<string, google.maps.Marker>());
  const acceptedMarkerRef = useRef<google.maps.Marker | null>(null);
  const routeLinesRef = useRef<google.maps.Polyline[]>([]);
  const driverAnimationRef = useRef<number | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const pickupKey = props.pickup
    ? `${props.pickup.latitude},${props.pickup.longitude}` : '';
  const destinationKey = props.destination
    ? `${props.destination.latitude},${props.destination.longitude}` : '';
  const previewKey = props.previewPoint
    ? `${props.previewPoint.latitude},${props.previewPoint.longitude}:${props.previewPointKind}` : '';
  const acceptedDriverKey = props.acceptedDriverLocation
    ? `${props.acceptedDriverLocation.latitude},${props.acceptedDriverLocation.longitude}` : '';
  const canDragMarkers = Boolean(props.onMarkerDragEnd);

  useEffect(() => {
    propsRef.current = props;
  }, [props]);

  useEffect(() => {
    let disposed = false;
    let resizeFrame: number | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let mapListeners: google.maps.MapsEventListener[] = [];
    let scheduleResize: (() => void) | null = null;
    const nearbyMarkers = nearbyMarkersRef.current;

    void loadGoogleMaps().then(() => {
      if (disposed || !containerRef.current) return;
      const initialProps = propsRef.current;
      const map = new google.maps.Map(containerRef.current, {
        center: { lat: initialProps.region.latitude, lng: initialProps.region.longitude },
        zoom: 13,
        mapTypeId: mapTypeId(initialProps.mapType ?? 'standard'),
        mapTypeControl: false,
        fullscreenControl: true,
        zoomControl: true,
        streetViewControl: false,
        clickableIcons: false,
        gestureHandling: 'greedy',
      });
      mapRef.current = map;

      const updateRegion = () => {
        const center = map.getCenter();
        const bounds = map.getBounds();
        if (!center || !bounds) return;
        const northEast = bounds.getNorthEast();
        const southWest = bounds.getSouthWest();
        propsRef.current.onRegionChange({
          latitude: center.lat(),
          longitude: center.lng(),
          latitudeDelta: northEast.lat() - southWest.lat(),
          longitudeDelta: northEast.lng() - southWest.lng(),
        });
        setMapReady(true);
      };
      mapListeners = [
        map.addListener('idle', updateRegion),
        map.addListener('click', (event: google.maps.MapMouseEvent) => {
          if (!event.latLng) return;
          propsRef.current.onMapPress?.({
            latitude: event.latLng.lat(),
            longitude: event.latLng.lng(),
          });
        }),
      ];

      const resizeMap = () => {
        resizeFrame = null;
        if (containerRef.current?.clientWidth && containerRef.current.clientHeight) {
          google.maps.event.trigger(map, 'resize');
        }
      };
      const onResize = () => {
        if (resizeFrame === null) resizeFrame = window.requestAnimationFrame(resizeMap);
      };
      scheduleResize = onResize;
      resizeObserver = typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(onResize);
      resizeObserver?.observe(containerRef.current);
      window.addEventListener('resize', onResize);
      onResize();
      mapListeners.push(map.addListener('tilesloaded', () => setLoadError('')));
    }).catch((error: unknown) => {
      if (!disposed) {
        setLoadError(error instanceof Error ? error.message : 'Google Maps could not load.');
      }
    });

    return () => {
      disposed = true;
      mapListeners.forEach((listener) => listener.remove());
      resizeObserver?.disconnect();
      if (scheduleResize) window.removeEventListener('resize', scheduleResize);
      if (resizeFrame !== null) window.cancelAnimationFrame(resizeFrame);
      if (driverAnimationRef.current !== null) cancelAnimationFrame(driverAnimationRef.current);
      pickupMarkerRef.current?.setMap(null);
      destinationMarkerRef.current?.setMap(null);
      previewMarkerRef.current?.setMap(null);
      nearbyMarkers.forEach((marker) => marker.setMap(null));
      acceptedMarkerRef.current?.setMap(null);
      routeLinesRef.current.forEach((line) => line.setMap(null));
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setOptions({ mapTypeId: mapTypeId(props.mapType ?? 'standard') });
  }, [mapReady, props.mapType]);

  useEffect(() => {
    const map = mapRef.current;
    const currentProps = propsRef.current;
    if (!map || !mapReady || !currentProps.pickup || !currentProps.destination) return;
    const bounds = new google.maps.LatLngBounds();
    bounds.extend({ lat: currentProps.pickup.latitude, lng: currentProps.pickup.longitude });
    bounds.extend({ lat: currentProps.destination.latitude, lng: currentProps.destination.longitude });
    map.fitBounds(bounds, 64);
  }, [destinationKey, mapReady, pickupKey]);

  useEffect(() => {
    const map = mapRef.current;
    const currentProps = propsRef.current;
    if (!map || !mapReady || (currentProps.pickup && currentProps.destination)) return;
    const center = map.getCenter();
    if (center
      && (Math.abs(center.lat() - currentProps.region.latitude) > 0.00001
        || Math.abs(center.lng() - currentProps.region.longitude) > 0.00001)) {
      map.panTo({ lat: currentProps.region.latitude, lng: currentProps.region.longitude });
    }
  }, [
    mapReady,
    props.destination,
    props.pickup,
    props.region.latitude,
    props.region.longitude,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    pickupMarkerRef.current?.setMap(null);
    pickupMarkerRef.current = null;
    const currentPickup = propsRef.current.pickup;
    if (currentPickup) {
      const marker = new google.maps.Marker({
        map,
        position: { lat: currentPickup.latitude, lng: currentPickup.longitude },
        title: 'Pickup location',
        draggable: canDragMarkers,
        icon: markerIcon('#0b786f', 9),
        zIndex: 3,
      });
      marker.addListener('dragend', (event: google.maps.MapMouseEvent) => {
        if (!event.latLng) return;
        propsRef.current.onMarkerDragEnd?.('pickup', {
          latitude: event.latLng.lat(),
          longitude: event.latLng.lng(),
        });
      });
      pickupMarkerRef.current = marker;
    }

    destinationMarkerRef.current?.setMap(null);
    destinationMarkerRef.current = null;
    const currentDestination = propsRef.current.destination;
    if (currentDestination) {
      const marker = new google.maps.Marker({
        map,
        position: { lat: currentDestination.latitude, lng: currentDestination.longitude },
        title: 'Destination',
        draggable: canDragMarkers,
        icon: markerIcon('#e79a54', 10),
        zIndex: 3,
      });
      marker.addListener('dragend', (event: google.maps.MapMouseEvent) => {
        if (!event.latLng) return;
        propsRef.current.onMarkerDragEnd?.('destination', {
          latitude: event.latLng.lat(),
          longitude: event.latLng.lng(),
        });
      });
      destinationMarkerRef.current = marker;
    }
  }, [canDragMarkers, destinationKey, mapReady, pickupKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    previewMarkerRef.current?.setMap(null);
    previewMarkerRef.current = null;
    const point = propsRef.current.previewPoint;
    if (point) {
      const color = propsRef.current.previewPointKind === 'destination' ? '#e79a54' : '#0b786f';
      previewMarkerRef.current = new google.maps.Marker({
        map,
        position: { lat: point.latitude, lng: point.longitude },
        title: 'Selected map point',
        icon: markerIcon(color, 8),
        zIndex: 4,
      });
    }
  }, [mapReady, previewKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const visibleDrivers = new Set(props.nearbyDrivers?.map((driver) => driver.driver_id) ?? []);
    const nearbyMarkers = nearbyMarkersRef.current;
    nearbyMarkers.forEach((marker, id) => {
      if (!visibleDrivers.has(id)) {
        marker.setMap(null);
        nearbyMarkers.delete(id);
      }
    });
    props.nearbyDrivers?.forEach((driver) => {
      let marker = nearbyMarkers.get(driver.driver_id);
      if (!marker) {
        marker = new google.maps.Marker({
          map,
          title: `${driver.vehicle} driver`,
          icon: markerIcon('#ffffff', 11),
          label: { text: vehicleGlyph(driver.vehicle), fontSize: '16px' },
          zIndex: 2,
        });
        nearbyMarkers.set(driver.driver_id, marker);
      }
      marker.setPosition({ lat: driver.latitude, lng: driver.longitude });
    });
  }, [mapReady, props.nearbyDrivers]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const location = props.acceptedDriverLocation;
    if (!location) {
      acceptedMarkerRef.current?.setMap(null);
      acceptedMarkerRef.current = null;
      if (driverAnimationRef.current !== null) cancelAnimationFrame(driverAnimationRef.current);
      driverAnimationRef.current = null;
      return;
    }
    const vehicle = props.acceptedDriverVehicle ?? '';
    const isCar = vehicle === 'Car' || vehicle === 'Premium';
    const icon = acceptedVehicleIcon(vehicle);
    if (!acceptedMarkerRef.current) {
      acceptedMarkerRef.current = new google.maps.Marker({
        map,
        position: { lat: location.latitude, lng: location.longitude },
        title: props.acceptedDriverTitle ?? 'Your driver',
        icon,
        label: isCar ? undefined : { text: vehicleGlyph(vehicle), fontSize: '18px' },
        zIndex: 5,
      });
    } else {
      if (driverAnimationRef.current !== null) cancelAnimationFrame(driverAnimationRef.current);
      const marker = acceptedMarkerRef.current;
      marker.setIcon(icon);
      marker.setLabel(isCar ? null : { text: vehicleGlyph(vehicle), fontSize: '18px' });
      const start = marker.getPosition();
      const startTime = performance.now();
      const duration = 550;
      const targetLatitude = location.latitude;
      const targetLongitude = location.longitude;
      const animate = (now: number) => {
        const progress = Math.min(1, (now - startTime) / duration);
        const eased = 1 - (1 - progress) ** 3;
        const current = start ?? new google.maps.LatLng(targetLatitude, targetLongitude);
        marker.setPosition({
          lat: current.lat() + (targetLatitude - current.lat()) * eased,
          lng: current.lng() + (targetLongitude - current.lng()) * eased,
        });
        if (progress < 1) driverAnimationRef.current = requestAnimationFrame(animate);
        else driverAnimationRef.current = null;
      };
      driverAnimationRef.current = requestAnimationFrame(animate);
    }
    if (props.followAcceptedDriver
      && !map.getBounds()?.contains({ lat: location.latitude, lng: location.longitude })) {
      map.panTo({ lat: location.latitude, lng: location.longitude });
    }
  }, [
    acceptedDriverKey,
    mapReady,
    props.acceptedDriverDescription,
    props.acceptedDriverLocation,
    props.acceptedDriverTitle,
    props.acceptedDriverVehicle,
    props.followAcceptedDriver,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    routeLinesRef.current.forEach((line) => line.setMap(null));
    routeLinesRef.current = (props.routeOptions ?? []).flatMap((route, index) => {
      if (route.path.length < 2) return [];
      const selected = index === (props.selectedRouteIndex ?? 0);
      const line = new google.maps.Polyline({
        map,
        path: route.path.map((point) => ({ lat: point.latitude, lng: point.longitude })),
        strokeColor: selected ? '#0b786f' : '#64828b',
        strokeOpacity: selected ? 0.95 : 0.6,
        strokeWeight: selected ? 6 : 4,
        clickable: false,
        zIndex: selected ? 2 : 1,
      });
      return [line];
    });
  }, [mapReady, props.routeOptions, props.selectedRouteIndex]);

  if (!process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY) return <SetupMessage />;
  return (
    <div className="sawaari-google-map-frame">
      <div
        ref={containerRef}
        className="sawaari-google-map-canvas"
        role="region"
        aria-label="Interactive Google Map showing pickup, destination, and driver locations"
      />
      {loadError ? (
        <div className="sawaari-google-map-error" role="alert">
          <strong>Google Maps could not load</strong>
          <span>{loadError}</span>
          <span>Check the browser key restrictions and enabled Google Maps APIs.</span>
        </div>
      ) : null}
    </div>
  );
}
