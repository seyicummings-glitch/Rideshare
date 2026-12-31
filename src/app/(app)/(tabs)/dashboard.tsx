import { Ionicons } from '@expo/vector-icons';
import { Redirect, router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Logo, MiniScene, night } from '@/components/night';
import { Avatar, HeaderIcons, useCounts } from '@/components/social';
import { Button, Card, Chip, colors, s, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useMode } from '@/lib/mode';
import { offerRide } from '@/lib/driver';
import { whenText, type Ride } from '@/lib/models';

type DriverStats = {
  rides_done: number;
  passengers: number;
  distance_km: number;
  rating_avg: number;
  rating_count: number;
  upcoming_rides: number;
  pending_requests: number;
};

const greeting = () => {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
};

const short = (name: string) => name.split(',')[0];

/** The driver's home: numbers, the next ride and quick actions. */
export default function DashboardScreen() {
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const { mode } = useMode();
  const { messages } = useCounts();
  const stats = useLoad(() => api.get<DriverStats>('/driver/stats'));
  const upcoming = useLoad(() => api.get<Ride[]>('/rides/mine', { upcoming: true }));

  if (mode !== 'driver') return <Redirect href="/" />;
  if (!profile) return null;

  const next = upcoming.data?.[0];
  const st = stats.data;
  const refreshing = (stats.loading && !!stats.data) || (upcoming.loading && !!upcoming.data);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 20, paddingTop: insets.top + 8, paddingBottom: 40 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.brand}
          onRefresh={() => {
            stats.reload();
            upcoming.reload();
          }}
        />
      }>
      <View style={[s.row, { justifyContent: 'space-between', marginBottom: 14 }]}>
        <View style={{ alignItems: 'flex-start' }}>
          <Logo size={0.6} />
        </View>
        <HeaderIcons />
      </View>

      <MiniScene height={170}>
        <Text style={{ color: night.muted, fontSize: 16 }}>{greeting()},</Text>
        <Text style={{ color: night.text, fontSize: 28, fontWeight: '800', marginTop: 2 }}>
          {profile.full_name.split(' ')[0]} 👋
        </Text>
        <Text style={{ color: night.gold, fontSize: 15, fontWeight: '600', marginTop: 4 }}>Drive. Share. Earn.</Text>
      </MiniScene>

      <View style={[s.row, { marginTop: 16 }]}>
        <Avatar name={profile.full_name} url={profile.avatar_url} size={56} onPress={() => router.push('/edit-profile')} />
        <View style={[s.row, { marginLeft: 12, backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7 }]}>
          <Ionicons name="shield-checkmark" size={18} color="#3DDC84" style={{ marginRight: 6 }} />
          <Text style={{ color: colors.text, fontWeight: '700' }}>Approved driver</Text>
        </View>
      </View>

      <View style={[s.row, { marginTop: 16, gap: 8 }]}>
        <Stat icon="car-outline" value={st ? String(st.rides_done) : '–'} label="Rides" />
        <Stat icon="people-outline" value={st ? String(st.passengers) : '–'} label="Passengers" />
        <Stat icon="star" value={st ? (st.rating_count ? st.rating_avg.toFixed(1) : 'New') : '–'} label="Rating" />
        <Stat icon="speedometer-outline" value={st ? `${Math.round(st.distance_km)}` : '–'} label="km driven" />
      </View>

      {st && st.pending_requests > 0 && (
        <Card onPress={() => router.navigate('/drive')} style={{ marginTop: 16, borderColor: colors.brand }}>
          <View style={s.row}>
            <Ionicons name="hand-left-outline" size={22} color={colors.brand} style={{ marginRight: 10 }} />
            <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>
              {st.pending_requests} booking request{st.pending_requests > 1 ? 's' : ''} waiting for your answer
            </Text>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </View>
        </Card>
      )}

      <Card style={{ marginTop: 16 }}>
        <View style={[s.row, { justifyContent: 'space-between', marginBottom: 10 }]}>
          <View style={s.row}>
            <Ionicons name="calendar-outline" size={20} color={colors.brand} style={{ marginRight: 8 }} />
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>Upcoming ride</Text>
          </View>
          <Pressable onPress={() => router.navigate('/drive')} hitSlop={10}>
            <Text style={{ color: colors.brand, fontWeight: '700' }}>View all ›</Text>
          </Pressable>
        </View>
        {next ? (
          <>
            <View style={[s.row, { justifyContent: 'space-between', alignItems: 'flex-start' }]}>
              <View style={{ flex: 1 }}>
                <Place icon="radio-button-on" text={short(next.origin.name)} />
                <View style={{ width: 2, height: 10, backgroundColor: colors.border, marginLeft: 8 }} />
                <Place icon="location" text={short(next.destination.name)} />
              </View>
              <Chip
                text={next.seats_available < next.seats_total ? 'Booked' : 'Open'}
                tone={next.seats_available < next.seats_total ? 'good' : 'neutral'}
              />
            </View>
            <View style={[s.row, { marginTop: 10 }]}>
              <Ionicons name="time-outline" size={16} color={colors.muted} style={{ marginRight: 6 }} />
              <Text style={[s.muted, { flex: 1 }]}>{whenText(next.departure_at)}</Text>
              <Ionicons name="people-outline" size={16} color={colors.muted} style={{ marginRight: 6 }} />
              <Text style={s.muted}>
                {next.seats_total - next.seats_available} of {next.seats_total} seats booked
              </Text>
            </View>
            <Button title="View trip details" icon="navigate-outline" variant="outline" onPress={() => router.push(`/manage/${next.id}`)} />
          </>
        ) : (
          <>
            <Text style={s.muted}>{upcoming.loading ? 'Loading…' : 'No upcoming rides. Post one so passengers can book a seat.'}</Text>
            {!upcoming.loading && <Button title="Offer a ride" icon="add-circle-outline" onPress={offerRide} />}
          </>
        )}
      </Card>

      <Text style={[s.h2, { marginTop: 20 }]}>Quick actions</Text>
      <View style={[s.row, { gap: 8 }]}>
        <Action icon="add" label="Offer a ride" onPress={offerRide} />
        <Action icon="hand-left-outline" label="Ride requests" onPress={() => router.push('/requests')} />
      </View>
      <View style={[s.row, { gap: 8, marginTop: 8 }]}>
        <Action icon="chatbubbles-outline" label="Messages" badge={messages} onPress={() => router.navigate('/messages')} />
        <Action icon="wallet-outline" label="Wallet" onPress={() => router.push('/wallet')} />
      </View>
    </ScrollView>
  );
}

function Stat({ icon, value, label }: { icon: keyof typeof Ionicons.glyphMap; value: string; label: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 16, paddingVertical: 12, alignItems: 'center' }}>
      <Ionicons name={icon} size={20} color={colors.brand} />
      <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800', marginTop: 4 }}>{value}</Text>
      <Text style={{ color: colors.muted, fontSize: 12 }}>{label}</Text>
    </View>
  );
}

function Place({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={s.row}>
      <Ionicons name={icon} size={18} color={colors.brand} style={{ marginRight: 8 }} />
      <Text style={{ color: colors.text, fontSize: 17, fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>{text}</Text>
    </View>
  );
}

function Action({ icon, label, onPress, badge = 0 }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; badge?: number }): ReactNode {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [{ flex: 1, backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 16, paddingVertical: 18, alignItems: 'center' }, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={28} color={colors.text} />
      <Text style={{ color: colors.text, fontWeight: '600', marginTop: 8 }}>{label}</Text>
      {badge > 0 && (
        <View style={{ position: 'absolute', top: 8, right: 12, backgroundColor: colors.danger, borderRadius: 10, minWidth: 20, height: 20, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }}>
          <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>{badge}</Text>
        </View>
      )}
    </Pressable>
  );
}
