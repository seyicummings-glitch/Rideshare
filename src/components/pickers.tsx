import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { Place } from '@/lib/models';
import { dayText } from '@/lib/models';
import { PlaceMapPicker } from './maps';
import { colors, s, SelectBox } from './ui';

/** A field that opens a full-screen map to search or pin a place. */
/**
 * A place field. `myLocation` offers "Use my current location" (for where a trip
 * starts, not where it ends); `other` is the trip's other end, which cannot be chosen again.
 */
export function PlaceField({ label, value, onChange, icon = 'location', myLocation = true, other, otherLabel }: {
  label: string;
  value: Place | null;
  onChange: (p: Place) => void;
  icon?: keyof typeof Ionicons.glyphMap;
  myLocation?: boolean;
  other?: Place | null;
  otherLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SelectBox label={label} value={value?.name} placeholder="Choose a place" icon={icon} onPress={() => setOpen(true)} />
      <PlaceMapPicker
        visible={open}
        title={label}
        start={value}
        myLocation={myLocation}
        other={other}
        otherLabel={otherLabel}
        onClose={() => setOpen(false)}
        onPick={(p) => {
          setOpen(false);
          onChange(p);
        }}
      />
    </>
  );
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
/** First year of the 12-year page that contains `y`. */
const yearPage = (y: number) => y - (((y % 12) + 12) % 12);

/**
 * A date field that opens a calendar. Arrows move a month; tapping the title
 * shows the months of the year, and tapping the year shows a grid of years.
 * Days outside min–max are greyed out.
 */
export function DateField({ label = 'Date', value, onChange, min, max, keepTime = true, short = false, startYear, openOnYears = false }: {
  label?: string;
  value: Date | null;
  onChange: (d: Date) => void;
  min?: Date;
  max?: Date;
  keepTime?: boolean;
  /** Show 21.05.2000 instead of "Sun 21 May 2000", for narrow boxes. */
  short?: boolean;
  /** Year to show first when nothing is chosen yet (e.g. around 1995 for a birthday). */
  startYear?: number;
  /** Open on the grid of years instead of the days of a month. */
  openOnYears?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const low = min ? startOfDay(min).getTime() : -Infinity;
  const high = max ? startOfDay(max).getTime() : Infinity;
  // With nothing chosen yet, open on today (or the nearest allowed day).
  const startMonth = () => {
    const first = startYear !== undefined ? new Date(startYear, 0, 1) : startOfDay(new Date());
    const t = value ? value.getTime() : Math.min(Math.max(first.getTime(), low), high);
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  };
  const [shown, setShown] = useState(startMonth);
  const [picking, setPicking] = useState<'days' | 'months' | 'years'>('days');
  const [pending, setPending] = useState<Date | null>(value);
  const allowed = (d: Date) => d.getTime() >= low && d.getTime() <= high;
  const monthAllowed = (y: number, m: number) =>
    new Date(y, m + 1, 0).getTime() >= low && new Date(y, m, 1).getTime() <= high;
  const yearAllowed = (y: number) => new Date(y, 0, 1).getTime() <= high && new Date(y, 11, 31).getTime() >= low;

  const year = shown.getFullYear();
  const month = shown.getMonth();
  const move = (months: number) => setShown(new Date(year, month + months, 1));

  // Calendar cells, weeks starting on Monday.
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const count = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: count }, (_, i) => new Date(year, month, i + 1)),
  ];
  while (cells.length % 7) cells.push(null);

  const today = startOfDay(new Date()).getTime();
  const selected = pending ? startOfDay(pending).getTime() : null;

  const done = () => {
    if (!pending) return;
    const h = keepTime && value ? value.getHours() : 0;
    const m = keepTime && value ? value.getMinutes() : 0;
    onChange(new Date(pending.getFullYear(), pending.getMonth(), pending.getDate(), h, m));
    setOpen(false);
  };

  const Arrow = ({ dir, onPress, disabled }: { dir: 'back' | 'forward'; onPress: () => void; disabled: boolean }) => (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={10} style={{ padding: 8, opacity: disabled ? 0.25 : 1 }}>
      <Ionicons name={dir === 'back' ? 'chevron-back' : 'chevron-forward'} size={24} color={colors.brand} />
    </Pressable>
  );

  return (
    <>
      <SelectBox
        label={label}
        icon="calendar-outline"
        value={
          value
            ? short
              ? `${String(value.getDate()).padStart(2, '0')}.${String(value.getMonth() + 1).padStart(2, '0')}.${value.getFullYear()}`
              : `${dayText(value)} ${value.getFullYear()}`
            : null
        }
        placeholder={short ? 'Choose' : 'Choose a date'}
        onPress={() => {
          setShown(startMonth());
          setPending(value && allowed(startOfDay(value)) ? value : null);
          setPicking(openOnYears && !value ? 'years' : 'days');
          setOpen(true);
        }}
      />
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', padding: 20 }}>
          <Pressable onPress={() => {}} style={{ backgroundColor: colors.card, borderRadius: 24, padding: 18, borderWidth: 1, borderColor: colors.border }}>
            {picking === 'days' ? (
              <>
                <View style={[s.row, { justifyContent: 'space-between', marginBottom: 10 }]}>
                  <Arrow dir="back" onPress={() => move(-1)} disabled={!monthAllowed(year, month - 1)} />
                  <Pressable onPress={() => setPicking('months')} style={s.row} hitSlop={8}>
                    <Text style={{ color: colors.text, fontSize: 19, fontWeight: '700' }}>
                      {MONTHS[month]} {year}
                    </Text>
                    <Ionicons name="chevron-down" size={18} color={colors.brand} style={{ marginLeft: 6 }} />
                  </Pressable>
                  <Arrow dir="forward" onPress={() => move(1)} disabled={!monthAllowed(year, month + 1)} />
                </View>
                <View style={{ flexDirection: 'row' }}>
                  {WEEKDAYS.map((w) => (
                    <Text key={w} style={{ flex: 1, textAlign: 'center', color: colors.muted, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>
                      {w}
                    </Text>
                  ))}
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {cells.map((d, i) => {
                    if (!d) return <View key={`e${i}`} style={{ width: `${100 / 7}%`, aspectRatio: 1 }} />;
                    const ok = allowed(d);
                    const on = d.getTime() === selected;
                    const isToday = d.getTime() === today;
                    return (
                      <View key={d.getTime()} style={{ width: `${100 / 7}%`, aspectRatio: 1, padding: 3 }}>
                        <Pressable
                          disabled={!ok}
                          onPress={() => setPending(d)}
                          style={{
                            flex: 1,
                            borderRadius: 100,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: on ? colors.brand : 'transparent',
                            borderWidth: isToday && !on ? 1.5 : 0,
                            borderColor: colors.brand,
                          }}>
                          <Text style={{ color: on ? colors.onBrand : ok ? colors.text : 'rgba(255,255,255,0.22)', fontSize: 16, fontWeight: on ? '800' : '500', textDecorationLine: ok ? 'none' : 'line-through' }}>
                            {d.getDate()}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              </>
            ) : picking === 'years' ? (
              <>
                <View style={[s.row, { justifyContent: 'space-between', marginBottom: 12 }]}>
                  <Arrow dir="back" onPress={() => setShown(new Date(year - 12, month, 1))} disabled={!yearAllowed(yearPage(year) - 1)} />
                  <Text style={{ color: colors.text, fontSize: 19, fontWeight: '700' }}>
                    {yearPage(year)} – {yearPage(year) + 11}
                  </Text>
                  <Arrow dir="forward" onPress={() => setShown(new Date(year + 12, month, 1))} disabled={!yearAllowed(yearPage(year) + 12)} />
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {Array.from({ length: 12 }, (_, i) => yearPage(year) + i).map((y) => {
                    const ok = yearAllowed(y);
                    const on = y === year;
                    return (
                      <View key={y} style={{ width: '33.33%', padding: 4 }}>
                        <Pressable
                          disabled={!ok}
                          onPress={() => {
                            setShown(new Date(y, month, 1));
                            setPicking('months');
                          }}
                          style={{
                            paddingVertical: 14,
                            borderRadius: 14,
                            alignItems: 'center',
                            backgroundColor: on ? colors.brand : colors.input,
                            borderWidth: 1,
                            borderColor: on ? colors.brand : colors.border,
                          }}>
                          <Text style={{ color: on ? colors.onBrand : ok ? colors.text : colors.border, fontWeight: '600' }}>{y}</Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              </>
            ) : (
              <>
                <View style={[s.row, { justifyContent: 'space-between', marginBottom: 12 }]}>
                  <Arrow dir="back" onPress={() => setShown(new Date(year - 1, month, 1))} disabled={!yearAllowed(year - 1)} />
                  <Pressable onPress={() => setPicking('years')} style={s.row} hitSlop={8}>
                    <Text style={{ color: colors.text, fontSize: 19, fontWeight: '700' }}>{year}</Text>
                    <Ionicons name="chevron-down" size={18} color={colors.brand} style={{ marginLeft: 6 }} />
                  </Pressable>
                  <Arrow dir="forward" onPress={() => setShown(new Date(year + 1, month, 1))} disabled={!yearAllowed(year + 1)} />
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {MONTHS.map((name, m) => {
                    const ok = monthAllowed(year, m);
                    const on = m === month;
                    return (
                      <View key={name} style={{ width: '33.33%', padding: 4 }}>
                        <Pressable
                          disabled={!ok}
                          onPress={() => {
                            setShown(new Date(year, m, 1));
                            setPicking(openOnYears && !value ? 'years' : 'days');
                          }}
                          style={{
                            paddingVertical: 14,
                            borderRadius: 14,
                            alignItems: 'center',
                            backgroundColor: on ? colors.brand : colors.input,
                            borderWidth: 1,
                            borderColor: on ? colors.brand : colors.border,
                          }}>
                          <Text style={{ color: on ? colors.onBrand : ok ? colors.text : colors.border, fontWeight: '600' }}>{name.slice(0, 3)}</Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              </>
            )}
            <View style={{ borderTopWidth: 1, borderColor: colors.border, marginTop: 12, paddingTop: 12 }}>
              <Text style={{ color: pending ? colors.text : colors.muted, textAlign: 'center', fontSize: 16, fontWeight: '600' }}>
                {pending ? `${dayText(pending)} ${pending.getFullYear()}` : 'Tap a day'}
              </Text>
              <View style={[s.row, { marginTop: 12, gap: 10 }]}>
                <Pressable onPress={() => setOpen(false)} style={{ flex: 1, paddingVertical: 13, borderRadius: 14, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center' }}>
                  <Text style={{ color: colors.muted, fontSize: 16, fontWeight: '600' }}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={done}
                  disabled={!pending}
                  style={{ flex: 1, paddingVertical: 13, borderRadius: 14, backgroundColor: colors.brand, alignItems: 'center', opacity: pending ? 1 : 0.4 }}>
                  <Text style={{ color: colors.onBrand, fontSize: 16, fontWeight: '700' }}>Done</Text>
                </Pressable>
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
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

/** Adds the slashes while typing: "12051990" becomes "12/05/1990". */
function formatTypedDate(raw: string) {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/** "12/05/1990" as a date, or null when it is not a real day (like 31/02/1990). */
export function parseTypedDate(text: string): Date | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!m) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day ? d : null;
}

const typedText = (d: Date) =>
  `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;

/** A date the user types as DD/MM/YYYY, with the number keypad. */
export function TypedDateField({ label, value, onChange }: { label: string; value: Date | null; onChange: (d: Date | null) => void }) {
  const [text, setText] = useState(value ? typedText(value) : '');
  const complete = text.length === 10;
  const wrong = complete && !parseTypedDate(text);

  const change = (raw: string) => {
    // Let backspace remove a slash together with the digit before it.
    const next = raw.length < text.length && text.endsWith('/') && !raw.endsWith('/') ? raw.slice(0, -1) : raw;
    const formatted = formatTypedDate(next);
    setText(formatted);
    onChange(parseTypedDate(formatted));
  };

  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        value={text}
        onChangeText={change}
        placeholder="DD/MM/YYYY"
        placeholderTextColor={colors.muted}
        keyboardType="number-pad"
        maxLength={10}
        style={[s.input, wrong && { borderColor: colors.danger }]}
      />
      {wrong && <Text style={[s.hint, { color: colors.danger }]}>Not a real date</Text>}
    </View>
  );
}
