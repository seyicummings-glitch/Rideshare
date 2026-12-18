// The dark "night drive" look used on the welcome, login, register and reset screens.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, Ellipse, G, Line, Path, RadialGradient, Rect, Stop, LinearGradient as SvgGradient } from 'react-native-svg';

import { showError } from './ui';

export const night = {
  bg: '#070A14',
  gold: '#E8B04E',
  goldLight: '#F6CF7A',
  goldDark: '#C98E2E',
  text: '#FFFFFF',
  muted: '#A7AEC0',
  glass: 'rgba(255,255,255,0.06)',
  glassStrong: 'rgba(14,18,32,0.82)',
  border: 'rgba(255,255,255,0.14)',
  danger: '#FF8A80',
};

// ---------------------------------------------------------------------------
// Animated background
// ---------------------------------------------------------------------------

/** Same "random" numbers on every render, so the skyline doesn't jump around. */
function seeded(seed: number) {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return (x - 1) / 2147483646;
  };
}

type Building = { x: number; w: number; h: number; windows: string };

function makeSkyline(width: number, maxHeight: number, seed: number, lit: number): Building[] {
  const rand = seeded(seed);
  const buildings: Building[] = [];
  let x = 0;
  while (x < width) {
    const w = 22 + rand() * 46;
    const h = maxHeight * (0.35 + rand() * 0.65);
    let windows = '';
    if (lit > 0) {
      for (let wy = 8; wy < h - 6; wy += 9) {
        for (let wx = 5; wx < w - 6; wx += 8) {
          if (rand() < lit) windows += `M${x + wx} ${maxHeight - h + wy}h3v4h-3z`;
        }
      }
    }
    buildings.push({ x, w: w - 2, h, windows });
    x += w;
  }
  return buildings;
}

/** Moves its content to the left forever; the content is drawn twice so the loop is seamless. */
function Scroller({ width, height, duration, children }: { width: number; height: number; duration: number; children: ReactNode }) {
  const shift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(shift, { toValue: -width, duration, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [shift, width, duration]);
  return (
    <Animated.View style={{ position: 'absolute', bottom: 0, left: 0, width: width * 2, height, flexDirection: 'row', transform: [{ translateX: shift }] }}>
      <View style={{ width, height }}>{children}</View>
      <View style={{ width, height }}>{children}</View>
    </Animated.View>
  );
}

function Skyline({ width, height, seed, color, lit }: { width: number; height: number; seed: number; color: string; lit: number }) {
  const [buildings] = useState(() => makeSkyline(width, height, seed, lit));
  return (
    <Svg width={width} height={height}>
      {buildings.map((b) => (
        <G key={b.x}>
          <Rect x={b.x} y={height - b.h} width={b.w} height={b.h} fill={color} />
          {b.windows ? <Path d={b.windows} fill="#F7C96A" opacity={0.75} /> : null}
        </G>
      ))}
    </Svg>
  );
}

function Stars({ width, height }: { width: number; height: number }) {
  const [d] = useState(() => {
    const rand = seeded(7);
    let path = '';
    for (let i = 0; i < 45; i++) path += `M${rand() * width} ${rand() * height}h1.4v1.4h-1.4z`;
    return path;
  });
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      <Path d={d} fill="#fff" opacity={0.55} />
    </Svg>
  );
}

function StreetLights({ width, height }: { width: number; height: number }) {
  const gap = width / 3;
  return (
    <Svg width={width} height={height}>
      <Defs>
        <RadialGradient id="lamp" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#FFD889" stopOpacity="0.9" />
          <Stop offset="1" stopColor="#FFD889" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      {[0, 1, 2].map((i) => {
        const x = gap * i + gap / 2;
        return (
          <G key={i}>
            <Circle cx={x + 10} cy={8} r={16} fill="url(#lamp)" />
            <Line x1={x} y1={height} x2={x} y2={6} stroke="#262C40" strokeWidth={3} />
            <Line x1={x} y1={6} x2={x + 10} y2={6} stroke="#262C40" strokeWidth={3} />
            <Circle cx={x + 10} cy={8} r={2.5} fill="#FFE3A6" />
          </G>
        );
      })}
    </Svg>
  );
}

function Road({ width, height }: { width: number; height: number }) {
  const dash = 46;
  let lane = '';
  for (let x = 0; x < width; x += dash * 2) lane += `M${x} ${height * 0.55}h${dash}v3h-${dash}z`;
  return (
    <Svg width={width} height={height}>
      <Path d={lane} fill="#F2C46A" opacity={0.85} />
    </Svg>
  );
}

