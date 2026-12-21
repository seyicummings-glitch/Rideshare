import { router } from 'expo-router';
import { FlatList, Text, View } from 'react-native';

import { Avatar, useRefreshCountsOnFocus } from '@/components/social';
import { Card, colors, Empty, ErrorView, Loading, s, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { agoText, type Thread } from '@/lib/models';

/** All chats, newest first. */
export default function InboxScreen() {
  const { data, error, loading, reload } = useLoad(() => api.get<Thread[]>('/messages/threads'));
  useRefreshCountsOnFocus();

  if (loading && !data) return <Loading />;
  if (error) return <ErrorView error={error} onRetry={reload} />;

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16 }}
      data={data ?? []}
      keyExtractor={(t) => t.booking_id}
      refreshing={loading}
      onRefresh={reload}
      ListEmptyComponent={<Empty icon="chatbubbles-outline" text={'No messages yet.\nOpen a booked ride to chat with the driver or passenger.'} />}
      renderItem={({ item }) => (
        <Card onPress={() => router.push(`/chat/${item.booking_id}`)}>
          <View style={s.row}>
            <Avatar name={item.other_name} url={item.other_avatar_url} size={48} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={{ color: colors.text, fontSize: 16, fontWeight: item.unread ? '800' : '600' }} numberOfLines={1}>
                  {item.other_name}
                </Text>
                {item.last_at && <Text style={s.muted}>{agoText(item.last_at)}</Text>}
              </View>
              <Text style={[s.muted, { fontSize: 12 }]} numberOfLines={1}>
                {item.i_am_driver ? 'Passenger' : 'Driver'} · {item.origin_name} → {item.destination_name}
              </Text>
              <View style={[s.row, { marginTop: 2 }]}>
                <Text style={{ flex: 1, color: item.unread ? colors.text : colors.muted }} numberOfLines={1}>
                  {item.last_message}
                </Text>
                {item.unread > 0 && (
                  <View style={{ backgroundColor: colors.brand, borderRadius: 10, minWidth: 20, height: 20, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 }}>
                    <Text style={{ color: colors.onBrand, fontSize: 12, fontWeight: '800' }}>{item.unread}</Text>
                  </View>
                )}
              </View>
            </View>
          </View>
        </Card>
      )}
    />
  );
}
