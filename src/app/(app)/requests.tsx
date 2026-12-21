import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { Avatar } from '@/components/social';
import { Button, Card, Chip, colors, Empty, ErrorView, Loading, s, useLoad } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { agoText, minutesLeft, moneyText, ratingText, type RideRequest } from '@/lib/models';

const RADII = [10, 30, 60, 100];

/** Drivers: open ride requests near where they are now. */
export default function RequestsScreen() {
  const [radius, setRadius] = useState(30);
  const [noLocation, setNoLocation] = useState(false);

  const { data, error, loading, reload } = useLoad(async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      setNoLocation(true);
      return [];
    }
    setNoLocation(false);
    const pos =
      (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60000 })) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    return api.get<RideRequest[]>('/ride-requests/nearby', { lat: pos.coords.latitude, lng: pos.coords.longitude, radius_km: radius });
  }, [radius]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[s.row, { gap: 8, paddingHorizontal: 16, paddingTop: 12 }]}>
        <Text style={s.muted}>Within</Text>
        {RADII.map((r) => (
          <Pressable
            key={r}
            onPress={() => setRadius(r)}
            style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: r === radius ? colors.brand : colors.border, backgroundColor: r === radius ? colors.brandLight : 'transparent' }}
          >
            <Text style={{ color: r === radius ? colors.brand : colors.text, fontWeight: '600' }}>{r} km</Text>
          </Pressable>
        ))}
      </View>
      {loading && !data ? (
        <Loading />
      ) : error ? (
        error instanceof ApiError && error.code === 'DRIVER_NOT_APPROVED' ? (
          <Empty icon="id-card-outline" text="Become an approved driver to see ride requests." />
        ) : (
          <ErrorView error={error} onRetry={reload} />
        )
      ) : noLocation ? (
        <View style={{ padding: 24 }}>
          <Empty icon="location-outline" text={'We need your location to show requests near you.\nAllow location in your iPhone Settings.'} />
          <Button title="Try again" variant="outline" onPress={reload} />
        </View>
      ) : (
        <FlatList
          contentContainerStyle={{ padding: 16 }}
          data={data ?? []}
          keyExtractor={(r) => r.id}
          refreshing={loading}
          onRefresh={reload}
          ListEmptyComponent={<Empty icon="hand-left-outline" text={`No requests within ${radius} km right now.\nPull down to refresh.`} />}
          renderItem={({ item }) => (
            <Card onPress={() => router.push(`/request/${item.id}`)}>
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={{ color: colors.text, fontWeight: '600', fontSize: 16 }}>Now · {agoText(item.created_at)}</Text>
                {item.my_offer ? (
                  <Chip text={`You: ${moneyText(item.my_offer.price_per_seat, item.my_offer.currency)}`} tone="good" />
                ) : (
                  <Text style={{ color: colors.brand, fontWeight: '700' }}>Send price ›</Text>
                )}
              </View>
              <View style={[s.row, { marginTop: 8 }]}>
                <Ionicons name="radio-button-on" size={16} color={colors.brand} />
                <Text style={{ color: colors.text, marginLeft: 8, flex: 1 }} numberOfLines={1}>{item.origin.name}</Text>
              </View>
              <View style={[s.row, { marginTop: 4 }]}>
                <Ionicons name="location" size={16} color={colors.brand} />
                <Text style={{ color: colors.text, marginLeft: 8, flex: 1 }} numberOfLines={1}>{item.destination.name}</Text>
              </View>
              <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 10 }} />
              <View style={s.row}>
                <Avatar name={item.passenger.full_name} url={item.passenger.avatar_url} size={26} />
                <Text style={{ color: colors.text, marginLeft: 8, flex: 1 }} numberOfLines={1}>
                  {item.passenger.full_name} · {ratingText(item.passenger)}
                </Text>
                <Chip text={`${item.seats} seat${item.seats > 1 ? 's' : ''}`} />
              </View>
              <Text style={[s.muted, { marginTop: 6, fontSize: 12 }]}>
                {item.distance_km != null ? `${item.distance_km} km from you` : ''}
                {item.offer_count ? ` · ${item.offer_count} offer${item.offer_count > 1 ? 's' : ''} so far` : ''}
                {` · closes in ${minutesLeft(item)} min`}
              </Text>
            </Card>
          )}
        />
      )}
    </View>
  );
}
