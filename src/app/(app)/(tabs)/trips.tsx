import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, View } from 'react-native';

import { RideCard } from '@/components/RideCard';
import { Chip, colors, Empty, ErrorView, Loading, s, useLoad } from '@/components/ui';
import { Segments } from '@/components/Segments';
import { api } from '@/lib/api';
import { bookingStatusText, type Booking } from '@/lib/models';

/** Rides I booked as a passenger. */
export default function TripsScreen() {
  const [upcoming, setUpcoming] = useState(true);
  const { data, error, loading, reload } = useLoad(() => api.get<Booking[]>('/bookings/mine', { upcoming }), [upcoming]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Segments
        options={['Upcoming', 'History']}
        selected={upcoming ? 0 : 1}
        onSelect={(i) => setUpcoming(i === 0)}
      />
      {loading && !data ? (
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
