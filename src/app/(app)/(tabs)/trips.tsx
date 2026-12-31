import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Text, View } from 'react-native';

import { RideCard } from '@/components/RideCard';
import { Button, Card, Chip, colors, Empty, ErrorView, Loading, s, useLoad } from '@/components/ui';
import { Segments } from '@/components/Segments';
import { api } from '@/lib/api';
import { useMode } from '@/lib/mode';
import { agoText, bookingStatusText, moneyText, requestStatusText, type Booking, type RideRequest } from '@/lib/models';

/** Rides I booked as a passenger. */
export default function TripsScreen() {
  const [tab, setTab] = useState(0);
  const upcoming = tab === 0;
  const { data, error, loading, reload } = useLoad(() => api.get<Booking[]>('/bookings/mine', { upcoming }), [upcoming]);
  const { mode } = useMode();
  if (mode === 'driver') return <Redirect href="/dashboard" />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Segments options={['Upcoming', 'History', 'Requests']} selected={tab} onSelect={setTab} />
      {tab === 2 ? (
        <MyRequests />
      ) : loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorView error={error} onRetry={reload} />
      ) : (
        <FlatList
          contentContainerStyle={{ padding: 16 }}
          data={(data ?? []).filter((b) => b.ride)}
          keyExtractor={(b) => b.id}
          refreshing={loading}
          onRefresh={reload}
          ListEmptyComponent={
            <Empty icon="ticket-outline" text={upcoming ? 'No upcoming trips.\nFind a ride to get started.' : 'No past trips yet.'} />
          }
          renderItem={({ item }) => (
            <RideCard
              ride={item.ride!}
              onPress={() => router.push(`/ride/${item.ride_id}`)}
              footer={
                <View style={[s.row, { gap: 8 }]}>
                  <Chip text={bookingStatusText[item.status] ?? item.status} tone={item.status === 'confirmed' ? 'good' : 'neutral'} />
                  <Chip text={`${item.seats} seat${item.seats > 1 ? 's' : ''}`} />
                </View>
              }
            />
          )}
        />
      )}
    </View>
  );
}

/** Trips the passenger asked drivers for. */
function MyRequests() {
  const { data, error, loading, reload } = useLoad(() => api.get<RideRequest[]>('/ride-requests/mine'));
  if (loading && !data) return <Loading />;
  if (error) return <ErrorView error={error} onRetry={reload} />;
  return (
    <FlatList
      contentContainerStyle={{ padding: 16 }}
      data={data ?? []}
      keyExtractor={(r) => r.id}
      refreshing={loading}
      onRefresh={reload}
      ListHeaderComponent={<Button title="Post a new request" icon="megaphone-outline" variant="outline" onPress={() => router.push('/post-request')} />}
      ListEmptyComponent={<Empty icon="megaphone-outline" text={'No requests yet.\nPost one and drivers near you can take it.'} />}
      renderItem={({ item }) => (
        <Card onPress={() => router.push(`/my-request/${item.id}`)}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={{ color: colors.text, fontWeight: '600', fontSize: 16 }}>Asked {agoText(item.created_at)}{agoText(item.created_at) === 'just now' ? '' : ' ago'}</Text>
            {item.price_per_seat != null && item.currency ? (
              <Text style={{ color: colors.brand, fontWeight: '700' }}>{moneyText(item.price_per_seat, item.currency)}</Text>
            ) : null}
          </View>
          <Text style={[s.body, { marginTop: 6 }]} numberOfLines={1}>
            {item.origin.name} → {item.destination.name}
          </Text>
          <View style={[s.row, { gap: 8, marginTop: 8 }]}>
            <Chip text={requestStatusText[item.status] ?? item.status} tone={item.status === 'matched' ? 'good' : item.status === 'open' ? 'neutral' : 'bad'} />
            {item.status === 'open' && item.offer_count > 0 && <Chip text={`${item.offer_count} price${item.offer_count > 1 ? 's' : ''} from drivers`} tone="good" />}
          </View>
        </Card>
      )}
    />
  );
}
