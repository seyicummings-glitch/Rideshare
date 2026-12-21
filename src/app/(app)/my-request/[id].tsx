import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';

import { RideMap } from '@/components/maps';
import { Avatar } from '@/components/social';
import { Button, Card, Chip, colors, confirm, ErrorView, Loading, s, Screen, showError, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { agoText, minutesLeft, moneyText, ratingText, requestStatusText, type RideRequest } from '@/lib/models';

/** The passenger's request: drivers' prices come in here; accept one or cancel. */
export default function MyRequestScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: req, error, loading, reload } = useLoad(() => api.get<RideRequest>(`/ride-requests/${id}`), [id]);

  // New offers show up by themselves while the request is open.
  useEffect(() => {
    if (req?.status !== 'open') return;
    const timer = setInterval(reload, 8000);
    return () => clearInterval(timer);
  }, [req?.status, reload]);

  if (loading && !req) return <Loading />;
  if (error || !req) return <ErrorView error={error} onRetry={reload} />;

  const open = req.status === 'open';
  const pending = req.offers.filter((o) => o.status === 'pending');

  const accept = async (offerId: string, driver: string, price: number, currency: string) => {
    const total = req.seats > 1 ? ` (${moneyText(price * req.seats, currency)} for ${req.seats} seats)` : '';
    const ok = await confirm('Choose this driver?', `${driver} takes you for ${moneyText(price, currency)} per seat${total}. Pay the driver in cash.`, 'Choose');
    if (!ok) return;
    try {
      const result = await api.post<{ ride_id: string }>(`/ride-requests/offers/${offerId}/accept`);
      Alert.alert('Driver on the way 🚗', 'Your ride is booked. You can chat with your driver now.');
      router.replace(`/ride/${result.ride_id}`);
    } catch (e) {
      showError(e);
      reload();
    }
  };

  const decline = async (offerId: string) => {
    try {
      await api.post(`/ride-requests/offers/${offerId}/decline`);
      reload();
    } catch (e) {
      showError(e);
    }
  };

  const cancel = async () => {
    if (await confirm('Cancel request?', 'Drivers will no longer see it.', 'Cancel request')) {
      await api.post(`/ride-requests/${req.id}/cancel`);
      reload();
    }
  };

  return (
    <Screen>
      <RideMap from={req.origin} to={req.destination} height={170} />
      <Card>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>Posted {agoText(req.created_at)}{agoText(req.created_at) === 'just now' ? '' : ' ago'}</Text>
          <Chip text={requestStatusText[req.status] ?? req.status} tone={req.status === 'matched' ? 'good' : req.status === 'open' ? 'neutral' : 'bad'} />
        </View>
        <Text style={[s.body, { marginTop: 8 }]} numberOfLines={2}>
          {req.origin.name} → {req.destination.name}
        </Text>
        <Text style={[s.muted, { marginTop: 4 }]}>
          {req.seats} seat{req.seats > 1 ? 's' : ''}
          {req.price_per_seat != null && req.currency ? ` · agreed ${moneyText(req.price_per_seat, req.currency)} per seat` : ''}
        </Text>
        {req.notes ? <Text style={[s.muted, { marginTop: 4, fontStyle: 'italic' }]}>“{req.notes}”</Text> : null}
      </Card>

      {req.status === 'matched' && req.ride_id && <Button title="Open my ride" icon="car-outline" onPress={() => router.push(`/ride/${req.ride_id}`)} />}
      {req.status === 'expired' && (
        <>
          <Text style={[s.muted, { textAlign: 'center', marginVertical: 8 }]}>No driver was chosen within 30 minutes.</Text>
          <Button
            title="Post it again"
            icon="refresh"
            onPress={() =>
              router.replace({
                pathname: '/post-request',
                params: { from: JSON.stringify(req.origin), to: JSON.stringify(req.destination), seats: String(req.seats) },
              })
            }
          />
        </>
      )}

      {open && (
        <>
          <View style={[s.row, { justifyContent: 'space-between', marginTop: 8 }]}>
            <Text style={[s.h2, { marginTop: 8 }]}>Drivers' prices</Text>
            <Text style={s.muted}>closes in {minutesLeft(req)} min</Text>
          </View>
          {pending.length === 0 && (
            <Card>
              <View style={s.row}>
                <ActivityIndicator color={colors.brand} style={{ marginRight: 12 }} />
                <Text style={[s.muted, { flex: 1 }]}>Waiting for drivers near you to send their price…</Text>
              </View>
            </Card>
          )}
          {pending.map((o) => (
            <Card key={o.id}>
              <View style={s.row}>
                <Avatar name={o.driver.full_name} url={o.driver.avatar_url} size={46} onPress={() => router.push(`/user/${o.driver.id}`)} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>{o.driver.full_name}</Text>
                  <Text style={s.muted}>
                    {ratingText(o.driver)} · {o.vehicle.color} {o.vehicle.make} {o.vehicle.model}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ color: colors.brand, fontSize: 19, fontWeight: '800' }}>{moneyText(o.price_per_seat, o.currency)}</Text>
                  <Text style={[s.muted, { fontSize: 11 }]}>per seat</Text>
                </View>
              </View>
              {o.message ? <Text style={[s.body, { marginTop: 8, fontStyle: 'italic' }]}>“{o.message}”</Text> : null}
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                <Button title="Decline" variant="outline" onPress={() => decline(o.id)} style={{ flex: 1 }} />
                <Button title="Choose" onPress={() => accept(o.id, o.driver.full_name, o.price_per_seat, o.currency)} style={{ flex: 1 }} />
              </View>
            </Card>
          ))}
          <View style={[s.row, { marginVertical: 8 }]}>
            <Ionicons name="information-circle-outline" size={18} color={colors.muted} style={{ marginRight: 6 }} />
            <Text style={[s.muted, { flex: 1, fontSize: 13 }]}>Too expensive? Decline it: the driver can send a lower price.</Text>
          </View>
          <Button title="Cancel request" variant="danger" icon="close-circle-outline" onPress={cancel} />
        </>
      )}
    </Screen>
  );
}
