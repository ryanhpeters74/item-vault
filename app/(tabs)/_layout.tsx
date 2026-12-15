import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';
import { useTheme } from '@/theme/useTheme';

type IconName = ComponentProps<typeof Ionicons>['name'];
type IconColor = ComponentProps<typeof Ionicons>['color'];

// The tab bar passes a theme color string; ColorValue also allows null and numbers, which Ionicons does not.
const iconColor = (c: ColorValue): IconColor => (c === null || typeof c === 'number' ? undefined : c);

/**
 * Filled glyph when the tab is active, outline when not; color comes from the tab bar tint.
 * (RecipeVault fix: without an explicit tabBarIcon, Android showed no icons at all.)
 */
function tabIcon(active: IconName, inactive: IconName) {
  return function TabIcon({ focused, color, size }: { focused: boolean; color: ColorValue; size: number }) {
    return <Ionicons name={focused ? active : inactive} size={size} color={iconColor(color)} />;
  };
}

/** The tab bar pads itself for Android's navigation bar, so tab screens need no bottom inset. */
export default function TabsLayout() {
  const theme = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: theme.colors.primary },
        headerTintColor: theme.colors.onPrimary,
        tabBarActiveTintColor: theme.colors.accent,
        tabBarInactiveTintColor: theme.colors.textMuted,
        tabBarStyle: { backgroundColor: theme.colors.surface },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Catalog', tabBarIcon: tabIcon('albums', 'albums-outline') }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: tabIcon('settings', 'settings-outline') }} />
    </Tabs>
  );
}
