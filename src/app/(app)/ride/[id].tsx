import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ComponentProps } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { NavigateButton } from '@/components/googleMap';
import { RideMap } from '@/components/maps';
import { Avatar } from '@/components/social';
import { Button, Card, Chip, colors, confirm, ErrorView, Field, Loading, s, Screen, Stepper, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { requestRideNow } from '@/lib/requestRide';
import { bookingStatusText, isActiveBooking, priceText, ratingText, vehicleText, whenText, type Booking, type Ride } from '@/lib/models';

/** A ride as a passenger sees it, with the Book button. */
export default function RideDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();
  const { data: ride, error, loading, reload } = useLoad(() => api.get<Ride>(`/rides/${id}`));
  const [seats, setSeats] = useState(1);
  const [message, setMessage] = useState('');

  if (loading && !ride) return <Loading />;
  if (error || !ride) return <ErrorView error={error} onRetry={reload} />;

  const mine = ride.driver.id === profile?.id;
  const active = isActiveBooking(ride.my_booking_status);
  const departed = new Date(ride.departure_at) <= new Date();
  const canBook = !mine && !active && ride.status === 'scheduled' && ride.seats_available > 0 && !departed;

  const book = async () => {
    const booking = await api.post<Booking>(`/rides/${ride.id}/bookings`, { seats, ...(message.trim() ? { message: message.trim() } : {}) });
    Alert.alert(
      booking.status === 'confirmed' ? 'Booked! 🎉' : 'Request sent',
      booking.status === 'confirmed' ? 'Your seat is confirmed.' : 'The driver will answer soon.',
    );
    await reload();
  };

  const cancel = async () => {
    const late = ride.my_booking_status === 'confirmed' && new Date(ride.departure_at).getTime() - Date.now() < 2 * 3600 * 1000;
    const ok = await confirm(
      'Cancel booking?',
      late ? 'The ride leaves in less than 2 hours. This counts as a late cancellation.' : 'Your seat will be released.',
      'Cancel booking',
    );
    if (!ok) return;
    await api.post(`/bookings/${ride.my_booking_id}/cancel`);
    await reload();
  };

  return (
    <Screen>
      <Text style={s.title}>{whenText(ride.departure_at)}</Text>
      <RideMap from={ride.origin} to={ride.destination} />
      <Card>
        <Line icon="radio-button-on" title={ride.origin.name} sub="Pick-up" />
        <Line icon="location" title={ride.destination.name} sub="Drop-off" />
      </Card>
      <Card>
        <Pressable onPress={() => router.push(`/user/${ride.driver.id}`)} style={[s.row, { paddingVertical: 6 }]}>
          <Avatar name={ride.driver.full_name} url={ride.driver.avatar_url} size={40} />
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={{ fontSize: 16, color: colors.text, fontWeight: '600' }}>{ride.driver.full_name}</Text>
            <Text style={s.muted}>{ratingText(ride.driver)} · See profile</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>
        <Line
          icon="car-outline"
          title={vehicleText(ride)}
          sub={ride.vehicle.plate ? `Plate: ${ride.vehicle.plate}` : 'Plate shown after your seat is confirmed'}
        />
        {ride.notes && <Line icon="document-text-outline" title={ride.notes} />}
      </Card>
      <Card>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={{ fontSize: 22, fontWeight: '700', color: colors.brand }}>{priceText(ride)}</Text>
          <Text style={s.muted}>
            {ride.seats_available} of {ride.seats_total} seats left
          </Text>
        </View>
        <Text style={[s.muted, { marginTop: 6 }]}>
          {ride.instant_booking ? 'Instant booking – confirmed right away' : 'The driver approves each request'}
        </Text>
        <Text style={[s.muted, { marginTop: 2 }]}>Pay the driver in cash. They mark it as paid and it shows in your wallet.</Text>
      </Card>

      {ride.my_booking_status && (
        <View style={{ marginBottom: 8 }}>
          <Chip text={`Your booking: ${bookingStatusText[ride.my_booking_status] ?? ride.my_booking_status}`} tone={ride.my_booking_status === 'confirmed' ? 'good' : 'neutral'} />
        </View>
      )}
      {active && ride.status === 'scheduled' && <NavigateButton to={ride.origin} label="Directions to the pick-up" />}
      {ride.my_booking_id && (active || ride.status === 'completed') && (
        <Button title="Message the driver" variant="outline" icon="chatbubbles-outline" onPress={() => router.push(`/chat/${ride.my_booking_id}`)} />
      )}
      {ride.status === 'completed' && ride.my_booking_status === 'confirmed' && (
        <Button title="Rate this trip" variant="outline" icon="star-outline" onPress={() => router.push('/rate')} />
      )}
      {active && !departed && <Button title="Cancel my booking" variant="danger" onPress={cancel} />}
      {canBook && (
        <>
          <Stepper label="Seats" value={seats} min={1} max={ride.seats_available} onChange={setSeats} />
          <Field label="Message to the driver (optional)" value={message} onChangeText={setMessage} maxLength={300} multiline />
          <Button title={ride.instant_booking ? `Book ${seats} seat${seats > 1 ? 's' : ''}` : 'Request to book'} onPress={book} />
        </>
      )}
      {mine && <Text style={s.muted}>This is your ride. Manage it from the Drive tab.</Text>}
      {!mine && !active && (
        <View style={{ marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderColor: colors.border }}>
          <Text style={[s.muted, { marginBottom: 4 }]}>
            Can't wait for this time? Ask every driver near {ride.origin.name.split(',')[0]} to take you now on this route.
          </Text>
          <Button title="Request a ride now on this route" variant="outline" icon="hand-left-outline" onPress={() => requestRideNow(ride.origin, ride.destination, seats)} />
        </View>
      )}
    </Screen>
  );
}

function Line({ icon, title, sub }: { icon: ComponentProps<typeof Ionicons>['name']; title: string; sub?: string }) {
  return (
    <View style={[s.row, { paddingVertical: 6 }]}>
      <Ionicons name={icon} size={22} color={colors.brand} style={{ marginRight: 12 }} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, color: colors.text }}>{title}</Text>
        {sub && <Text style={s.muted}>{sub}</Text>}
      </View>
    </View>
  );
}
