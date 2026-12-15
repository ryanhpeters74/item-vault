import * as SecureStore from 'expo-secure-store';

/**
 * The Anthropic API key lives ONLY in expo-secure-store (iOS Keychain / Android Keystore).
 * It is never written to SQLite, backups, exports or logs.
 */

const KEY = 'iv.secret.anthropic';

export async function getApiKey(): Promise<string | null> {
  return SecureStore.getItemAsync(KEY);
}

export async function setApiKey(value: string): Promise<void> {
  const trimmed = value.trim();
  if (trimmed === '') throw new Error('The API key must not be blank');
  await SecureStore.setItemAsync(KEY, trimmed, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function deleteApiKey(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
}
