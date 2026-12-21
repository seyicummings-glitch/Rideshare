import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Text, View } from 'react-native';

import { Segments } from '@/components/Segments';
import { Card, Chip, colors, Empty, ErrorView, Loading, s, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { agoText, driverStatusText, type DriverApplication } from '@/lib/models';

const queues = [
  { label: 'New', status: 'submitted' },
  { label: 'Reviewing', status: 'under_review' },
  { label: 'Waiting', status: 'needs_info' },
  { label: 'Done', status: 'approved' },
] as const;

/** Driver applications waiting for an admin. Only admins see this tab. */
export default function AdminScreen() {
  const { profile } = useAuth();
  const [tab, setTab] = useState(0);
  const status = queues[tab].status;
  const { data, error, loading, reload } = useLoad(
    () => api.get<DriverApplication[]>('/admin/driver-applications', { status }),
    [status],
  );

  if (profile?.role !== 'admin') return <Empty icon="lock-closed-outline" text="Admins only." />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Segments options={queues.map((q) => q.label)} selected={tab} onSelect={setTab} />
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <ErrorView error={error} onRetry={reload} />
      ) : (
        <FlatList
          contentContainerStyle={{ padding: 16 }}
          data={data ?? []}
          keyExtractor={(a) => String(a.id)}
          refreshing={loading}
          onRefresh={reload}
          ListEmptyComponent={<Empty icon="checkmark-done-outline" text="Nothing in this list." />}
          renderItem={({ item }) => (
            <Card onPress={() => router.push({ pathname: '/admin/[id]', params: { id: String(item.id), status } })}>
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700', flex: 1 }}>{item.full_name}</Text>
                <Text style={s.muted}>{agoText(item.created_at)}</Text>
              </View>
              <Text style={s.muted}>
                Licence {item.license_number} · expires {item.license_expiry}
              </Text>
              <View style={{ marginTop: 8 }}>
                <Chip text={driverStatusText[item.status] ?? item.status} tone={item.status === 'approved' ? 'good' : 'neutral'} />
              </View>
            </Card>
          )}
        />
      )}
    </View>
  );
}
