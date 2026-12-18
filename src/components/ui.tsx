import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { LinearGradient } from 'expo-linear-gradient';

import { ApiError } from '@/lib/api';

// Night theme: dark blue backgrounds with gold highlights.
export const colors = {
  brand: '#E8B04E',
  brandLight: 'rgba(232,176,78,0.16)',
  onBrand: '#1E1404',
  text: '#F3F4F8',
  muted: '#9AA3B5',
  border: 'rgba(255,255,255,0.12)',
  bg: '#0A0E1A',
  card: '#141A2B',
  input: '#10162A',
  danger: '#FF7A70',
  dangerLight: 'rgba(255,122,112,0.15)',
};

export function errorText(e: unknown) {
  return e instanceof ApiError ? e.fullMessage : 'Something went wrong. Try again';
}

export function showError(e: unknown) {
  Alert.alert('Oops', errorText(e));
}

export function confirm(title: string, message: string, yes = 'Yes'): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: 'No', style: 'cancel', onPress: () => resolve(false) },
      { text: yes, style: 'destructive', onPress: () => resolve(true) },
    ]),
  );
}

/** A button that shows a spinner and blocks double taps while `onPress` runs. */
export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  icon,
  style,
}: {
  title: string;
  onPress?: () => unknown | Promise<unknown>;
  variant?: 'primary' | 'outline' | 'danger';
  disabled?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: ViewStyle;
}) {
  const [busy, setBusy] = useState(false);
  const inactive = disabled || busy || !onPress;
  const run = async () => {
    if (inactive) return;
    setBusy(true);
    try {
      await onPress?.();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };
  const fg = variant === 'primary' ? colors.onBrand : variant === 'danger' ? colors.danger : colors.brand;
  const content = busy ? (
    <ActivityIndicator color={fg} />
  ) : (
    <View style={s.row}>
      {icon && <Ionicons name={icon} size={20} color={fg} style={{ marginRight: 8 }} />}
      <Text style={[s.buttonText, { color: fg }]}>{title}</Text>
    </View>
  );
  return (
    <Pressable
      onPress={run}
      style={({ pressed }) => [
        { marginVertical: 6, borderRadius: 14, overflow: 'hidden' },
        inactive && { opacity: 0.45 },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      {variant === 'primary' ? (
        <LinearGradient colors={['#F6CF7A', '#E8B04E', '#C98E2E']} style={s.button}>
          {content}
        </LinearGradient>
      ) : (
        <View style={[s.button, { borderWidth: 1.5, borderColor: fg, borderRadius: 14 }]}>{content}</View>
      )}
    </Pressable>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.muted} style={[s.input, props.multiline && { minHeight: 80 }]} {...props} />
      {hint && <Text style={s.hint}>{hint}</Text>}
    </View>
  );
}

/** A labelled box that looks like a field and opens something when tapped. */
export function SelectBox({ label, value, placeholder, icon, onPress }: {
  label: string;
  value?: string | null;
  placeholder?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
}) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={s.label}>{label}</Text>
      <Pressable onPress={onPress} style={[s.input, s.row]}>
        {icon && <Ionicons name={icon} size={18} color={colors.brand} style={{ marginRight: 8 }} />}
        <Text style={{ flex: 1, color: value ? colors.text : colors.muted, fontSize: 16 }} numberOfLines={1}>
          {value || placeholder || 'Choose'}
        </Text>
        <Ionicons name="chevron-down" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

export function Stepper({ label, value, min, max, onChange }: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <View style={[s.row, { marginBottom: 14, justifyContent: 'space-between' }]}>
      <Text style={{ fontSize: 16, color: colors.text }}>{label}</Text>
      <View style={s.row}>
        <Pressable disabled={value <= min} onPress={() => onChange(value - 1)} style={[s.stepBtn, value <= min && { opacity: 0.3 }]}>
          <Ionicons name="remove" size={20} color={colors.brand} />
        </Pressable>
        <Text style={{ fontSize: 18, fontWeight: '600', width: 36, textAlign: 'center', color: colors.text }}>{value}</Text>
        <Pressable disabled={value >= max} onPress={() => onChange(value + 1)} style={[s.stepBtn, value >= max && { opacity: 0.3 }]}>
          <Ionicons name="add" size={20} color={colors.brand} />
        </Pressable>
      </View>
    </View>
  );
}

export function Checkbox({ checked, onChange, label, sub }: { checked: boolean; onChange: (v: boolean) => void; label: string; sub?: string }) {
  return (
    <Pressable onPress={() => onChange(!checked)} style={[s.row, { marginBottom: 12, alignItems: 'flex-start' }]}>
      <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={24} color={colors.brand} />
      <View style={{ marginLeft: 10, flex: 1 }}>
        <Text style={{ fontSize: 15, color: colors.text }}>{label}</Text>
        {sub && <Text style={s.hint}>{sub}</Text>}
      </View>
    </Pressable>
  );
}

export function Toggle({ value, onChange, label, sub }: { value: boolean; onChange: (v: boolean) => void; label: string; sub?: string }) {
  return (
    <Pressable onPress={() => onChange(!value)} style={[s.row, { marginBottom: 14 }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, color: colors.text }}>{label}</Text>
        {sub && <Text style={s.hint}>{sub}</Text>}
      </View>
      <Ionicons name={value ? 'toggle' : 'toggle-outline'} size={40} color={value ? colors.brand : colors.muted} />
    </Pressable>
  );
}

export function Card({ children, onPress, style }: { children: ReactNode; onPress?: () => void; style?: ViewStyle }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }, style]}>
      {children}
    </Pressable>
  );
}

