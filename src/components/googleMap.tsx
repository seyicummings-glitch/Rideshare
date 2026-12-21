import { Ionicons } from '@expo/vector-icons';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ComponentType, type Ref } from 'react';
import { Linking, Pressable, Text, View, type ViewStyle } from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';

// The package's own typings resolve to `never` with this React version; same component, plain props.
const MapWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebView> }>;

import { api, API_URL } from '@/lib/api';
import type { Place } from '@/lib/models';
import { s } from './ui';

export type LatLng = { lat: number; lng: number };

// ---- is the Google map set up on the server? ---------------------------------------

let googleCheck: Promise<boolean> | null = null;

function checkGoogle(): Promise<boolean> {
  if (!googleCheck) {
    googleCheck = api
      .get<{ google: boolean }>('/maps/config')
      .then((c) => c.google)
      .catch(() => {
        googleCheck = null; // ask again next time
        return false;
      });
  }
  return googleCheck;
}

/** null while checking, then true when the real Google map can be shown. */
export function useGoogleMap(): boolean | null {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    checkGoogle().then((v) => live && setOk(v));
    return () => {
      live = false;
    };
  }, []);
  return ok;
}

// ---- the Google map in a web view ---------------------------------------------------

export type GoogleMapHandle = {
  flyTo: (lat: number, lng: number, zoom?: number) => void;
  setMe: (lat: number, lng: number, accuracy?: number) => void;
  showRoute: (from: Place, to: Place, points: LatLng[]) => void;
};

type Props = {
  start: LatLng & { zoom: number };
  mode?: 'pick' | 'route';
  style?: ViewStyle;
  onCenter?: (lat: number, lng: number) => void;
  onMoving?: () => void;
  onReady?: () => void;
  onFail?: () => void;
};

/** A real Google map (Maps JavaScript API), drawn by a page the server sends. */
export const GoogleWebMap = forwardRef<GoogleMapHandle, Props>(function GoogleWebMap(
  { start, mode = 'pick', style, onCenter, onMoving, onReady, onFail },
  ref,
) {
  const web = useRef<WebView>(null);
  const ready = useRef(false);
  const queue = useRef<string[]>([]);

  const run = (js: string) => {
    if (ready.current) web.current?.injectJavaScript(`${js}; true;`);
    else queue.current.push(js);
  };

  useImperativeHandle(ref, () => ({
    flyTo: (lat, lng, zoom) => run(`window.rs.flyTo(${lat}, ${lng}, ${zoom ?? 'undefined'})`),
    setMe: (lat, lng, accuracy) => run(`window.rs.setMe(${lat}, ${lng}, ${accuracy ?? 30})`),
    showRoute: (from, to, points) =>
      run(`window.rs.showRoute(${JSON.stringify({ lat: from.lat, lng: from.lng, name: from.name })}, ${JSON.stringify({ lat: to.lat, lng: to.lng, name: to.name })}, ${JSON.stringify(points)})`),
  }));

  const onMessage = (e: WebViewMessageEvent) => {
    let msg: { type: string; lat?: number; lng?: number };
    try {
      msg = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (msg.type === 'ready') {
      ready.current = true;
      for (const js of queue.current) web.current?.injectJavaScript(`${js}; true;`);
      queue.current = [];
      onReady?.();
    } else if (msg.type === 'center' && msg.lat !== undefined && msg.lng !== undefined) {
      onCenter?.(msg.lat, msg.lng);
    } else if (msg.type === 'moving') {
      onMoving?.();
    } else if (msg.type === 'error') {
      onFail?.();
    }
  };

  const uri = `${API_URL}/api/v1/maps/embed?lat=${start.lat}&lng=${start.lng}&zoom=${start.zoom}&mode=${mode}`;
  return (
    <MapWebView
      ref={web}
      source={{ uri }}
      style={[{ flex: 1, backgroundColor: '#e5e3df' }, style]}
      originWhitelist={['*']}
      onMessage={onMessage}
      onError={() => onFail?.()}
      onHttpError={() => onFail?.()}
      scrollEnabled={false}
      bounces={false}
      javaScriptEnabled
      setSupportMultipleWindows={false}
      // Links inside the map (like "Terms") open in the browser, not in the map view.
      onShouldStartLoadWithRequest={(req: ShouldStartLoadRequest) => {
        if (req.url.startsWith(API_URL) || req.url.startsWith('about:')) return true;
        if (req.navigationType === 'click') Linking.openURL(req.url);
        return req.navigationType !== 'click';
      }}
    />
  );
});

// ---- routes and directions ------------------------------------------------------------

export type DrivingRoute = { distance_m: number; duration_s: number; points: LatLng[]; source?: string; attribution?: string | null };

export function routeText(r: DrivingRoute) {
  const km = r.distance_m / 1000;
  const mins = Math.round(r.duration_s / 60);
  const time = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km · ${time} by car`;
}

export function fetchRoute(from: LatLng, to: LatLng) {
  return api.get<DrivingRoute>('/maps/route', { from_lat: from.lat, from_lng: from.lng, to_lat: to.lat, to_lng: to.lng });
}

/** Opens turn-by-turn directions in Google Maps (the app if installed, otherwise the website). */
export function openDirections(to: LatLng, from?: LatLng) {
  const params = [`api=1`, `destination=${to.lat},${to.lng}`, `travelmode=driving`];
  if (from) params.push(`origin=${from.lat},${from.lng}`);
  return Linking.openURL(`https://www.google.com/maps/dir/?${params.join('&')}`);
}

export function NavigateButton({ to, label }: { to: Place; label: string }) {
  return (
    <Pressable
      onPress={() => openDirections(to)}
      style={({ pressed }) => [s.row, { backgroundColor: '#1A73E8', borderRadius: 14, paddingVertical: 12, paddingHorizontal: 16, marginVertical: 6, justifyContent: 'center' }, pressed && { opacity: 0.8 }]}
    >
      <Ionicons name="navigate" size={20} color="#fff" style={{ marginRight: 8 }} />
      <View style={{ flexShrink: 1 }}>
        <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>{label}</Text>
        <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }} numberOfLines={1}>
          {to.name}
        </Text>
      </View>
    </Pressable>
  );
}
