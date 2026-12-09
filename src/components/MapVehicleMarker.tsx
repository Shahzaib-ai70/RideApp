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
        <View style={styles.hood} />
        <View style={styles.frontWindshield} />
        <View style={styles.roof} />
        <View style={styles.rearWindshield} />
        <View style={styles.trunk} />
        <View style={[styles.headlight, styles.leftHeadlight]} />
        <View style={[styles.headlight, styles.rightHeadlight]} />
        <View style={[styles.taillight, styles.leftTaillight]} />
        <View style={[styles.taillight, styles.rightTaillight]} />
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
    width: 21,
    height: 35,
    overflow: 'hidden',
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#B9DCD5',
    backgroundColor: '#F8FFFD',
  },
  hood: {
    position: 'absolute',
    top: 2,
    left: 5,
    width: 9,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#D9F5EA',
  },
  frontWindshield: {
    position: 'absolute',
    top: 8,
    left: 3,
    width: 13,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#16564F',
  },
  roof: {
    position: 'absolute',
    top: 15,
    left: 3,
    width: 13,
    height: 7,
    borderRadius: 3,
    backgroundColor: '#D9F5EA',
  },
  rearWindshield: {
    position: 'absolute',
    top: 24,
    left: 4,
    width: 11,
    height: 5,
    borderRadius: 2,
    backgroundColor: '#16564F',
  },
  trunk: {
    position: 'absolute',
    top: 30,
    left: 5,
    width: 9,
    height: 2,
    borderRadius: 1,
    backgroundColor: '#D9F5EA',
  },
  headlight: {
    position: 'absolute',
    top: 1,
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#FFF3C4',
  },
  leftHeadlight: { left: 2 },
  rightHeadlight: { right: 2 },
  taillight: {
    position: 'absolute',
    bottom: 1,
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#E79A54',
  },
  leftTaillight: { left: 2 },
  rightTaillight: { right: 2 },
  tire: {
    position: 'absolute',
    width: 4,
    height: 8,
    borderRadius: 2,
    backgroundColor: '#183241',
  },
  frontLeftTire: { top: 11, left: 9 },
  frontRightTire: { top: 11, right: 9 },
  rearLeftTire: { bottom: 11, left: 9 },
  rearRightTire: { bottom: 11, right: 9 },
});
