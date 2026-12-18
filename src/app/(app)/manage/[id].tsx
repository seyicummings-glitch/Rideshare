import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { Alert, Pressable, Text, View } from 'react-native';

import { RideCard } from '@/components/RideCard';
import { Button, Card, Chip, colors, confirm, ErrorView, Loading, s, Screen, showError, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { bookingStatusText, isActiveBooking, ratingText, rideStatusText, type Booking, type Ride } from '@/lib/models';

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

  return (
    <Screen>
      <RideCard
        ride={ride}
        footer={<Chip text={rideStatusText[ride.status] ?? ride.status} tone={ride.status === 'scheduled' ? 'good' : ride.status === 'cancelled' ? 'bad' : 'neutral'} />}
      />

      {pending.length > 0 && <Text style={s.h2}>Requests</Text>}
      {pending.map((b) => (
        <Passenger
          key={b.id}
          booking={b}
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
        <Passenger key={b.id} booking={b} />
      ))}

      {others.length > 0 && <Text style={s.h2}>Other</Text>}
      {others.map((b) => (
        <Passenger key={b.id} booking={b} />
      ))}

      <View style={{ marginTop: 20 }}>
        {departed && <Button title="Mark ride as finished" onPress={() => act(`/rides/${ride.id}/complete`, 'Ride finished')} />}
        {upcoming && <Button title="Cancel this ride" variant="danger" onPress={cancelRide} />}
      </View>
    </Screen>
  );
}

function Passenger({ booking, actions }: { booking: Booking; actions?: React.ReactNode }) {
  const p = booking.passenger;
  const details = [
    `${booking.seats} seat${booking.seats > 1 ? 's' : ''}`,
    p ? ratingText(p) : null,
    !isActiveBooking(booking.status) ? bookingStatusText[booking.status] ?? booking.status : null,
  ].filter(Boolean);
  return (
    <Card>
      <View style={s.row}>
        <Ionicons name="person-circle" size={40} color={colors.border} style={{ marginRight: 10 }} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>{p?.full_name ?? 'Passenger'}</Text>
          <Text style={s.muted}>{details.join(' · ')}</Text>
          {booking.message && <Text style={[s.body, { marginTop: 4, fontStyle: 'italic' }]}>"{booking.message}"</Text>}
        </View>
        {actions}
      </View>
    </Card>
  );
}
