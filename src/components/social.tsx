import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Image, Pressable, Text, View } from 'react-native';

import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { colors, s } from './ui';

const initials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

/** A round profile photo, or gold initials when there is no photo. */
export function Avatar({ name, url, size = 44, onPress }: { name: string; url?: string | null; size?: number; onPress?: () => void }) {
  const circle = { width: size, height: size, borderRadius: size / 2 };
  const body = url ? (
    <Image source={{ uri: url }} style={[circle, { borderWidth: 1.5, borderColor: colors.brand }]} />
  ) : (
    <View style={[circle, { backgroundColor: colors.brandLight, borderWidth: 1.5, borderColor: colors.brand, alignItems: 'center', justifyContent: 'center' }]}>
      <Text style={{ color: colors.brand, fontWeight: '800', fontSize: size * 0.38 }}>{initials(name || '?')}</Text>
    </View>
  );
  return onPress ? (
    <Pressable onPress={onPress} hitSlop={6}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

/** Five stars. With `onChange` they can be tapped. */
export function Stars({ value, size = 18, onChange }: { value: number; size?: number; onChange?: (n: number) => void }) {
  return (
    <View style={s.row}>
      {[1, 2, 3, 4, 5].map((n) => {
        const name = value >= n ? 'star' : value >= n - 0.5 ? 'star-half' : 'star-outline';
        const star = <Ionicons name={name} size={size} color={colors.brand} style={{ marginRight: onChange ? 8 : 2 }} />;
        return onChange ? (
          <Pressable key={n} onPress={() => onChange(n)} hitSlop={4}>
            {star}
          </Pressable>
        ) : (
          <View key={n}>{star}</View>
        );
      })}
    </View>
  );
}

// ---- unread counts ---------------------------------------------------------------

type Counts = { notifications: number; messages: number };
type CountsValue = Counts & { refresh: () => Promise<void> };

const CountsContext = createContext<CountsValue>({ notifications: 0, messages: 0, refresh: async () => {} });

/** Keeps the badge numbers fresh: on start, every 30 s, and when the app comes back. */
export function CountsProvider({ children }: { children: ReactNode }) {
  const { stage } = useAuth();
  const [counts, setCounts] = useState<Counts>({ notifications: 0, messages: 0 });

  const refresh = useCallback(async () => {
    if (stage !== 'active') return;
    try {
      setCounts(await api.get<Counts>('/notifications/counts'));
    } catch {
      // Badges are a nice extra; ignore a failed refresh.
    }
  }, [stage]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 30000);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && refresh());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [refresh]);

  const value = useMemo(() => ({ ...counts, refresh }), [counts, refresh]);
  return <CountsContext.Provider value={value}>{children}</CountsContext.Provider>;
}

export const useCounts = () => useContext(CountsContext);

/** Refresh the badges whenever a screen comes into view. */
export function useRefreshCountsOnFocus() {
  const { refresh } = useCounts();
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );
}

function Badge({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <View style={{ position: 'absolute', top: -4, right: -6, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
      <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{n > 99 ? '99+' : n}</Text>
    </View>
  );
}

/** Chat and bell buttons for the top-right of the tab screens. */
export function HeaderIcons() {
  const { notifications, messages } = useCounts();
  return (
    <View style={[s.row, { gap: 18, marginRight: 16 }]}>
      <Pressable onPress={() => router.push('/inbox')} hitSlop={8} accessibilityLabel="Messages">
        <Ionicons name="chatbubbles-outline" size={24} color={colors.text} />
        <Badge n={messages} />
      </Pressable>
      <Pressable onPress={() => router.push('/notifications')} hitSlop={8} accessibilityLabel="Notifications">
        <Ionicons name="notifications-outline" size={24} color={colors.text} />
        <Badge n={notifications} />
      </Pressable>
    </View>
  );
}
