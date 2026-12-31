import { Stack } from 'expo-router';
import { useEffect } from 'react';

import { CountsProvider, useCounts } from '@/components/social';
import { colors } from '@/components/ui';
import { ModeProvider } from '@/lib/mode';
import { listenForTaps, registerForPush, setAppBadge } from '@/lib/push';

export const unstable_settings = { anchor: '(tabs)' };

export default function AppLayout() {
  return (
    <ModeProvider>
      <CountsProvider>
        <PushSetup />
        <AppStack />
      </CountsProvider>
    </ModeProvider>
  );
}

/** Registers this phone for notifications and opens the right screen when one is tapped. */
function PushSetup() {
  const { notifications, messages } = useCounts();
  useEffect(() => {
    registerForPush();
    return listenForTaps();
  }, []);
  useEffect(() => {
    setAppBadge(notifications + messages);
  }, [notifications, messages]);
  return null;
}

function AppStack() {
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
      <Stack.Screen name="apply" options={{ title: 'Apply to drive' }} />
      <Stack.Screen name="edit-profile" options={{ title: 'Edit profile' }} />
      <Stack.Screen name="user/[id]" options={{ title: 'Profile' }} />
      <Stack.Screen name="rate" options={{ title: 'Rate your trip' }} />
      <Stack.Screen name="chat/[bookingId]" options={{ title: 'Chat' }} />
      <Stack.Screen name="inbox" options={{ title: 'Messages' }} />
      <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
      <Stack.Screen name="wallet" options={{ title: 'Wallet' }} />
      <Stack.Screen name="admin/[id]" options={{ title: 'Application' }} />
      <Stack.Screen name="post-request" options={{ title: 'Post a request' }} />
      <Stack.Screen name="my-request/[id]" options={{ title: 'My request' }} />
      <Stack.Screen name="requests" options={{ title: 'Ride requests' }} />
      <Stack.Screen name="request/[id]" options={{ title: 'Ride request' }} />
    </Stack>
  );
}
