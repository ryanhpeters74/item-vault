import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '@/theme/useTheme';
import { setApiKey } from '@/vision/credentials';
import { Button } from './Button';

/**
 * Enter the Anthropic API key in place, so identification can be set up without leaving
 * the capture. The key goes straight to secure store; it is never shown again.
 */
export function ApiKeyPrompt({ onSaved }: { onSaved: () => void }) {
  const { colors } = useTheme();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await setApiKey(value);
      setValue('');
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text style={{ color: colors.text }}>
        Paste an Anthropic API key from console.anthropic.com. It is stored only on this device, in its secure keystore.
      </Text>
      <TextInput
        value={value}
        onChangeText={setValue}
        placeholder="sk-ant-…"
        placeholderTextColor={colors.textMuted}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel="Anthropic API key"
        style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surface }]}
      />
      {error ? <Text style={{ color: colors.confidenceLow }}>{error}</Text> : null}
      <Button label={saving ? 'Saving…' : 'Save key'} onPress={() => void save()} disabled={saving || !/\S/.test(value)} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 16 },
});
