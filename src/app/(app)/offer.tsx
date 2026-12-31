import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { DateField, PlaceField, TimePicker } from '@/components/pickers';
import { Button, colors, ErrorView, Field, Loading, s, Screen, Stepper, Toggle, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { whenText, type Place, type Vehicle } from '@/lib/models';

export default function OfferRideScreen() {
  const { data: vehicles, error, loading, reload } = useLoad(() => api.get<Vehicle[]>('/driver/vehicles'));
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [when, setWhen] = useState(() => {
    const d = new Date(Date.now() + 60 * 60 * 1000);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), 0);
  });
  const [seats, setSeats] = useState(3);
  const [price, setPrice] = useState('100');
  const [instant, setInstant] = useState(true);
  const [notes, setNotes] = useState('');

  if (loading && !vehicles) return <Loading />;
  if (error || !vehicles) return <ErrorView error={error} onRetry={reload} />;

  const vehicle = vehicles.find((v) => v.id === vehicleId) ?? vehicles[0];
  const maxSeats = vehicle?.seats ?? 1;

  const publish = async () => {
    if (!vehicle) return router.push('/add-vehicle');
    if (!from || !to) return Alert.alert('Almost there', 'Choose the start and the destination.');
    const value = Number(price.replace(',', '.'));
    if (!Number.isFinite(value) || value < 0) return Alert.alert('Price', 'Enter a valid price.');
    await api.post('/rides', {
      vehicle_id: vehicle.id,
      origin: from,
      destination: to,
      departure_at: when.toISOString(),
      seats: Math.min(seats, maxSeats),
      price_per_seat: value,
      currency: 'TRY',
      instant_booking: instant,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
    Alert.alert('Published! 🚗', 'Your ride is now visible to passengers.');
    router.back();
  };

  return (
    <Screen>
      <PlaceField label="Leaving from" value={from} onChange={setFrom} other={to} otherLabel={'your "Going to" place'} icon="radio-button-on" />
      <PlaceField label="Going to" value={to} onChange={setTo} myLocation={false} other={from} otherLabel={'your "Leaving from" place'} />
      <DateField label="Departure date" value={when} onChange={setWhen} min={new Date()} max={new Date(Date.now() + 90 * 86400000)} />
      <TimePicker value={when} onChange={setWhen} />
      <Text style={[s.muted, { marginBottom: 14 }]}>Departure: {whenText(when)}</Text>

      <Text style={s.label}>Vehicle</Text>
      <View style={{ marginBottom: 14 }}>
        {vehicles.map((v) => (
          <Pressable
            key={v.id}
            onPress={() => setVehicleId(v.id)}
            style={[s.input, { marginBottom: 8, borderColor: v.id === vehicle?.id ? colors.brand : colors.border, borderWidth: v.id === vehicle?.id ? 2 : 1 }]}
          >
            <Text style={{ fontSize: 16, color: colors.text }}>
              {v.color} {v.make} {v.model} ({v.plate})
            </Text>
          </Pressable>
        ))}
      </View>

      <Stepper label="Seats offered" value={Math.min(seats, maxSeats)} min={1} max={maxSeats} onChange={setSeats} />
      <Field label="Price per seat (TRY)" value={price} onChangeText={setPrice} keyboardType="decimal-pad" />
      <Toggle
        value={instant}
        onChange={setInstant}
        label="Instant booking"
        sub={instant ? 'Passengers are confirmed right away' : 'You approve each request'}
      />
      <Field label="Notes (optional)" value={notes} onChangeText={setNotes} maxLength={500} multiline placeholder="e.g. small bags only, no smoking" />
      <Button title="Publish ride" onPress={publish} />
    </Screen>
  );
}
