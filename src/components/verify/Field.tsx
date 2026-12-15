import { StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native';
import { useTheme } from '@/theme/useTheme';

interface Props {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  keyboardType?: KeyboardTypeOptions;
  flex?: number;
  /** Visually smaller label, for dense rows. */
  dense?: boolean;
  /** On for free text such as provenance, so dictation and spelling help work. */
  autoCorrect?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  error?: string;
}

export function Field({ label, value, onChangeText, placeholder, multiline, keyboardType, flex, dense, autoCorrect = false, autoCapitalize = 'sentences', error }: Props) {
  const { colors } = useTheme();
  return (
    <View style={[styles.wrap, flex !== undefined && { flex }]}>
      <Text style={[styles.label, dense && styles.denseLabel, { color: colors.textMuted }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        multiline={multiline}
        keyboardType={keyboardType}
        accessibilityLabel={label}
        autoCorrect={autoCorrect}
        autoCapitalize={autoCapitalize}
        style={[
          styles.input,
          multiline && styles.multiline,
          { color: colors.text, borderColor: error ? colors.confidenceLow : colors.border, backgroundColor: colors.surface },
        ]}
      />
      {error ? <Text style={{ color: colors.confidenceLow, fontSize: 13, fontWeight: '600' }}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 4, minWidth: 0 },
  label: { fontSize: 13, fontWeight: '600' },
  denseLabel: { fontSize: 11 },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 16,
    minHeight: 42,
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
});
