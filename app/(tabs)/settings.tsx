import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { useDatabase } from '@/db/DatabaseProvider';
import { clearLastLocation, getLastLocation } from '@/db/settingsRepo';
import type { Location } from '@/schemas/item';
import { useTheme } from '@/theme/useTheme';
import { deleteApiKey, getApiKey, setApiKey } from '@/vision/credentials';
import { describeVisionError } from '@/vision/errors';
import { createVisionProvider, DEFAULT_VISION_CONFIG, getVisionConfig, setVisionConfig } from '@/vision/registry';

type Notice = { tone: 'ok' | 'error' | 'info'; text: string } | null;

/** Anthropic API key (secure store), model, connection test, and the remembered room. */
export default function SettingsScreen() {
  const db = useDatabase();
  const { colors } = useTheme();
  // The tab bar clears the bottom; in landscape the navigation bar can sit at either side.
  const insets = useSafeAreaInsets();
  const [savedModel, setSavedModel] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const [keySaved, setKeySaved] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [lastLocation, setLastLocationState] = useState<Location | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [testing, setTesting] = useState(false);
  const testAbort = useRef<AbortController | null>(null);

  useFocusEffect(
    useCallback(() => {
      Promise.all([getVisionConfig(db), getApiKey(), getLastLocation(db)])
        .then(([config, key, location]) => {
          setSavedModel(config.model);
          setModel((m) => (m === '' ? config.model : m));
          setKeySaved(key !== null);
          setLastLocationState(location);
          setLoadError(null);
        })
        .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : String(e)));
      return () => testAbort.current?.abort();
    }, [db]),
  );

  if (loadError) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.confidenceLow }} selectable>
          Settings could not be loaded: {loadError}
        </Text>
      </View>
    );
  }
  if (savedModel === null) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  const fail = (what: string, e: unknown) =>
    setNotice({ tone: 'error', text: `${what}: ${e instanceof Error ? e.message : String(e)}` });

  const saveKey = async () => {
    try {
      await setApiKey(keyInput);
      setKeyInput('');
      setKeySaved(true);
      setNotice({ tone: 'ok', text: 'The API key is saved in this device’s secure storage.' });
    } catch (e) {
      fail('Could not save the key', e);
    }
  };

  const removeKey = async () => {
    try {
      await deleteApiKey();
      setKeySaved(false);
      setNotice({ tone: 'info', text: 'The API key was removed from this device.' });
    } catch (e) {
      fail('Could not remove the key', e);
    }
  };

  const saveModel = async (value: string) => {
    if (!/\S/.test(value)) {
      setNotice({ tone: 'error', text: 'The model name must not be blank.' });
      return;
    }
    try {
      await setVisionConfig(db, { model: value });
      setSavedModel(value.trim());
      setModel(value.trim());
      setNotice({ tone: 'ok', text: `Items will be identified with ${value.trim()}.` });
    } catch (e) {
      fail('Could not save the model', e);
    }
  };

  const test = async () => {
    testAbort.current?.abort();
    const controller = new AbortController();
    testAbort.current = controller;
    setTesting(true);
    setNotice(null);
    try {
      const v = await createVisionProvider({ model: savedModel }, { getApiKey }).validateConfig({ signal: controller.signal });
      if (v.ok) setNotice({ tone: 'ok', text: `Connection works: the key was accepted and ${savedModel} is available.` });
      else if (v.error.kind !== 'aborted') {
        const d = describeVisionError(v.error);
        setNotice({ tone: 'error', text: `${d.title}. ${d.detail}` });
      }
    } finally {
      setTesting(false);
    }
  };

  const forgetRoom = async () => {
    try {
      await clearLastLocation(db);
      setLastLocationState(null);
      setNotice({ tone: 'info', text: 'The next item will start with an empty location.' });
    } catch (e) {
      fail('Could not clear the room', e);
    }
  };

  const tone = (t: 'ok' | 'error' | 'info') => (t === 'error' ? colors.confidenceLow : t === 'ok' ? colors.accent : colors.textMuted);
  const inputStyle = [styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surface }];

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={[styles.content, { paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right }]} keyboardShouldPersistTaps="handled">
        {notice ? (
          <Text style={[styles.notice, { color: tone(notice.tone), borderColor: tone(notice.tone) }]} accessibilityRole="alert" selectable>
            {notice.text}
          </Text>
        ) : null}

        <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
          Anthropic API key
        </Text>
        <Text style={{ color: keySaved ? colors.accent : colors.textMuted }}>
          {keySaved ? 'A key is saved on this device.' : 'No key saved yet. AI identification needs one; manual entry does not.'}
        </Text>
        <TextInput
          value={keyInput}
          onChangeText={setKeyInput}
          placeholder={keySaved ? 'Paste a new key to replace it' : 'Paste your key (sk-ant-…)'}
          placeholderTextColor={colors.textMuted}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="password"
          importantForAutofill="no"
          accessibilityLabel="Anthropic API key"
          style={inputStyle}
        />
        <View style={styles.row}>
          <Button label="Save key" onPress={() => void saveKey()} disabled={keyInput.trim() === ''} style={styles.flex} />
          {keySaved ? <Button variant="danger" label="Remove" onPress={() => void removeKey()} /> : null}
        </View>
        <Text style={[styles.help, { color: colors.textMuted }]}>
          Create a key at console.anthropic.com. It is stored only in this device’s secure keystore and is never written to
          the catalog, backups, exports or logs.
        </Text>

        <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
          Model
        </Text>
        <TextInput
          value={model}
          onChangeText={setModel}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Claude model"
          style={inputStyle}
        />
        <View style={styles.row}>
          <Button
            label={model.trim() === savedModel ? 'Saved' : 'Save model'}
            onPress={() => void saveModel(model)}
            disabled={model.trim() === savedModel}
            style={styles.flex}
          />
          {savedModel !== DEFAULT_VISION_CONFIG.model ? (
            <Button variant="secondary" label="Use default" onPress={() => void saveModel(DEFAULT_VISION_CONFIG.model)} />
          ) : null}
        </View>
        <Text style={[styles.help, { color: colors.textMuted }]}>Default: {DEFAULT_VISION_CONFIG.model}.</Text>

        {testing ? (
          <View style={styles.row}>
            <ActivityIndicator color={colors.primary} />
            <Text style={{ color: colors.textMuted }}>Checking the key and model…</Text>
          </View>
        ) : (
          <Button variant="secondary" label="Test connection" onPress={() => void test()} disabled={!keySaved} />
        )}

        <Text style={[styles.heading, { color: colors.text }]} accessibilityRole="header">
          Current room
        </Text>
        <Text style={{ color: colors.textMuted }}>
          {lastLocation
            ? `New items start in ${lastLocation.room}${lastLocation.spot ? ` — ${lastLocation.spot}` : ''}, the location of the last item saved.`
            : 'New items start with an empty location. After you save one, its room is remembered for the next.'}
        </Text>
        {lastLocation ? <Button variant="secondary" label="Forget current room" onPress={() => void forgetRoom()} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  content: { padding: 16, gap: 10, paddingBottom: 32 },
  heading: { fontSize: 18, fontWeight: '700', marginTop: 12 },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  help: { fontSize: 13 },
  notice: { borderWidth: 1, borderRadius: 10, padding: 10 },
});
