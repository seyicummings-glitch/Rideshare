import { Stack } from 'expo-router';

import { colors } from '@/components/ui';

export const unstable_settings = { anchor: '(tabs)' };

export default function AppLayout() {
  return (
    <Stack
      screenOptions={{
        headerTintColor: colors.brand,
        headerTitleStyle: { color: colors.text },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.bg },
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="results" options={{ title: 'Rides' }} />
      <Stack.Screen name="ride/[id]" options={{ title: 'Ride details' }} />
      <Stack.Screen name="manage/[id]" options={{ title: 'My ride' }} />
      <Stack.Screen name="offer" options={{ title: 'Offer a ride' }} />
      <Stack.Screen name="vehicles" options={{ title: 'My vehicles' }} />
      <Stack.Screen name="add-vehicle" options={{ title: 'Add vehicle' }} />
      <Stack.Screen name="apply" options={{ title: 'Become a driver' }} />
    </Stack>
  );
}
