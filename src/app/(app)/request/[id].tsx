import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { NavigateButton } from '@/components/googleMap';
import { RideMap } from '@/components/maps';
import { Avatar } from '@/components/social';
import { Button, Card, Chip, colors, ErrorView, Field, Loading, s, Screen, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { agoText, minutesLeft, moneyText, ratingText, requestStatusText, type RideRequest, type Vehicle } from '@/lib/models';

const CURRENCIES = ['TRY', 'EUR', 'USD', 'GBP'] as const;

/** A driver looks at one request and sends their price. */
export default function RequestScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, reload } = useLoad(async () => {
    const [req, vehicles] = await Promise.all([api.get<RideRequest>(`/ride-requests/${id}`), api.get<Vehicle[]>('/driver/vehicles')]);
    return { req, vehicles };
  }, [id]);
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState<(typeof CURRENCIES)[number]>('TRY');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (data && !vehicleId) {
      const fits = data.vehicles.find((v) => v.seats >= data.req.seats);
      setVehicleId(fits?.id ?? data.vehicles[0]?.id ?? null);
    }
  }, [data, vehicleId]);

  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorView error={error} onRetry={reload} />;
  const { req, vehicles } = data;
  const mine = req.my_offer;
  const open = req.status === 'open';

  const send = async () => {
    const amount = Number(price.replace(',', '.'));
    if (!Number.isFinite(amount) || amount < 0) return Alert.alert('Price', 'Write your price per seat.');
    if (!vehicleId) return Alert.alert('Add a car first', 'Add a vehicle in the Drive tab to answer requests.');
    await api.post<RideRequest>(`/ride-requests/${req.id}/offers`, {
      vehicle_id: vehicleId,
      price_per_seat: amount,
      currency,
      ...(message.trim() ? { message: message.trim() } : {}),
    });
    Alert.alert('Price sent', 'The passenger sees it now. You get a notification if they choose you.');
    setPrice('');
    reload();
  };

  const withdraw = async () => {
    if (!mine) return;
    await api.post(`/ride-requests/offers/${mine.id}/withdraw`);
    reload();
  };

  return (
    <Screen>
      <RideMap from={req.origin} to={req.destination} height={190} />
      <Card>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>Needs a ride now · {agoText(req.created_at)}</Text>
          <Chip text={requestStatusText[req.status] ?? req.status} tone={open ? 'good' : 'neutral'} />
        </View>
        <Text style={[s.body, { marginTop: 8 }]}>
          {req.origin.name} → {req.destination.name}
        </Text>
        <Text style={[s.muted, { marginTop: 4 }]}>
          {req.seats} seat{req.seats > 1 ? 's' : ''}
          {req.distance_km != null ? ` · ${req.distance_km} km from you` : ''}
          {open ? ` · closes in ${minutesLeft(req)} min` : ''}
        </Text>
        {req.notes ? <Text style={[s.muted, { marginTop: 4, fontStyle: 'italic' }]}>“{req.notes}”</Text> : null}
      </Card>

      <Card onPress={() => router.push(`/user/${req.passenger.id}`)}>
        <View style={s.row}>
          <Avatar name={req.passenger.full_name} url={req.passenger.avatar_url} size={44} />
          <View style={{ marginLeft: 12, flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: '600', fontSize: 16 }}>{req.passenger.full_name}</Text>
            <Text style={s.muted}>{ratingText(req.passenger)} · See profile</Text>
          </View>
        </View>
      </Card>

      <NavigateButton to={req.origin} label="Directions to the pick-up" />

      {mine && mine.status !== 'withdrawn' && (
        <Card style={{ borderColor: colors.brand }}>
          <Text style={s.muted}>Your offer</Text>
          <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700', marginTop: 2 }}>
            {moneyText(mine.price_per_seat, mine.currency)} per seat · {mine.status === 'pending' ? 'waiting for the passenger' : mine.status === 'accepted' ? 'chosen 🎉' : mine.status}
          </Text>
          {mine.status === 'accepted' && req.ride_id && <Button title="Open the trip" onPress={() => router.push(`/manage/${req.ride_id}`)} />}
          {mine.status === 'pending' && <Button title="Withdraw my offer" variant="outline" onPress={withdraw} />}
        </Card>
      )}

      {open && (
        <>
          {vehicles.length > 1 && (
            <>
              <Text style={s.label}>Car</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                {vehicles.map((v) => {
                  const on = v.id === vehicleId;
                  const fits = v.seats >= req.seats;
                  return (
                    <Pressable
                      key={v.id}
                      disabled={!fits}
                      onPress={() => setVehicleId(v.id)}
                      style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: on ? colors.brand : colors.border, backgroundColor: on ? colors.brandLight : 'transparent', opacity: fits ? 1 : 0.4 }}
                    >
                      <Text style={{ color: on ? colors.brand : colors.text, fontWeight: '600' }}>
                        {v.make} {v.model} · {v.seats} seats
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}
          {vehicles.length === 0 && <Text style={[s.muted, { marginBottom: 8 }]}>Add a car in the Drive tab to answer requests.</Text>}

          <Text style={s.h2}>{mine?.status === 'pending' ? 'Change your price' : 'Your price'}</Text>
          <Card>
            <Field
              label="Price per seat"
              value={price}
              onChangeText={(v) => setPrice(v.replace(/[^0-9.,]/g, ''))}
              keyboardType="decimal-pad"
              placeholder="e.g. 150"
              hint={
                req.seats > 1 && price.trim() && Number.isFinite(Number(price.replace(',', '.')))
                  ? `Total for ${req.seats} seats: ${moneyText(Number(price.replace(',', '.')) * req.seats, currency)}`
                  : 'The passenger pays you in cash.'
              }
            />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: -4, marginBottom: 14 }}>
              {CURRENCIES.map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setCurrency(c)}
                  style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: c === currency ? colors.brand : colors.border, backgroundColor: c === currency ? colors.brandLight : 'transparent' }}
                >
                  <Text style={{ color: c === currency ? colors.brand : colors.text, fontWeight: '600' }}>{c}</Text>
                </Pressable>
              ))}
            </View>
            <Field label="Message (optional)" value={message} onChangeText={setMessage} maxLength={300} placeholder="e.g. I can be there in 10 minutes" />
            <Button title={mine?.status === 'pending' ? 'Send new price' : 'Send my price'} icon="pricetag-outline" onPress={send} disabled={!price.trim() || !vehicleId} />
          </Card>
        </>
      )}
    </Screen>
  );
}
