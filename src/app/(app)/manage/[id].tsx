import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert, Pressable, Text, View } from 'react-native';

import { NavigateButton } from '@/components/googleMap';
import { RideMap } from '@/components/maps';
import { RideCard } from '@/components/RideCard';
import { Avatar } from '@/components/social';
import { Button, Card, Chip, colors, confirm, ErrorView, Loading, s, Screen, showError, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { bookingStatusText, isActiveBooking, moneyText, ratingText, rideStatusText, type Booking, type Ride } from '@/lib/models';

/** The driver's view of one ride: passengers, requests, cancel and finish. */
export default function ManageRideScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, reload } = useLoad(async () => {
    const [ride, bookings] = await Promise.all([api.get<Ride>(`/rides/${id}`), api.get<Booking[]>(`/rides/${id}/bookings`)]);
    return { ride, bookings };
  });

  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorView error={error} onRetry={reload} />;
  const { ride, bookings } = data;

  const now = new Date();
  const upcoming = ride.status === 'scheduled' && new Date(ride.departure_at) > now;
  const departed = ride.status === 'scheduled' && new Date(ride.departure_at) <= now;
  const pending = bookings.filter((b) => b.status === 'pending');
  const confirmed = bookings.filter((b) => b.status === 'confirmed');
  const others = bookings.filter((b) => !isActiveBooking(b.status));
  const seatsTaken = confirmed.reduce((sum, b) => sum + b.seats, 0);

  const act = async (path: string, done?: string) => {
    try {
      await api.post(path);
      if (done) Alert.alert(done);
      await reload();
    } catch (e) {
      showError(e);
    }
  };

  const cancelRide = async () => {
    const late = confirmed.length > 0 && new Date(ride.departure_at).getTime() - Date.now() < 2 * 3600 * 1000;
    const ok = await confirm(
      'Cancel ride?',
      `All passengers will be told the ride is cancelled.${late ? '\nLess than 2 hours before departure, this counts as a late cancellation.' : ''}`,
      'Cancel ride',
    );
    if (ok) await act(`/rides/${ride.id}/cancel`, 'Ride cancelled');
  };

  const markPaid = async (b: Booking) => {
    const amount = moneyText(b.seats * ride.price_per_seat, ride.currency);
    const ok = await confirm('Cash received?', `${b.passenger?.full_name ?? 'The passenger'} paid you ${amount}.`, 'Yes, paid');
    if (ok) await act(`/bookings/${b.id}/paid`);
  };

  return (
    <Screen>
      <RideMap from={ride.origin} to={ride.destination} height={170} />
      <RideCard
        ride={ride}
        footer={<Chip text={rideStatusText[ride.status] ?? ride.status} tone={ride.status === 'scheduled' ? 'good' : ride.status === 'cancelled' ? 'bad' : 'neutral'} />}
      />

      {pending.length > 0 && <Text style={s.h2}>Requests</Text>}
      {pending.map((b) => (
        <Passenger
          key={b.id}
          booking={b}
          extra={
            <View style={{ marginTop: 10 }}>
              <SmallButton icon="chatbubbles-outline" text="Message" onPress={() => router.push(`/chat/${b.id}`)} />
            </View>
          }
          actions={
            upcoming && (
              <View style={[s.row, { gap: 12 }]}>
                <Pressable onPress={() => act(`/bookings/${b.id}/reject`)} hitSlop={8}>
                  <Ionicons name="close-circle-outline" size={34} color={colors.danger} />
                </Pressable>
                <Pressable onPress={() => act(`/bookings/${b.id}/accept`, 'Passenger accepted')} hitSlop={8}>
                  <Ionicons name="checkmark-circle" size={34} color={colors.brand} />
                </Pressable>
              </View>
            )
          }
        />
      ))}

      <Text style={s.h2}>Passengers ({seatsTaken} seats)</Text>
      {confirmed.length === 0 && <Text style={s.muted}>No passengers yet.</Text>}
      {confirmed.map((b) => (
        <Passenger
          key={b.id}
          booking={b}
          extra={
            <View style={[s.row, { gap: 10, marginTop: 10, flexWrap: 'wrap' }]}>
              <SmallButton icon="chatbubbles-outline" text="Message" onPress={() => router.push(`/chat/${b.id}`)} />
              {b.paid_at ? (
                <Chip text="Paid in cash ✓" tone="good" />
              ) : (
                ride.price_per_seat > 0 && ride.status !== 'cancelled' && <SmallButton icon="cash-outline" text="Mark paid" onPress={() => markPaid(b)} />
              )}
            </View>
          }
        />
      ))}

      {others.length > 0 && <Text style={s.h2}>Other</Text>}
      {others.map((b) => (
        <Passenger key={b.id} booking={b} />
      ))}

      {ride.status === 'scheduled' && (
        <View style={{ marginTop: 16 }}>
          <NavigateButton to={ride.origin} label="Navigate to the pick-up" />
          <NavigateButton to={ride.destination} label="Navigate to the drop-off" />
        </View>
      )}

      <View style={{ marginTop: 20 }}>
        {departed && <Button title="Mark ride as finished" onPress={() => act(`/rides/${ride.id}/complete`, 'Ride finished')} />}
        {ride.status === 'completed' && confirmed.length > 0 && (
          <Button title="Rate your passengers" variant="outline" icon="star-outline" onPress={() => router.push('/rate')} />
        )}
        {upcoming && <Button title="Cancel this ride" variant="danger" onPress={cancelRide} />}
      </View>
    </Screen>
  );
}

function SmallButton({ icon, text, onPress }: { icon: keyof typeof Ionicons.glyphMap; text: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, { borderWidth: 1, borderColor: colors.brand, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 }, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={16} color={colors.brand} style={{ marginRight: 6 }} />
      <Text style={{ color: colors.brand, fontWeight: '600' }}>{text}</Text>
    </Pressable>
  );
}

function Passenger({ booking, actions, extra }: { booking: Booking; actions?: React.ReactNode; extra?: React.ReactNode }) {
  const p = booking.passenger;
  const details = [
    `${booking.seats} seat${booking.seats > 1 ? 's' : ''}`,
    p ? ratingText(p) : null,
    !isActiveBooking(booking.status) ? bookingStatusText[booking.status] ?? booking.status : null,
  ].filter(Boolean);
  return (
    <Card>
      <View style={s.row}>
        <View style={{ marginRight: 10 }}>
          <Avatar name={p?.full_name ?? '?'} url={p?.avatar_url} size={42} onPress={p ? () => router.push(`/user/${p.id}`) : undefined} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>{p?.full_name ?? 'Passenger'}</Text>
          <Text style={s.muted}>{details.join(' · ')}</Text>
          {booking.message && <Text style={[s.body, { marginTop: 4, fontStyle: 'italic' }]}>"{booking.message}"</Text>}
        </View>
        {actions}
      </View>
      {extra}
    </Card>
  );
}
