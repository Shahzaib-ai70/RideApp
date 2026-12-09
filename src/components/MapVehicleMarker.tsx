import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

const GREEN = '#0B786F';
const WHITE = '#FFFFFF';

export default function MapVehicleMarker({
  vehicle,
}: {
  vehicle: string;
}) {
  if (vehicle !== 'Car' && vehicle !== 'Premium') {
    const icon = vehicle === 'Bike' ? 'bicycle' : 'car-outline';
    return (
      <View style={styles.marker}>
        <Ionicons name={icon} size={19} color={WHITE} />
      </View>
    );
  }

  return (
    <View style={styles.marker}>
      <View style={[styles.tire, styles.frontLeftTire]} />
      <View style={[styles.tire, styles.frontRightTire]} />
      <View style={[styles.tire, styles.rearLeftTire]} />
      <View style={[styles.tire, styles.rearRightTire]} />
      <View style={styles.carBody}>
        <View style={styles.frontWindow} />
        <View style={styles.rearWindow} />
        <View style={styles.centerConsole} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  marker: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
    borderColor: WHITE,
    backgroundColor: GREEN,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 7,
    shadowColor: '#10283A',
    shadowOpacity: 0.28,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
  },
  carBody: {
    width: 19,
    height: 32,
    overflow: 'hidden',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#B9DCD5',
    backgroundColor: '#F8FFFD',
    alignItems: 'center',
  },
  frontWindow: {
    width: 12,
    height: 7,
    marginTop: 6,
    borderRadius: 3,
    backgroundColor: '#16564F',
  },
  rearWindow: {
    width: 12,
    height: 7,
    marginTop: 5,
    borderRadius: 2,
    backgroundColor: '#16564F',
  },
  centerConsole: {
    width: 2,
    height: 4,
    marginTop: 1,
    borderRadius: 1,
    backgroundColor: '#76B6A8',
  },
  tire: {
    position: 'absolute',
    width: 4,
    height: 8,
    borderRadius: 2,
    backgroundColor: '#183241',
  },
  frontLeftTire: { top: 10, left: 10 },
  frontRightTire: { top: 10, right: 10 },
  rearLeftTire: { bottom: 10, left: 10 },
  rearRightTire: { bottom: 10, right: 10 },
});
