import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useDatabase } from '@/db/DatabaseProvider';
import { useTheme } from '@/theme/useTheme';

/** Phase 1 placeholder: proves the database opens and migrates. The catalog arrives in Phase 3. */
export default function Home() {
  const db = useDatabase();
  const theme = useTheme();
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    db.get<{ n: number }>('SELECT COUNT(*) AS n FROM items')
      .then((r) => setCount(r?.n ?? 0))
      .catch((e: unknown) => console.warn('Count failed', e));
  }, [db]);

  return (
    <View style={[styles.center, { backgroundColor: theme.colors.background }]}>
      <Text style={[styles.title, { color: theme.colors.text }]}>Hubertech ItemVault</Text>
      <Text style={{ color: theme.colors.textMuted }}>
        {count === null ? 'Opening catalog…' : `${count} item${count === 1 ? '' : 's'} cataloged`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  title: { fontSize: 22, fontWeight: '600' },
});
