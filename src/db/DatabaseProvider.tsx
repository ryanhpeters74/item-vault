import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme/useTheme';
import type { SqlDriver } from './driver';
import { openExpoDriver } from './expoDriver';
import { migrate } from './migrate';

const DatabaseContext = createContext<SqlDriver | null>(null);

type State = { status: 'opening' } | { status: 'ready'; db: SqlDriver } | { status: 'error'; error: Error };

/** Opens and migrates the database before rendering children; shows failures, never hides them. */
export function DatabaseProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'opening' });
  const theme = useTheme();

  useEffect(() => {
    let cancelled = false;
    let opened: SqlDriver | null = null;
    (async () => {
      try {
        opened = await openExpoDriver();
        await migrate(opened);
        if (!cancelled) setState({ status: 'ready', db: opened });
      } catch (e) {
        if (!cancelled) setState({ status: 'error', error: e instanceof Error ? e : new Error(String(e)) });
      }
    })();
    return () => {
      cancelled = true;
      void opened?.close();
    };
  }, []);

  if (state.status === 'ready') {
    return <DatabaseContext.Provider value={state.db}>{children}</DatabaseContext.Provider>;
  }

  return (
    <View style={[styles.center, { backgroundColor: theme.colors.background }]}>
      {state.status === 'opening' ? (
        <ActivityIndicator color={theme.colors.primary} />
      ) : (
        <>
          <Text style={[styles.title, { color: theme.colors.confidenceLow }]}>
            The catalog database could not be opened
          </Text>
          <Text style={{ color: theme.colors.text }}>{state.error.message}</Text>
          {state.error.cause instanceof Error ? (
            <Text style={{ color: theme.colors.textMuted }}>{state.error.cause.message}</Text>
          ) : null}
        </>
      )}
    </View>
  );
}

export function useDatabase(): SqlDriver {
  const db = useContext(DatabaseContext);
  if (!db) throw new Error('useDatabase must be used inside <DatabaseProvider>');
  return db;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  title: { fontSize: 18, fontWeight: '600' },
});
