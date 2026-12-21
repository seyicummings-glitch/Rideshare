import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Avatar, useCounts } from '@/components/social';
import { Button, Card, Chip, colors, confirm, s, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { driverStatusText, type PendingRating } from '@/lib/models';

export default function ProfileScreen() {
  const { profile, logout, deleteAccount } = useAuth();
  const { messages, notifications } = useCounts();
  const [toRate, setToRate] = useState(0);

  useFocusEffect(
    useCallback(() => {
      api
        .get<PendingRating[]>('/ratings/pending')
        .then((list) => setToRate(list.length))
        .catch(() => undefined);
    }, []),
  );

  if (!profile) return null;

  const remove = async () => {
    const ok = await confirm(
      'Delete your account?',
      'Your upcoming rides and bookings will be cancelled. Your data is kept for 1 year for safety reasons, then deleted.',
      'Delete',
    );
    if (ok) await deleteAccount();
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center', marginBottom: 20 }}>
        <Avatar name={profile.full_name} url={profile.avatar_url} size={96} onPress={() => router.push('/edit-profile')} />
        <Text style={{ fontSize: 24, fontWeight: '700', marginTop: 8, color: colors.text }}>{profile.full_name}</Text>
        <Text style={s.muted}>{profile.email}</Text>
        {profile.bio ? <Text style={[s.body, { textAlign: 'center', marginTop: 8, color: colors.muted }]}>{profile.bio}</Text> : null}
        <View style={{ marginTop: 10 }}>
          <Chip
            text={profile.rating_count === 0 ? 'No ratings yet' : `★ ${profile.rating_avg.toFixed(1)} · ${profile.rating_count} ratings`}
            tone="good"
          />
        </View>
      </View>

      <Card>
        <Row icon="create-outline" title="Edit profile" sub="Photo, name, phone and about me" onPress={() => router.push('/edit-profile')} />
        <Row icon="eye-outline" title="See my public profile" sub="What other members see" onPress={() => router.push(`/user/${profile.id}`)} />
        <Row icon="wallet-outline" title="Wallet" sub="Cash earned and spent" onPress={() => router.push('/wallet')} />
        <Row icon="chatbubbles-outline" title="Messages" sub="Chats with drivers and passengers" count={messages} onPress={() => router.push('/inbox')} />
        <Row icon="notifications-outline" title="Notifications" count={notifications} onPress={() => router.push('/notifications')} />
        <Row icon="star-outline" title="Rate your trips" sub={toRate ? `${toRate} waiting for your rating` : 'Nothing to rate right now'} count={toRate} onPress={() => router.push('/rate')} />
      </Card>

      <Card>
        <Row icon="shield-checkmark-outline" title="Identity" sub="Selfie verified" />
        <Row icon="id-card-outline" title="Driver" sub={driverStatusText[profile.driver_status] ?? profile.driver_status} />
        {profile.phone ? <Row icon="call-outline" title="Phone" sub={profile.phone} /> : null}
      </Card>

      <Button title="Log out" variant="outline" icon="log-out-outline" onPress={logout} />
      <Button title="Delete account" variant="danger" icon="trash-outline" onPress={remove} />
    </Screen>
  );
}

function Row({ icon, title, sub, count = 0, onPress }: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  sub?: string;
  count?: number;
  onPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.row, { paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={22} color={colors.brand} style={{ marginRight: 12 }} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, color: colors.text }}>{title}</Text>
        {sub ? <Text style={s.muted}>{sub}</Text> : null}
      </View>
      {count > 0 && (
        <View style={{ backgroundColor: colors.danger, borderRadius: 10, minWidth: 20, height: 20, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, marginRight: 6 }}>
          <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>{count}</Text>
        </View>
      )}
      {onPress && <Ionicons name="chevron-forward" size={18} color={colors.muted} />}
    </Pressable>
  );
}