function Wheel({ size }: { size: number }) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 450, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return (
    <Animated.View style={{ width: size, height: size, transform: [{ rotate }] }}>
      <Svg width={size} height={size} viewBox="0 0 32 32">
        <Circle cx={16} cy={16} r={15} fill="#0B0C10" stroke="#2C303B" strokeWidth={1.5} />
        <Circle cx={16} cy={16} r={9} fill="#7E8595" />
        <Circle cx={16} cy={16} r={3} fill="#2C303B" />
        {[0, 72, 144, 216, 288].map((a) => (
          <Line
            key={a}
            x1={16}
            y1={16}
            x2={16 + 8 * Math.cos((a * Math.PI) / 180)}
            y2={16 + 8 * Math.sin((a * Math.PI) / 180)}
            stroke="#3A3F4B"
            strokeWidth={2}
          />
        ))}
      </Svg>
    </Animated.View>
  );
}

/** A dark sedan seen from the side, driving to the right. */
function Car({ width }: { width: number }) {
  const scale = width / 240;
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: -1.2, duration: 260, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 260, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [bob]);
  const wheel = 32 * scale;
  return (
    <View style={{ width: width * 1.5, height: 84 * scale }}>
      {/* headlight beam on the road ahead */}
      <Svg width={width * 1.5} height={84 * scale} style={StyleSheet.absoluteFill}>
        <Defs>
          <SvgGradient id="beam" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="#FFE7B0" stopOpacity="0.55" />
            <Stop offset="1" stopColor="#FFE7B0" stopOpacity="0" />
          </SvgGradient>
          <RadialGradient id="tail" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#FF3B3B" stopOpacity="0.7" />
            <Stop offset="1" stopColor="#FF3B3B" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Path d={`M${232 * scale} ${42 * scale} L${width * 1.5} ${30 * scale} L${width * 1.5} ${80 * scale} Z`} fill="url(#beam)" />
        <Ellipse cx={10 * scale} cy={46 * scale} rx={14 * scale} ry={10 * scale} fill="url(#tail)" />
      </Svg>
      <Animated.View style={{ position: 'absolute', left: 0, top: 0, transform: [{ translateY: bob }] }}>
        <Svg width={width} height={80 * scale} viewBox="0 0 240 80">
          <Defs>
            <SvgGradient id="body" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#2A3146" />
              <Stop offset="1" stopColor="#0C0F18" />
            </SvgGradient>
            <SvgGradient id="glass" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#5B6B8C" stopOpacity="0.9" />
              <Stop offset="1" stopColor="#1A2133" stopOpacity="0.9" />
            </SvgGradient>
          </Defs>
          <Path
            d="M10 58 L14 44 Q18 38 30 36 L70 34 Q92 16 120 14 L160 14 Q182 16 200 32 L222 36 Q234 38 236 48 L236 58 Q236 62 230 62 L206 62 A18 18 0 0 0 170 62 L74 62 A18 18 0 0 0 38 62 L16 62 Q10 62 10 58 Z"
            fill="url(#body)"
            stroke="#3B4560"
            strokeWidth={1}
          />
          <Path d="M78 34 Q96 20 120 19 L140 19 L140 34 Z" fill="url(#glass)" />
          <Path d="M146 19 L160 19 Q178 21 192 34 L146 34 Z" fill="url(#glass)" />
          <Line x1={30} y1={46} x2={228} y2={46} stroke="#E8B04E" strokeOpacity={0.5} strokeWidth={1} />
          <Ellipse cx={230} cy={43} rx={5} ry={3} fill="#FFF1CC" />
          <Rect x={11} y={42} width={6} height={6} rx={1.5} fill="#FF4040" />
        </Svg>
        <View style={{ position: 'absolute', left: 40 * scale, top: 46 * scale }}>
          <Wheel size={wheel} />
        </View>
        <View style={{ position: 'absolute', left: 172 * scale, top: 46 * scale }}>
          <Wheel size={wheel} />
        </View>
      </Animated.View>
    </View>
  );
}

