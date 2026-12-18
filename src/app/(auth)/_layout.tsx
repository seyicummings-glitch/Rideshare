import { Stack } from 'expo-router';

import { night } from '@/components/night';

export const unstable_settings = { anchor: 'welcome' };

export default function AuthLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: night.bg }, animation: 'fade' }} />;
}
