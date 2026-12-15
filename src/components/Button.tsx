import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/theme/useTheme';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

interface Props {
  label: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  compact?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

export function Button({ label, onPress, variant = 'primary', disabled, compact, accessibilityLabel, style }: Props) {
  const { colors } = useTheme();
  const bg: Record<Variant, string> = {
    primary: colors.primary,
    secondary: colors.surface,
    danger: colors.confidenceLowBg,
    ghost: 'transparent',
  };
  const fg: Record<Variant, string> = {
    primary: colors.onPrimary,
    secondary: colors.text,
    danger: colors.confidenceLow,
    ghost: colors.accent,
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={compact ? 8 : 0}
      style={({ pressed }) => [
        styles.base,
        compact && styles.compact,
        {
          backgroundColor: bg[variant],
          borderColor: variant === 'secondary' ? colors.border : bg[variant],
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      <Text style={[styles.label, compact && styles.compactLabel, { color: fg[variant] }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compact: { minHeight: 36, paddingHorizontal: 12, borderRadius: 10 },
  label: { fontSize: 16, fontWeight: '600' },
  compactLabel: { fontSize: 14 },
});
