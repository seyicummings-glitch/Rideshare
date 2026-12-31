import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';

import { MiniScene, night } from '@/components/night';
import { PlaceField } from '@/components/pickers';
import { RideCard } from '@/components/RideCard';
import { Button, Card, colors, s, Screen, Stepper, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Place, Ride } from '@/lib/models';

export default function SearchScreen() {
  const { profile } = useAuth();
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [seats, setSeats] = useState(1);
  const available = useLoad(() => api.get<Ride[]>('/rides/available', { seats }), [seats]);

  const search = () => {
    if (!from || !to) {
      Alert.alert('Almost there', 'Choose where you leave from and where you are going.');
      return;
    }
    router.push({
      pathname: '/results',
      params: {
        from: JSON.stringify(from),
        to: JSON.stringify(to),
        seats: String(seats),
      },
    });
  };

  return (
    <Screen>
      <MiniScene>
        <Text style={{ color: night.muted, fontSize: 15 }}>Hi {profile?.full_name.split(' ')[0]} 👋</Text>
        <Text style={{ color: night.text, fontSize: 24, fontWeight: '800', marginTop: 2 }}>
          Where are you <Text style={{ color: night.gold }}>going?</Text>
        </Text>
      </MiniScene>
      <Card style={{ marginTop: 16, padding: 18 }}>
        <PlaceField label="Leaving from" value={from} onChange={setFrom} other={to} otherLabel={'your "Going to" place'} icon="radio-button-on" />
        <Pressable
          onPress={() => {
            setFrom(to);
            setTo(from);
          }}
          style={{ alignSelf: 'center', marginTop: -6, marginBottom: 4 }}
          hitSlop={10}
        >
          <View style={{ backgroundColor: colors.brandLight, borderRadius: 20, padding: 6 }}>
            <Ionicons name="swap-vertical" size={20} color={colors.brand} />
          </View>
        </Pressable>
        <PlaceField label="Going to" value={to} onChange={setTo} myLocation={false} other={from} otherLabel={'your "Leaving from" place'} />
        <Stepper label="Seats needed" value={seats} min={1} max={8} onChange={setSeats} />
        <Button title="Search rides" icon="search" onPress={search} />
        <Text style={{ color: colors.muted, fontSize: 13, textAlign: 'center', marginTop: 4 }}>
          You will see every ride on this route, and you can also ask all drivers near you for a ride now.
        </Text>
      </Card>

      <View style={[s.row, { justifyContent: 'space-between', marginTop: 22, marginBottom: 8 }]}>
        <Text style={[s.h2, { marginTop: 0, marginBottom: 0 }]}>Available rides</Text>
        {available.loading ? (
          <ActivityIndicator color={colors.brand} />
        ) : (
          <Pressable onPress={available.reload} hitSlop={10}>
            <Ionicons name="refresh" size={20} color={colors.brand} />
          </Pressable>
        )}
      </View>
      {available.error ? (
        <Text style={s.muted}>Could not load rides. Tap refresh to try again.</Text>
      ) : available.data && available.data.length === 0 ? (
        <Text style={s.muted}>No rides posted yet. Search your route above, or request a ride now from the results.</Text>
      ) : (
        (available.data ?? []).map((ride) => (
          <RideCard key={ride.id} ride={ride} onPress={() => router.push(`/ride/${ride.id}`)} />
        ))
      )}
    </Screen>
  );
}
