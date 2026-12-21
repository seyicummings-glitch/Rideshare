import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from 'expo-router';
import { useEffect, useLayoutEffect } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { useCounts } from '@/components/social';
import { Card, colors, Empty, ErrorView, Loading, s, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { agoText, type AppNotification } from '@/lib/models';
import { openFromNotification } from '@/lib/push';

type IconName = keyof typeof Ionicons.glyphMap;

const icons: Record<string, IconName> = {
  booking_new: 'person-add-outline',
  booking_confirmed: 'checkmark-circle-outline',
  booking_rejected: 'close-circle-outline',
  booking_cancelled: 'exit-outline',
  ride_cancelled: 'alert-circle-outline',
  rate_driver: 'star-outline',
  rating_received: 'star',
  payment_recorded: 'cash-outline',
  driver_application: 'id-card-outline',
  ride_request_new: 'hand-left-outline',
  ride_request_offer: 'pricetag-outline',
  ride_request_price: 'pricetag-outline',
  ride_request_matched: 'checkmark-done-circle-outline',
  ride_request_declined: 'close-circle-outline',
  ride_request_closed: 'remove-circle-outline',
};

export default function NotificationsScreen() {
  const navigation = useNavigation();
  const { refresh } = useCounts();
  const { data, error, loading, reload } = useLoad(() => api.get<AppNotification[]>('/notifications'));

  const markAll = async () => {
    try {
      await api.post('/notifications/read', {});
      refresh();
    } catch {
      // The list still shows; try again next time.
    }
  };

  // Opening the list counts as seeing everything in it.
  useEffect(() => {
    if (data?.some((n) => !n.read)) markAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable onPress={() => markAll().then(reload)} hitSlop={8}>
          <Ionicons name="checkmark-done-outline" size={24} color={colors.brand} />
        </Pressable>
      ),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorView error={error} onRetry={reload} />;

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16 }}
      data={data ?? []}
      keyExtractor={(n) => String(n.id)}
      refreshing={loading}
      onRefresh={reload}
      ListEmptyComponent={<Empty icon="notifications-outline" text={'Nothing new.\nBookings, answers and ratings show up here.'} />}
      renderItem={({ item }) => (
        <Card onPress={item.data?.url ? () => openFromNotification(item.data) : undefined} style={!item.read ? { borderColor: colors.brand } : undefined}>
          <View style={[s.row, { alignItems: 'flex-start' }]}>
            <View style={{ backgroundColor: colors.brandLight, borderRadius: 20, padding: 8, marginRight: 12 }}>
              <Ionicons name={icons[item.kind] ?? 'notifications-outline'} size={20} color={colors.brand} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={{ color: colors.text, fontWeight: '700', flex: 1 }}>{item.title}</Text>
                <Text style={[s.muted, { fontSize: 12 }]}>{agoText(item.created_at)}</Text>
              </View>
              <Text style={[s.body, { color: colors.muted, marginTop: 2 }]}>{item.body}</Text>
            </View>
          </View>
        </Card>
      )}
    />
  );
}
