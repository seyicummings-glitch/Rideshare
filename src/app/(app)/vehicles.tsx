import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { FlatList, Pressable, Text, View } from 'react-native';

import { Button, Card, colors, confirm, Empty, ErrorView, Loading, s, showError, useLoad } from '@/components/ui';
import { api } from '@/lib/api';
import type { Vehicle } from '@/lib/models';

export default function VehiclesScreen() {
  const { data, error, loading, reload } = useLoad(() => api.get<Vehicle[]>('/driver/vehicles'));

  const remove = async (v: Vehicle) => {
    if (!(await confirm('Remove vehicle?', `${v.color} ${v.make} ${v.model} (${v.plate})`, 'Remove'))) return;
    try {
      await api.delete(`/driver/vehicles/${v.id}`);
      await reload();
    } catch (e) {
      showError(e);
    }
  };

  if (loading && !data) return <Loading />;
  if (error) return <ErrorView error={error} onRetry={reload} />;
  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16 }}
      data={data ?? []}
      keyExtractor={(v) => v.id}
      ListEmptyComponent={<Empty icon="car-outline" text="No vehicles yet." />}
      ListFooterComponent={<Button title="Add vehicle" icon="add" onPress={() => router.push('/add-vehicle')} />}
      renderItem={({ item: v }) => (
        <Card>
          <View style={s.row}>
            <Ionicons name="car-sport" size={28} color={colors.brand} style={{ marginRight: 12 }} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>
                {v.make} {v.model} · {v.year}
              </Text>
              <Text style={s.muted}>
                {v.color} · {v.plate} · {v.seats} passenger seats
              </Text>
            </View>
            <Pressable onPress={() => remove(v)} hitSlop={10}>
              <Ionicons name="trash-outline" size={22} color={colors.danger} />
            </Pressable>
          </View>
        </Card>
      )}
    />
  );
}
