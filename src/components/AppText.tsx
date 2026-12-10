import {
  Pressable as NativePressable,
  Text as NativeText,
  TextInput as NativeTextInput,
  Platform,
  StyleSheet,
} from 'react-native';
import type {
  PressableProps,
  PressableStateCallbackType,
  StyleProp,
  TextInputProps,
  TextProps,
  TextStyle,
  ViewStyle,
} from 'react-native';
import type { ReactNode } from 'react';
import { useLanguage } from '../lib/LanguageContext';

export const APP_FONT_FAMILY = Platform.select({ default: 'Manrope' }) ?? 'Manrope';

function typographyStyle(style: StyleProp<TextStyle>) {
  const flattened = StyleSheet.flatten(style);
  const weight = Number(flattened?.fontWeight ?? 400);
  return {
    fontFamily: flattened?.fontFamily ?? (weight >= 600 ? 'Manrope_700Bold' : weight >= 500 ? 'Manrope_500Medium' : APP_FONT_FAMILY),
  };
}

function pressableStyle(style: PressableProps['style'], state: PressableStateCallbackType): StyleProp<ViewStyle> {
  const customStyle = typeof style === 'function' ? style(state) : style;
  return [
    styles.raised,
    state.pressed && styles.pressed,
    customStyle,
  ];
}

export function Pressable({ style, ...props }: PressableProps) {
  const { t } = useLanguage();
  return (
    <NativePressable
      {...props}
      accessibilityLabel={props.accessibilityLabel ? t(props.accessibilityLabel) : undefined}
      accessibilityHint={props.accessibilityHint ? t(props.accessibilityHint) : undefined}
      style={(state) => pressableStyle(style, state)}
    />
  );
}

export function Text({ style, ...props }: TextProps) {
  const { language, t } = useLanguage();
  const translatedChildren = translateChildren(props.children, t);
  const flattenedStyle = StyleSheet.flatten(style);
  const languageStyle = language === 'ur'
    ? {
      writingDirection: 'rtl' as const,
      textAlign: flattenedStyle?.textAlign ?? 'right' as const,
    }
    : undefined;
  return (
    <NativeText
      {...props}
      accessibilityLabel={props.accessibilityLabel ? t(props.accessibilityLabel) : undefined}
      accessibilityHint={props.accessibilityHint ? t(props.accessibilityHint) : undefined}
      style={[style, languageStyle, typographyStyle(style)]}
    >
      {translatedChildren}
    </NativeText>
  );
}

export function TextInput({ style, ...props }: TextInputProps) {
  const { t } = useLanguage();
  return (
    <NativeTextInput
      {...props}
      accessibilityLabel={props.accessibilityLabel ? t(props.accessibilityLabel) : undefined}
      placeholder={props.placeholder ? t(props.placeholder) : props.placeholder}
      style={[style, typographyStyle(style)]}
    />
  );
}

function translateChildren(children: ReactNode, translate: (text: string) => string): ReactNode {
  if (typeof children === 'string') return translate(children);
  if (Array.isArray(children)) return children.map((child) => translateChildren(child, translate));
  return children;
}

const styles = StyleSheet.create({
  raised: {
    shadowColor: '#153947',
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  pressed: {
    transform: [{ translateY: 2 }, { scale: 0.99 }],
    shadowOpacity: 0.06,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
});
