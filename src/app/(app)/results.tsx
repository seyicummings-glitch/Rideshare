import { router, Stack, useLocalSearchParams } from 'expo-router';
import { FlatList } from 'react-native';

import { RideCard } from '@/components/RideCard';
import { colors, Empty, ErrorView, Loading, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { dayText, type Place, type Ride } from '@/lib/models';

export default function ResultsScreen() {
  const params = useLocalSearchParams<{ from: string; to: string; day: string; seats: string }>();
  const from: Place = JSON.parse(params.from);
  const to: Place = JSON.parse(params.to);
  const start = new Date(Number(params.day));
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);

  const { data, error, loading, reload } = useLoad(() =>
    api.get<Ride[]>('/rides/search', {
      from_lat: from.lat,
      from_lng: from.lng,
      to_lat: to.lat,
      to_lng: to.lng,
      seats: params.seats,
      radius_km: 10,
      departure_from: start.toISOString(),
      departure_to: end.toISOString(),
    }),
  );

  return (
    <>
      <Stack.Screen options={{ title: `${dayText(start)} · ${from.name.split(' ')[0]} → ${to.name.split(' ')[0]}` }} />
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
          ListEmptyComponent={<Empty icon="car-outline" text={'No rides on this day yet.\nTry another date.'} />}
          renderItem={({ item }) => <RideCard ride={item} onPress={() => router.push(`/ride/${item.id}`)} />}
        />
      )}
    </>
  );
}
