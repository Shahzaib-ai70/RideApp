import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { DRIVER_CAR_MARKER_ART as art } from './driver-car-marker-art';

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
    <View style={styles.liveCarMarker}>
      <Svg
        width={art.width}
        height={art.height}
        viewBox={art.viewBox}
        accessibilityLabel="Your driver's car location"
      >
        <Path d={art.pinPath} fill={GREEN} stroke={WHITE} strokeWidth={12} />
        <Circle cx={256} cy={38} r={26} fill={WHITE} />
        <Circle cx={256} cy={38} r={12} fill={GREEN} />
        <Path
          d={art.roadPath}
          fill="none"
          stroke={art.colors.accent}
          strokeWidth={14}
          strokeLinecap="round"
        />
        <Path
          d={art.bodyPath}
          fill={art.colors.body}
          stroke={art.colors.outline}
          strokeWidth={12}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {art.windowPaths.map((path) => (
          <Path
            key={path}
            d={path}
            fill={art.colors.window}
            stroke={art.colors.outline}
            strokeWidth={8}
            strokeLinejoin="round"
          />
        ))}
        <Path d={art.detailPath} fill="none" stroke={art.colors.outline} strokeWidth={8} strokeLinecap="round" />
        {art.wheels.map(({ cx, cy }) => (
          <Circle key={`wheel-${cx}`} cx={cx} cy={cy} r={42} fill={art.colors.body} stroke={art.colors.outline} strokeWidth={12} />
        ))}
        {art.wheels.map(({ cx, cy }) => (
          <Circle key={`accent-${cx}`} cx={cx} cy={cy} r={27} fill={art.colors.body} stroke={art.colors.accent} strokeWidth={13} />
        ))}
        {art.wheels.map(({ cx, cy }) => (
          <Circle key={`hub-${cx}`} cx={cx} cy={cy} r={12} fill={art.colors.outline} />
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  liveCarMarker: {
    alignItems: 'center',
    justifyContent: 'center',
  },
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
});
