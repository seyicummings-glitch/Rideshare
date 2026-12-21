import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { RideCard } from '@/components/RideCard';
import { Segments } from '@/components/Segments';
import { Button, Card, Chip, colors, Empty, ErrorView, Loading, s, Screen, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { driverStatusText, rideStatusText, type Ride, type Vehicle } from '@/lib/models';

/** The driver's side: application status, vehicles, and rides I offer. */
export default function DriveScreen() {
  const { refreshProfile } = useAuth();
  const { data: status, error, loading, reload } = useLoad(async () => (await refreshProfile()).driver_status);

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => router.push('/vehicles')} style={{ marginRight: 16 }} hitSlop={10}>
              <Ionicons name="car-sport-outline" size={24} color={colors.brand} />
            </Pressable>
          ),
        }}
      />
      {loading && !status ? (
        <Loading />
      ) : error ? (
        <ErrorView error={error} onRetry={reload} />
      ) : status === 'approved' ? (
        <ApprovedDriver />
      ) : (
        <NotDriverYet status={status ?? 'none'} onCheck={reload} />
      )}
    </>
  );
}

function NotDriverYet({ status, onCheck }: { status: string; onCheck: () => void }) {
  const canApply = ['none', 'rejected', 'needs_info'].includes(status);
  const { data: application } = useLoad(() =>
    status === 'none' ? Promise.resolve(null) : api.get<{ admin_note: string | null }>('/driver/application').catch(() => null),
    [status],
  );
  return (
    <Screen>
      <View style={{ alignItems: 'center', marginTop: 16 }}>
        <View style={{ backgroundColor: colors.brandLight, borderRadius: 48, padding: 20 }}>
          <Ionicons name="id-card-outline" size={52} color={colors.brand} />
        </View>
        <Text style={[s.h2, { fontSize: 22, textAlign: 'center' }]}>{driverStatusText[status] ?? status}</Text>
        {status === 'none' && (
          <Text style={[s.body, { textAlign: 'center' }]}>
            Offer seats in your car and share the cost of your trips. Send a photo of your driving licence – our team
            checks it, usually within a day.
          </Text>
        )}
      </View>
      {application?.admin_note && (
        <Card style={{ marginTop: 16 }}>
          <Text style={s.muted}>Message from our team</Text>
          <Text style={[s.body, { marginTop: 4 }]}>{application.admin_note}</Text>
        </Card>
      )}
      <View style={{ marginTop: 24 }}>
        {canApply ? (
          <Button title={status === 'none' ? 'Become a driver' : 'Send a new application'} onPress={() => router.push('/apply')} />
        ) : (
          <Button title="Check again" variant="outline" onPress={onCheck} />
        )}
      </View>
    </Screen>
  );
}

function ApprovedDriver() {
  const [upcoming, setUpcoming] = useState(true);
  const { data, error, loading, reload } = useLoad(() => api.get<Ride[]>('/rides/mine', { upcoming }), [upcoming]);

  const offer = async () => {
    const vehicles = await api.get<Vehicle[]>('/driver/vehicles');
    if (vehicles.length === 0) {
      router.push('/add-vehicle');
      return;
    }
    router.push('/offer');
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
        <Button title="Offer a ride" icon="add-circle-outline" onPress={offer} />
        <Button title="Ride requests near you" variant="outline" icon="hand-left-outline" onPress={() => router.push('/requests')} />
      </View>
      <Segments options={['Upcoming', 'History']} selected={upcoming ? 0 : 1} onSelect={(i) => setUpcoming(i === 0)} />
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorView error={error} onRetry={reload} />
      ) : (
        <FlatList
          contentContainerStyle={{ padding: 16 }}
          data={data ?? []}
          keyExtractor={(r) => r.id}
          refreshing={loading}
          onRefresh={reload}
          ListEmptyComponent={<Empty icon="map-outline" text={upcoming ? 'No upcoming rides.\nTap "Offer a ride".' : 'No past rides yet.'} />}
          renderItem={({ item }) => (
            <RideCard
              ride={item}
              onPress={() => router.push(`/manage/${item.id}`)}
              footer={
                <Chip
                  text={rideStatusText[item.status] ?? item.status}
                  tone={item.status === 'scheduled' ? 'good' : item.status === 'cancelled' ? 'bad' : 'neutral'}
                />
              }
            />
          )}
        />
      )}
    </View>
  );
}
