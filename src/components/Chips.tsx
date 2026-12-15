import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme/useTheme';

interface Props<T extends string> {
  options: readonly T[];
  /** null = nothing selected. */
  value: T | null;
  onChange: (value: T) => void;
  label?: (value: T) => string;
  accessibilityLabel: string;
  /** When given, tapping the selected chip again clears the choice (for filters). */
  onClear?: () => void;
}

/** Wrapping row of single-choice chips, for lists too long for a segmented control. */
export function Chips<T extends string>({ options, value, onChange, label = (v) => v, accessibilityLabel, onClear }: Props<T>) {
  const { colors } = useTheme();
  return (
    <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel}>
      {options.map((o) => {
        const selected = o === value;
        return (
          <Pressable
            key={o}
            onPress={() => (selected && onClear ? onClear() : onChange(o))}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            hitSlop={4}
            style={[
              styles.chip,
              { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary : colors.surface },
            ]}
          >
            <Text style={{ color: selected ? colors.onPrimary : colors.text, fontWeight: selected ? '700' : '500' }}>{label(o)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, minHeight: 34, justifyContent: 'center' },
});
