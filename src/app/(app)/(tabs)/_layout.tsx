import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';

import { colors } from '@/components/ui';

type IconName = keyof typeof Ionicons.glyphMap;
const icon = (name: IconName) => ({ color, size }: { color: ColorValue; size: number }) => <Ionicons name={name} color={color as string} size={size} />;

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.brand,
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.bg },
        headerTitleStyle: { color: colors.text, fontSize: 20 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Find a ride', tabBarIcon: icon('search') }} />
      <Tabs.Screen name="trips" options={{ title: 'My trips', tabBarIcon: icon('ticket-outline') }} />
      <Tabs.Screen name="drive" options={{ title: 'Drive', tabBarIcon: icon('car-outline') }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-outline') }} />
    </Tabs>
  );
}
