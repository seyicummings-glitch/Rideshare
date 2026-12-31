import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { fetchRoute, routeText, type DrivingRoute } from '@/components/googleMap';
import { PlaceField } from '@/components/pickers';
import { Button, Card, colors, Field, s, Screen, Stepper } from '@/components/ui';
import { api } from '@/lib/api';
import type { Place, RideRequest } from '@/lib/models';

/** Ask for a ride now: places and seats. Drivers nearby answer with their price. */
export default function PostRequestScreen() {
  const params = useLocalSearchParams<{ from?: string; to?: string; seats?: string }>();
  const [from, setFrom] = useState<Place | null>(params.from ? JSON.parse(params.from) : null);
  const [to, setTo] = useState<Place | null>(params.to ? JSON.parse(params.to) : null);
  const [seats, setSeats] = useState(Number(params.seats) || 1);
  const [notes, setNotes] = useState('');
  const [route, setRoute] = useState<DrivingRoute | null>(null);

  useEffect(() => {
    setRoute(null);
    if (!from || !to) return;
    let live = true;
    fetchRoute(from, to)
      .then((r) => live && setRoute(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [from, to]);

  const post = async () => {
    if (!from || !to) return Alert.alert('Almost there', 'Choose where you are and where you are going.');
    const created = await api.post<RideRequest>('/ride-requests', {
      origin: from,
      destination: to,
      seats,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
    router.replace(`/my-request/${created.id}`);
  };

  return (
    <Screen>
      <Text style={[s.muted, { marginBottom: 12 }]}>
        Ask for a ride now. Drivers near you see your request and send their price. You choose the one you like.
      </Text>
      <Card style={{ padding: 18 }}>
        <PlaceField label="Pick me up at" value={from} onChange={setFrom} other={to} otherLabel={'your "Take me to" place'} icon="radio-button-on" />
        <PlaceField label="Take me to" value={to} onChange={setTo} myLocation={false} other={from} otherLabel={'your "Pick me up at" place'} />
        {route && <Text style={[s.muted, { marginTop: -6, marginBottom: 10 }]}>🚗 {routeText(route)}</Text>}
        <Stepper label="Seats" value={seats} min={1} max={8} onChange={setSeats} />
        <Field label="Note for drivers (optional)" value={notes} onChangeText={setNotes} maxLength={300} multiline placeholder="e.g. I am at the main gate, I have one suitcase" />
      </Card>
      <View style={{ backgroundColor: colors.card, borderRadius: 14, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: colors.border }}>
        <Text style={[s.muted, { fontSize: 13 }]}>Your request is for now and stays open for 30 minutes.</Text>
      </View>
      <Button title="Post request" icon="megaphone-outline" onPress={post} disabled={!from || !to} />
    </Screen>
  );
}
