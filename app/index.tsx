import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { useDatabase } from '@/db/DatabaseProvider';
import { getLastLocation } from '@/db/settingsRepo';
import type { Location } from '@/schemas/item';
import { BOTTOM_CLEARANCE } from '@/theme/layout';
import { useTheme } from '@/theme/useTheme';

/** Placeholder home until the catalog arrives in Phase 3: item count, sticky room, and Scan. */
export default function Home() {
  const db = useDatabase();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [count, setCount] = useState<number | null>(null);
  const [last, setLast] = useState<Location | null>(null);

  useFocusEffect(
    useCallback(() => {
      db.get<{ n: number }>('SELECT COUNT(*) AS n FROM items')
        .then((r) => setCount(r?.n ?? 0))
        .catch((e: unknown) => console.warn('Count failed', e));
      getLastLocation(db)
        .then(setLast)
        .catch((e: unknown) => console.warn('Last location failed', e));
    }, [db]),
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={styles.center}>
        <Text style={[styles.title, { color: colors.text }]}>Hubertech ItemVault</Text>
        <Text style={{ color: colors.textMuted }}>
          {count === null ? 'Opening catalog…' : `${count} item${count === 1 ? '' : 's'} cataloged`}
        </Text>
        {last ? (
          <Text style={{ color: colors.textMuted }}>
            Current room: {last.room}
            {last.spot ? ` — ${last.spot}` : ''}
          </Text>
        ) : null}
      </View>
      <View
        style={[
          styles.bar,
          { paddingBottom: BOTTOM_CLEARANCE + insets.bottom, paddingLeft: 12 + insets.left, paddingRight: 12 + insets.right },
        ]}
      >
        <Button label="Scan an item" onPress={() => router.push('/capture')} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  title: { fontSize: 22, fontWeight: '600' },
  bar: { paddingTop: 12 },
});