export function Chip({ text, tone = 'neutral' }: { text: string; tone?: 'good' | 'bad' | 'neutral' }) {
  const bg = tone === 'good' ? colors.brandLight : tone === 'bad' ? colors.dangerLight : 'rgba(255,255,255,0.08)';
  const fg = tone === 'good' ? colors.brand : tone === 'bad' ? colors.danger : colors.text;
  return (
    <View style={[s.chip, { backgroundColor: bg }]}>
      <Text style={{ fontSize: 13, color: fg, fontWeight: '600' }}>{text}</Text>
    </View>
  );
}

export function Screen({ children, scroll = true, style }: { children: ReactNode; scroll?: boolean; style?: ViewStyle }) {
  if (!scroll) return <View style={[{ flex: 1, backgroundColor: colors.bg }, style]}>{children}</View>;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={[{ padding: 20, paddingBottom: 40 }, style]} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

export function Empty({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={{ alignItems: 'center', padding: 40 }}>
      <View style={{ backgroundColor: colors.brandLight, borderRadius: 40, padding: 18 }}>
        <Ionicons name={icon} size={44} color={colors.brand} />
      </View>
      <Text style={{ textAlign: 'center', marginTop: 12, color: colors.muted, fontSize: 16 }}>{text}</Text>
    </View>
  );
}

export function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40, backgroundColor: colors.bg }}>
      <ActivityIndicator size="large" color={colors.brand} />
    </View>
  );
}

export function ErrorView({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <View style={{ alignItems: 'center', padding: 32 }}>
      <Text style={{ textAlign: 'center', color: colors.text, marginBottom: 16 }}>{errorText(error)}</Text>
      <Button title="Retry" variant="outline" onPress={onRetry} />
    </View>
  );
}

/** Loads data each time the screen comes into view, and again when `deps` change. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await loadRef.current());
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useCallback(() => {
      reload();
    }, [reload, ...deps]),
  );

  return { data, error, loading, reload };
}

export const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  button: { height: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  buttonText: { fontSize: 17, fontWeight: '700' },
  label: { fontSize: 14, color: colors.muted, marginBottom: 6 },
  hint: { fontSize: 13, color: colors.muted, marginTop: 4 },
  input: {
    backgroundColor: colors.input,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 16,
    color: colors.text,
  },
  stepBtn: { width: 40, height: 40, borderRadius: 20, borderWidth: 1.5, borderColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: colors.card, borderRadius: 18, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: colors.border, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, alignSelf: 'flex-start' },
  title: { fontSize: 26, fontWeight: '700', color: colors.text, marginBottom: 16 },
  h2: { fontSize: 18, fontWeight: '600', color: colors.text, marginTop: 16, marginBottom: 8 },
  body: { fontSize: 16, color: colors.text, lineHeight: 22 },
  muted: { fontSize: 14, color: colors.muted },
});
