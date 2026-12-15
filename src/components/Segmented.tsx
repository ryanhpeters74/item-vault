import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/theme/useTheme';

interface Option<T extends string | number> {
  value: T;
  label: string;
  accessibilityLabel?: string;
}

interface Props<T extends string | number> {
  options: readonly Option<T>[];
  value: T;
  onChange(value: T): void;
  /** Larger targets, for Cook Mode. */
  large?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

/** A row of mutually exclusive choices (radio group). */
export function Segmented<T extends string | number>({ options, value, onChange, large, disabled, style, accessibilityLabel }: Props<T>) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      style={[styles.row, { borderColor: colors.border, backgroundColor: colors.surface }, style]}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled: !!disabled }}
            accessibilityLabel={o.accessibilityLabel ?? o.label}
            disabled={disabled}
            onPress={() => onChange(o.value)}
            style={[
              styles.option,
              large && styles.large,
              selected && { backgroundColor: colors.primary },
              disabled && { opacity: 0.5 },
            ]}
          >
            <Text
              style={[styles.label, large && styles.largeLabel, { color: selected ? colors.onPrimary : colors.text }]}
              numberOfLines={1}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  option: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  large: { minHeight: 56 },
  label: { fontSize: 15, fontWeight: '600' },
  largeLabel: { fontSize: 20 },
});
