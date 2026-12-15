import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { CaptureSessionProvider } from '@/capture/CaptureSessionProvider';
import { cleanupOrphanPhotos } from '@/capture/storage';
import { DatabaseProvider, useDatabase } from '@/db/DatabaseProvider';
import { useTheme } from '@/theme/useTheme';

/** Once per launch, before any capture can start: remove photos of abandoned captures. */
function StartupTasks() {
  const db = useDatabase();
  useEffect(() => {
    cleanupOrphanPhotos(db).catch((e: unknown) => {
      console.warn('Photo cleanup failed', e);
    });
  }, [db]);
  return null;
}

export default function RootLayout() {
  const theme = useTheme();
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <DatabaseProvider>
        <StartupTasks />
        <CaptureSessionProvider>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: theme.colors.primary },
              headerTintColor: theme.colors.onPrimary,
              contentStyle: { backgroundColor: theme.colors.background },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="capture/index" options={{ title: 'Photograph item' }} />
            <Stack.Screen name="capture/photo/[id]" options={{ title: 'Crop & rotate' }} />
            <Stack.Screen name="capture/submit" options={{ title: 'Identify' }} />
            <Stack.Screen name="capture/review" options={{ title: 'Verify & save' }} />
            <Stack.Screen name="item/[id]/index" options={{ title: 'Item' }} />
            <Stack.Screen name="item/[id]/edit" options={{ title: 'Verify & edit' }} />
            <Stack.Screen name="export" options={{ title: 'Export' }} />
          </Stack>
        </CaptureSessionProvider>
      </DatabaseProvider>
      <StatusBar style="light" />
    </GestureHandlerRootView>
  );
}
