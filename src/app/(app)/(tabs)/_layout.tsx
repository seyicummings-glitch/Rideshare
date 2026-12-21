import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';

import { HeaderIcons } from '@/components/social';
import { colors } from '@/components/ui';
import { useAuth } from '@/lib/auth';

type IconName = keyof typeof Ionicons.glyphMap;
const icon = (name: IconName) => ({ color, size }: { color: ColorValue; size: number }) => <Ionicons name={name} color={color as string} size={size} />;

export default function TabsLayout() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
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
      <Tabs.Screen name="index" options={{ title: 'Find a ride', tabBarIcon: icon('search') }} />
      <Tabs.Screen name="trips" options={{ title: 'My trips', tabBarIcon: icon('ticket-outline') }} />
      <Tabs.Screen name="drive" options={{ title: 'Drive', tabBarIcon: icon('car-outline') }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-outline') }} />
      <Tabs.Screen
        name="admin"
        options={{ title: 'Admin', tabBarIcon: icon('shield-checkmark-outline'), href: isAdmin ? undefined : null }}
      />
    </Tabs>
  );
}
