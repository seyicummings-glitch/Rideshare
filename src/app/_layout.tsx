import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { Loading } from '@/components/ui';
import { AuthProvider, useAuth } from '@/lib/auth';

function RootStack() {
  const { stage } = useAuth();
  if (stage === 'loading') return <Loading />;
  return (
    <>
    <StatusBar style="light" />
    <Stack screenOptions={{ headerShown: false }}>
      {/* Only one group is open at a time; the app moves to it by itself. */}
      <Stack.Protected guard={stage === 'active'}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={stage === 'needsFace'}>
        <Stack.Screen name="verify" />
      </Stack.Protected>
      <Stack.Protected guard={stage === 'loggedOut'}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
    </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <RootStack />
    </AuthProvider>
  );
}
