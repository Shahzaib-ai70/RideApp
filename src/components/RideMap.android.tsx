import { Ionicons } from '@expo/vector-icons';
import MapView, {
  Marker,
  Polyline,
  PROVIDER_GOOGLE,
  type MapPressEvent,
  type Region,
} from 'react-native-maps';
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import type { MapPoint, RideMapProps } from './ride-map.types';

const GREEN = '#0B786F';
const WHITE = '#FFFFFF';
const ORANGE = '#E79A54';
type MapRegion = MapPoint & { latitudeDelta: number; longitudeDelta: number };

function sameRegion(left: MapRegion, right: MapRegion) {
  return Math.abs(left.latitude - right.latitude) < 0.00001
    && Math.abs(left.longitude - right.longitude) < 0.00001
    && Math.abs(left.latitudeDelta - right.latitudeDelta) < 0.00001
    && Math.abs(left.longitudeDelta - right.longitudeDelta) < 0.00001;
}

function vehicleIcon(vehicle: string): keyof typeof Ionicons.glyphMap {
  if (vehicle === 'Bike') return 'bicycle';
  if (vehicle === 'Rickshaw') return 'car-outline';
  return 'car-sport';
}

export default function RideMap(props: RideMapProps) {
  return <GoogleRideMap {...props} />;
}

function GoogleRideMap({
  region,
  pickup,
  destination,
  nearbyDrivers = [],
  acceptedDriverLocation,
  acceptedDriverVehicle,
  acceptedDriverTitle = 'Your driver',
  acceptedDriverDescription = 'Live driver location',
  followAcceptedDriver = true,
  locationGranted,
  onRegionChange,
  onMapPress,
  onMarkerDragEnd,
  routeOptions = [],
  selectedRouteIndex = 0,
  onSelectRoute,
  previewPoint,
  previewPointKind = 'pickup',
  mapType = 'standard',
}: RideMapProps) {
  const map = useRef<MapView>(null);
  const lastRegion = useRef<MapRegion>(region);
  const { latitude, latitudeDelta, longitude, longitudeDelta } = region;

  useEffect(() => {
    const nextRegion = { latitude, latitudeDelta, longitude, longitudeDelta };
    if (sameRegion(lastRegion.current, nextRegion)) return;
    lastRegion.current = nextRegion;
    map.current?.animateToRegion(nextRegion, 500);
  }, [latitude, latitudeDelta, longitude, longitudeDelta]);

  const acceptedLatitude = acceptedDriverLocation?.latitude;
  const acceptedLongitude = acceptedDriverLocation?.longitude;
  useEffect(() => {
    if (acceptedLatitude === undefined || acceptedLongitude === undefined || !followAcceptedDriver) return;
    const nextRegion = {
      latitude: acceptedLatitude,
      longitude: acceptedLongitude,
      latitudeDelta: 0.02,
      longitudeDelta: 0.02,
    };
    lastRegion.current = nextRegion;
    map.current?.animateToRegion(nextRegion, 500);
  }, [acceptedLatitude, acceptedLongitude, followAcceptedDriver]);

  const onRegionChangeComplete = (nextRegion: Region) => {
    lastRegion.current = nextRegion;
    onRegionChange(nextRegion);
  };

  return (
    <MapView
      ref={map}
      style={StyleSheet.absoluteFill}
      provider={PROVIDER_GOOGLE}
      mapType={mapType}
      initialRegion={region}
      showsUserLocation={locationGranted}
      showsMyLocationButton={false}
      onRegionChangeComplete={onRegionChangeComplete}
      onPress={onMapPress
        ? (event: MapPressEvent) => onMapPress(event.nativeEvent.coordinate)
        : undefined}
      accessibilityLabel="Map showing the selected pickup and destination."
    >
      {routeOptions.map((route, index) => (
        route.path.length > 1 ? (
          <Polyline
            key={`route-${index}`}
            coordinates={route.path}
            strokeColor={index === selectedRouteIndex ? GREEN : '#64828B'}
            strokeWidth={index === selectedRouteIndex ? 6 : 4}
            tappable={Boolean(onSelectRoute)}
            zIndex={index === selectedRouteIndex ? 1 : 0}
            onPress={() => onSelectRoute?.(index)}
          />
        ) : null
      ))}
      {pickup ? (
        <Marker
          coordinate={pickup}
          anchor={{ x: 0.5, y: 1 }}
          draggable={Boolean(onMarkerDragEnd)}
          onDragEnd={onMarkerDragEnd
            ? ({ nativeEvent }) => onMarkerDragEnd('pickup', nativeEvent.coordinate)
            : undefined}
        >
          <View style={styles.pickupMarker}>
            <View style={styles.pickupMarkerDot} />
          </View>
        </Marker>
      ) : null}
      {destination ? (
        <Marker
          coordinate={destination}
          anchor={{ x: 0.5, y: 1 }}
          draggable={Boolean(onMarkerDragEnd)}
          onDragEnd={onMarkerDragEnd
            ? ({ nativeEvent }) => onMarkerDragEnd('destination', nativeEvent.coordinate)
            : undefined}
        >
          <View style={styles.destinationMarker}>
            <Ionicons name="location" size={18} color={WHITE} />
          </View>
        </Marker>
      ) : null}
      {previewPoint ? (
        <Marker coordinate={previewPoint} anchor={{ x: 0.5, y: 1 }}>
          <View style={[
            styles.destinationMarker,
            previewPointKind === 'pickup' && styles.previewPickupMarker,
          ]}>
            <Ionicons name="location" size={18} color={WHITE} />
          </View>
        </Marker>
      ) : null}
      {nearbyDrivers.map((driver) => (
        <Marker
          key={driver.driver_id}
          coordinate={driver}
          anchor={{ x: 0.5, y: 0.5 }}
        >
          <View style={styles.nearbyMarker}>
            <Ionicons name={vehicleIcon(driver.vehicle)} size={15} color={WHITE} />
          </View>
        </Marker>
      ))}
      {acceptedDriverLocation ? (
        <Marker
          coordinate={acceptedDriverLocation}
          anchor={{ x: 0.5, y: 0.5 }}
          title={acceptedDriverTitle}
          description={acceptedDriverDescription}
        >
          <View style={styles.liveDriverMarker}>
            <Ionicons name={vehicleIcon(acceptedDriverVehicle ?? '')} size={19} color={WHITE} />
          </View>
        </Marker>
      ) : null}
    </MapView>
  );
}

const styles = StyleSheet.create({
  pickupMarker: {
    width: 25,
    height: 25,
    borderRadius: 13,
    borderWidth: 5,
    borderColor: WHITE,
    backgroundColor: GREEN,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  pickupMarkerDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: WHITE },
  destinationMarker: {
    width: 32,
    height: 32,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: WHITE,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ORANGE,
    elevation: 4,
  },
  previewPickupMarker: { backgroundColor: GREEN },
  nearbyMarker: {
    width: 25,
    height: 25,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: WHITE,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#537A8A',
    elevation: 3,
  },
  liveDriverMarker: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 3,
    borderColor: WHITE,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GREEN,
    elevation: 6,
  },
});
