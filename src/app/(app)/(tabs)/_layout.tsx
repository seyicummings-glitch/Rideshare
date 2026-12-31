import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';

import { HeaderIcons, useCounts } from '@/components/social';
import { colors } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useMode } from '@/lib/mode';

type IconName = keyof typeof Ionicons.glyphMap;
const icon = (name: IconName) => ({ color, size }: { color: ColorValue; size: number }) => <Ionicons name={name} color={color as string} size={size} />;

export default function TabsLayout() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const { mode } = useMode();
  const { messages } = useCounts();
  const driver = mode === 'driver';
  // Passengers: Find a ride, My trips, Profile. Drivers: Dashboard, My rides, Messages, Profile.
  const show = (visible: boolean) => (visible ? undefined : null);
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: '#0D1222', borderTopColor: colors.border },
        tabBarLabelStyle: { fontWeight: '600' },
        sceneStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.bg },
        headerTitleStyle: { color: colors.text, fontSize: 22, fontWeight: '700' },
        headerRight: () => <HeaderIcons />,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Find a ride', tabBarIcon: icon('search'), href: show(!driver) }} />
      <Tabs.Screen name="trips" options={{ title: 'My trips', tabBarIcon: icon('ticket-outline'), href: show(!driver) }} />
      <Tabs.Screen name="dashboard" options={{ title: 'Dashboard', tabBarIcon: icon('home-outline'), headerShown: false, href: show(driver) }} />
      <Tabs.Screen name="drive" options={{ title: driver ? 'My rides' : 'Become a driver', tabBarIcon: icon('car-outline'), href: show(driver) }} />
      <Tabs.Screen
        name="messages"
        options={{ title: 'Messages', tabBarIcon: icon('chatbubbles-outline'), tabBarBadge: messages || undefined, href: show(driver) }}
      />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-outline') }} />
      <Tabs.Screen
        name="admin"
        options={{ title: 'Admin', tabBarIcon: icon('shield-checkmark-outline'), href: isAdmin ? undefined : null }}
      />
    </Tabs>
  );
}
