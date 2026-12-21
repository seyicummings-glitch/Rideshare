import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { FlatList, Text, View } from 'react-native';

import { RideCard } from '@/components/RideCard';
import { Button, Card, colors, ErrorView, Loading, s, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import type { Place, Ride } from '@/lib/models';
import { requestRideNow } from '@/lib/requestRide';

const SEARCH_DAYS = 30;

/** Upcoming rides on the chosen route, soonest first, plus "request a ride now". */
export default function ResultsScreen() {
  const params = useLocalSearchParams<{ from: string; to: string; seats: string }>();
  const from: Place = JSON.parse(params.from);
  const to: Place = JSON.parse(params.to);
  const seats = Number(params.seats) || 1;

  const { data, error, loading, reload } = useLoad(() =>
    api.get<Ride[]>('/rides/search', {
      from_lat: from.lat,
      from_lng: from.lng,
      to_lat: to.lat,
      to_lng: to.lng,
      seats,
      radius_km: 10,
      departure_to: new Date(Date.now() + SEARCH_DAYS * 86400000).toISOString(),
    }),
  );

  const short = (p: Place) => p.name.split(',')[0];
  const found = data?.length ?? 0;

  const askDrivers = (
    <Card style={{ borderColor: colors.brand }}>
      <View style={s.row}>
        <Ionicons name="megaphone-outline" size={22} color={colors.brand} style={{ marginRight: 10 }} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>Need to go now?</Text>
          <Text style={s.muted}>
            Request a ride from {short(from)} to {short(to)}. Every driver near you sees it and sends a price.
          </Text>
        </View>
      </View>
      <Button title="Request a ride now" icon="hand-left-outline" onPress={() => requestRideNow(from, to, seats)} />
    </Card>
  );

  return (
    <>
      <Stack.Screen options={{ title: `${short(from)} → ${short(to)}` }} />
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorView error={error} onRetry={reload} />
      ) : (
        <FlatList
          style={{ backgroundColor: colors.bg }}
          contentContainerStyle={{ padding: 16 }}
          data={data ?? []}
          keyExtractor={(r) => r.id}
          refreshing={loading}
          onRefresh={reload}
          ListHeaderComponent={
            <>
              {askDrivers}
              <Text style={[s.h2, { marginTop: 8 }]}>
                {found ? `${found} ride${found > 1 ? 's' : ''} on this route` : 'Rides on this route'}
              </Text>
            </>
          }
          ListEmptyComponent={
            <Text style={[s.muted, { textAlign: 'center', marginTop: 12 }]}>
              {'No drivers have posted this route yet.\nUse "Request a ride now" above.'}
            </Text>
          }
          renderItem={({ item }) => <RideCard ride={item} onPress={() => router.push(`/ride/${item.id}`)} />}
        />
      )}
    </>
  );
}
