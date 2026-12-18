import { Stack } from 'expo-router';

import { colors } from '@/components/ui';

export const unstable_settings = { anchor: 'login' };

export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerTintColor: colors.brand, headerShadowVisible: false, headerStyle: { backgroundColor: colors.bg } }}>
      <Stack.Screen name="login" options={{ headerShown: false }} />
      <Stack.Screen name="register" options={{ title: 'Create an account' }} />
      <Stack.Screen name="reset" options={{ title: 'Reset password' }} />
    </Stack>
  );
}
