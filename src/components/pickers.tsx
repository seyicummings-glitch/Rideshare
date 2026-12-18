import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { Place } from '@/lib/models';
import { dayText } from '@/lib/models';
import { knownPlaces } from '@/lib/places';
import { colors, s, SelectBox } from './ui';

/** A field that opens a searchable list of places. */
export function PlaceField({ label, value, onChange, icon = 'location' }: {
  label: string;
  value: Place | null;
  onChange: (p: Place) => void;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const matches = knownPlaces.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <>
      <SelectBox label={label} value={value?.name} placeholder="Choose a place" icon={icon} onPress={() => setOpen(true)} />
      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
          <View style={[s.row, { padding: 16 }]}>
            <Text style={[s.h2, { flex: 1, marginTop: 0 }]}>{label}</Text>
            <Pressable onPress={() => setOpen(false)} hitSlop={12}>
              <Ionicons name="close" size={26} color={colors.text} />
            </Pressable>
          </View>
          <View style={{ paddingHorizontal: 16 }}>
            <TextInput autoFocus placeholder="Search a place" value={query} onChangeText={setQuery} style={s.input} placeholderTextColor={colors.muted} />
          </View>
          <FlatList
            data={matches}
            keyExtractor={(p) => p.name}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 16 }}
            ListEmptyComponent={<Text style={s.muted}>No place found. More places and a map are coming soon.</Text>}
            renderItem={({ item }) => (
              <Pressable
                onPress={() => {
                  onChange(item);
                  setOpen(false);
                  setQuery('');
                }}
                style={[s.row, { paddingVertical: 14, borderBottomWidth: 1, borderColor: colors.border }]}
              >
                <Ionicons name="location-outline" size={20} color={colors.brand} style={{ marginRight: 12 }} />
                <Text style={{ fontSize: 16, color: colors.text }}>{item.name}</Text>
              </Pressable>
            )}
          />
        </SafeAreaView>
      </Modal>
    </>
  );
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Horizontal row of days, from today. */
export function DayPicker({ value, onChange, days = 60 }: { value: Date; onChange: (d: Date) => void; days?: number }) {
  const today = startOfDay(new Date());
  const list = Array.from({ length: days }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + i));
  const selected = startOfDay(value).getTime();
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={s.label}>Date</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {list.map((d, i) => {
          const on = d.getTime() === selected;
          return (
            <Pressable
              key={d.getTime()}
              onPress={() => onChange(new Date(d.getFullYear(), d.getMonth(), d.getDate(), value.getHours(), value.getMinutes()))}
              style={{
                paddingVertical: 10,
                paddingHorizontal: 14,
                borderRadius: 12,
                marginRight: 8,
                backgroundColor: on ? colors.brand : colors.card,
                borderWidth: 1,
                borderColor: on ? colors.brand : colors.border,
                alignItems: 'center',
              }}
            >
              <Text style={{ color: on ? colors.onBrand : colors.text, fontWeight: '600' }}>
                {i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : dayText(d).split(' ')[0]}
              </Text>
              <Text style={{ color: on ? colors.onBrand : colors.muted, fontSize: 13 }}>{dayText(d).split(' ').slice(1).join(' ')}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Hour and minute buttons (every 5 minutes). */
export function TimePicker({ value, onChange }: { value: Date; onChange: (d: Date) => void }) {
  const set = (h: number, m: number) => onChange(new Date(value.getFullYear(), value.getMonth(), value.getDate(), h, m));
  const Row = ({ items, current, onPick, fmt }: { items: number[]; current: number; onPick: (n: number) => void; fmt: (n: number) => string }) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
      {items.map((n) => (
        <Pressable
          key={n}
          onPress={() => onPick(n)}
          style={{
            paddingVertical: 8,
            paddingHorizontal: 12,
            borderRadius: 10,
            marginRight: 6,
            backgroundColor: n === current ? colors.brand : colors.card,
            borderWidth: 1,
            borderColor: n === current ? colors.brand : colors.border,
          }}
        >
          <Text style={{ color: n === current ? colors.onBrand : colors.text, fontWeight: '600' }}>{fmt(n)}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={s.label}>Time</Text>
      <Row items={Array.from({ length: 24 }, (_, i) => i)} current={value.getHours()} onPick={(h) => set(h, value.getMinutes())} fmt={(h) => `${pad(h)}h`} />
      <Row items={Array.from({ length: 12 }, (_, i) => i * 5)} current={value.getMinutes()} onPick={(m) => set(value.getHours(), m)} fmt={(m) => `:${pad(m)}`} />
    </View>
  );
}