/** Night sky, a moving city skyline, street lights and (optionally) a car driving on the road. */
export function NightScene({ car = false, dim = 0 }: { car?: boolean; dim?: number }) {
  const { width, height } = useWindowDimensions();
  const roadHeight = Math.round(height * 0.16);
  const carWidth = Math.min(width * 0.6, 260);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LinearGradient colors={['#04060D', '#0B1226', '#1B1E3A', '#2A2240']} locations={[0, 0.45, 0.75, 1]} style={StyleSheet.absoluteFill} />
      <Stars width={width} height={height * 0.5} />
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="moon" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#F6E7C1" stopOpacity="0.35" />
            <Stop offset="1" stopColor="#F6E7C1" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Circle cx={width * 0.82} cy={height * 0.1} r={70} fill="url(#moon)" />
        <Circle cx={width * 0.82} cy={height * 0.1} r={14} fill="#F3E6C6" opacity={0.9} />
      </Svg>

      <View style={{ position: 'absolute', left: 0, right: 0, bottom: roadHeight, height: height * 0.42 }}>
        <Scroller width={width} height={height * 0.42} duration={60000}>
          <Skyline width={width} height={height * 0.42} seed={11} color="#141A30" lit={0.05} />
        </Scroller>
        <Scroller width={width} height={height * 0.3} duration={26000}>
          <Skyline width={width} height={height * 0.3} seed={29} color="#0C1022" lit={0.22} />
        </Scroller>
        <Scroller width={width} height={70} duration={5200}>
          <StreetLights width={width} height={70} />
        </Scroller>
      </View>

      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: roadHeight }}>
        <LinearGradient colors={['#1A1C26', '#0B0C12']} style={StyleSheet.absoluteFill} />
        <View style={{ height: 2, backgroundColor: night.gold, opacity: 0.6 }} />
        <Scroller width={width} height={roadHeight} duration={1400}>
          <Road width={width} height={roadHeight} />
        </Scroller>
      </View>

      {car && (
        <View style={{ position: 'absolute', left: width * 0.12, bottom: roadHeight * 0.42 }}>
          <Car width={carWidth} />
        </View>
      )}

      {dim > 0 && <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(4,6,13,${dim})` }]} />}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Logo and controls
// ---------------------------------------------------------------------------

export function Logo({ size = 1 }: { size?: number }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <Svg width={190 * size} height={34 * size} viewBox="0 0 190 34">
        <Path d="M8 32 Q20 14 52 10 Q92 2 128 8 Q160 13 182 30" stroke="#fff" strokeWidth={3.2} fill="none" strokeLinecap="round" />
        <Path d="M128 8 Q160 13 182 30" stroke={night.gold} strokeWidth={3.2} fill="none" strokeLinecap="round" />
        <Path d="M60 14 Q90 6 118 12" stroke="#fff" strokeOpacity={0.5} strokeWidth={1.6} fill="none" strokeLinecap="round" />
      </Svg>
      <Text style={{ fontSize: 44 * size, fontWeight: '800', letterSpacing: 0.5, marginTop: -6 * size }}>
        <Text style={{ color: '#fff' }}>Ride</Text>
        <Text style={{ color: night.gold }}>Share</Text>
      </Text>
      <Text style={{ color: '#D9DCE5', fontSize: 13 * size, letterSpacing: 3, marginTop: 2 }}>Share · Ride · Travel</Text>
    </View>
  );
}

export function GoldButton({ title, onPress, disabled, style }: { title: string; onPress: () => unknown | Promise<unknown>; disabled?: boolean; style?: ViewStyle }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy || disabled) return;
    setBusy(true);
    try {
      await onPress();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Pressable onPress={run} disabled={disabled || busy} style={({ pressed }) => [{ opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }, style]}>
      <LinearGradient
        colors={[night.goldLight, night.gold, night.goldDark]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={{ height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' }}>
        {busy ? (
          <ActivityIndicator color="#1E1404" />
        ) : (
          <>
            <Text style={{ color: '#1E1404', fontSize: 18, fontWeight: '700' }}>{title}</Text>
            <Ionicons name="arrow-forward" size={20} color="#1E1404" style={{ marginLeft: 8 }} />
          </>
        )}
      </LinearGradient>
    </Pressable>
  );
}

function GoogleMark({ size = 22 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <Path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <Path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <Path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </Svg>
  );
}

export function GoogleButton({ onPress, title = 'Continue with Google' }: { onPress: () => Promise<unknown>; title?: string }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onPress();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Pressable
      onPress={run}
      style={({ pressed }) => ({
        height: 54,
        borderRadius: 14,
        backgroundColor: pressed ? '#E9EBF0' : '#F7F8FA',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
      })}>
      {busy ? (
        <ActivityIndicator color="#333" />
      ) : (
        <>
          <GoogleMark />
          <Text style={{ marginLeft: 12, fontSize: 17, fontWeight: '600', color: '#1F2430' }}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function OrLine() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginVertical: 18 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: night.border }} />
      <Text style={{ color: night.muted, marginHorizontal: 14, fontSize: 15 }}>or</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: night.border }} />
    </View>
  );
}

export function NightField({ icon, secret, style, ...props }: TextInputProps & { icon: keyof typeof Ionicons.glyphMap; secret?: boolean; style?: ViewStyle }) {
  const [hidden, setHidden] = useState(true);
  const [focused, setFocused] = useState(false);
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          height: 56,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: focused ? night.gold : night.border,
          backgroundColor: night.glass,
          paddingHorizontal: 16,
          marginBottom: 14,
        },
        style,
      ]}>
      <Ionicons name={icon} size={21} color={focused ? night.gold : night.muted} />
      <TextInput
        placeholderTextColor={night.muted}
        selectionColor={night.gold}
        secureTextEntry={secret && hidden}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{ flex: 1, color: night.text, fontSize: 17, marginLeft: 12, height: '100%' }}
        {...props}
      />
      {secret && (
        <Pressable onPress={() => setHidden(!hidden)} hitSlop={10}>
          <Ionicons name={hidden ? 'eye-off-outline' : 'eye-outline'} size={21} color={night.muted} />
        </Pressable>
      )}
    </View>
  );
}

export function NightCheck({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <Pressable onPress={() => onChange(!checked)} style={{ flexDirection: 'row', alignItems: 'flex-start' }} hitSlop={6}>
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 6,
          borderWidth: 1.5,
          borderColor: checked ? night.gold : night.muted,
          backgroundColor: checked ? night.gold : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
          marginTop: 1,
        }}>
        {checked && <Ionicons name="checkmark" size={16} color="#1E1404" />}
      </View>
      <View style={{ marginLeft: 10, flex: 1 }}>{children}</View>
    </Pressable>
  );
}

export function GlassCard({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return (
    <View
      style={[
        { backgroundColor: night.glassStrong, borderRadius: 26, borderWidth: 1, borderColor: night.border, padding: 22 },
        style,
      ]}>
      {children}
    </View>
  );
}

export function SafetyNote() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 22 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: night.border }} />
      <Text style={{ color: night.muted, marginHorizontal: 10 }}>Your safety </Text>
      <Ionicons name="shield-checkmark-outline" size={18} color={night.gold} />
      <Text style={{ color: night.muted, marginHorizontal: 10 }}> is our priority</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: night.border }} />
    </View>
  );
}

export function LinkText({ children, onPress }: { children: ReactNode; onPress: () => void }) {
  return (
    <Text onPress={onPress} style={{ color: night.gold, fontWeight: '700' }} suppressHighlighting>
      {children}
    </Text>
  );
}

/** A full night-scene page that scrolls above the keyboard, with an optional back arrow. */
export function NightPage({ children, back, car, dim = 0.25 }: { children: ReactNode; back?: boolean; car?: boolean; dim?: number }) {
  return (
    <View style={{ flex: 1, backgroundColor: night.bg }}>
      <NightScene car={car} dim={dim} />
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 22 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {back && (
              <Pressable onPress={() => router.back()} hitSlop={12} style={{ alignSelf: 'flex-start', marginBottom: 4 }}>
                <Ionicons name="chevron-back" size={28} color={night.text} />
              </Pressable>
            )}
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

/** A small night-drive picture with a moving car, for page headers inside the app. */
export function MiniScene({ height = 150, children }: { height?: number; children?: ReactNode }) {
  const { width: screen } = useWindowDimensions();
  const width = screen - 40;
  const road = 34;
  return (
    <View style={{ height, borderRadius: 22, overflow: 'hidden', borderWidth: 1, borderColor: night.border }}>
      <LinearGradient colors={['#060912', '#121A33', '#2A2240']} style={StyleSheet.absoluteFill} />
      <Stars width={width} height={height * 0.6} />
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: road, height: height * 0.55 }}>
        <Scroller width={width} height={height * 0.55} duration={40000}>
          <Skyline width={width} height={height * 0.55} seed={5} color="#141A30" lit={0.06} />
        </Scroller>
        <Scroller width={width} height={height * 0.38} duration={18000}>
          <Skyline width={width} height={height * 0.38} seed={23} color="#0C1022" lit={0.25} />
        </Scroller>
      </View>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: road, backgroundColor: '#12141C' }}>
        <View style={{ height: 1.5, backgroundColor: night.gold, opacity: 0.6 }} />
        <Scroller width={width} height={road} duration={1200}>
          <Road width={width} height={road} />
        </Scroller>
      </View>
      <View style={{ position: 'absolute', right: 8, bottom: road * 0.35 }}>
        <Car width={110} />
      </View>
      <View style={[StyleSheet.absoluteFill, { padding: 18 }]}>{children}</View>
    </View>
  );
}
