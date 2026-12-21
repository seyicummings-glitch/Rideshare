import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import MapView, { Marker, Polyline, type Region } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, ApiError } from '@/lib/api';
import type { Place } from '@/lib/models';
import { fetchRoute, GoogleWebMap, routeText, useGoogleMap, type DrivingRoute, type GoogleMapHandle, type LatLng } from './googleMap';
import { Button, colors, s } from './ui';

// North Cyprus, where the app starts.
export const HOME_REGION: Region = { latitude: 35.24, longitude: 33.45, latitudeDelta: 0.9, longitudeDelta: 0.9 };

/** The pick-up and drop-off of a ride, with the driving route, distance and time. */
export function RideMap({ from, to, height = 200 }: { from: Place; to: Place; height?: number }) {
  const map = useRef<MapView>(null);
  const gmap = useRef<GoogleMapHandle>(null);
  const googleReady = useGoogleMap();
  const [googleFailed, setGoogleFailed] = useState(false);
  const [route, setRoute] = useState<DrivingRoute | null>(null);
  const useGoogle = googleReady === true && !googleFailed;

  useEffect(() => {
    let live = true;
    fetchRoute(from, to)
      .then((r) => live && setRoute(r))
      .catch(() => undefined); // no route: a straight line is drawn instead
    return () => {
      live = false;
    };
  }, [from.lat, from.lng, to.lat, to.lng]);

  const path: LatLng[] = route?.points.length ? route.points : [from, to];

  useEffect(() => {
    if (useGoogle) gmap.current?.showRoute(from, to, path);
    else if (map.current && route) {
      map.current.fitToCoordinates(
        path.map((p) => ({ latitude: p.lat, longitude: p.lng })),
        { edgePadding: { top: 40, right: 40, bottom: 40, left: 40 }, animated: false },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, useGoogle]);

  const coords = path.map((p) => ({ latitude: p.lat, longitude: p.lng }));
  return (
    <View style={{ marginBottom: 12 }}>
      <View style={{ height, borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
        {googleReady === null ? null : useGoogle ? (
          <GoogleWebMap
            ref={gmap}
            mode="route"
            start={{ lat: (from.lat + to.lat) / 2, lng: (from.lng + to.lng) / 2, zoom: 10 }}
            onFail={() => setGoogleFailed(true)}
            onReady={() => gmap.current?.showRoute(from, to, path)}
          />
        ) : (
          <MapView
            ref={map}
            style={{ flex: 1 }}
            initialRegion={{
              latitude: (from.lat + to.lat) / 2,
              longitude: (from.lng + to.lng) / 2,
              latitudeDelta: Math.abs(from.lat - to.lat) * 1.6 + 0.05,
              longitudeDelta: Math.abs(from.lng - to.lng) * 1.6 + 0.05,
            }}
            onMapReady={() => map.current?.fitToCoordinates(coords, { edgePadding: { top: 40, right: 40, bottom: 40, left: 40 }, animated: false })}
            scrollEnabled={false}
            zoomEnabled={false}
            rotateEnabled={false}
            pitchEnabled={false}
          >
            <Polyline coordinates={coords} strokeColor="#1A73E8" strokeWidth={4} lineDashPattern={route ? undefined : [8, 6]} />
            <Marker coordinate={coords[0]} title={from.name} description="Pick-up" pinColor="#E8B04E" />
            <Marker coordinate={coords[coords.length - 1]} title={to.name} description="Drop-off" pinColor="#FF7A70" />
          </MapView>
        )}
      </View>
      {route && (
        <View style={[s.row, { marginTop: 8 }]}>
          <Ionicons name="car-outline" size={16} color={colors.brand} style={{ marginRight: 6 }} />
          <Text style={{ color: colors.text, fontWeight: '600', flex: 1 }}>{routeText(route)}</Text>
          {route.attribution ? <Text style={[s.muted, { fontSize: 10 }]}>{route.attribution}</Text> : null}
        </View>
      )}
    </View>
  );
}

type Suggestion = { key: string; title: string; sub?: string; placeId?: string; lat?: number; lng?: number };

const newSession = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/** A readable name from the phone's own address lookup. */
function addressName(a: Location.LocationGeocodedAddress) {
  const street = [a.street, a.streetNumber].filter(Boolean).join(' ');
  const first = a.name && a.name !== a.streetNumber ? a.name : street;
  const parts = [first, a.district, a.city ?? a.subregion].filter(Boolean) as string[];
  return [...new Set(parts)].slice(0, 2).join(', ');
}

/** Name of a spot: Google through the server when it is set up, otherwise the phone. */
async function nameOf(lat: number, lng: number, useGoogle: boolean): Promise<{ name: string; googleOff?: boolean }> {
  if (useGoogle) {
    try {
      const place = await api.get<Place>('/places/reverse', { lat, lng });
      if (place.name) return { name: place.name };
    } catch (e) {
      if (e instanceof ApiError && e.code === 'PLACES_NOT_CONFIGURED') useGoogle = false;
    }
  }
  try {
    const [found] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    const name = found ? addressName(found) : '';
    if (name) return { name, googleOff: !useGoogle };
  } catch {
    // fall through to coordinates
  }
  return { name: `Pinned spot (${lat.toFixed(4)}, ${lng.toFixed(4)})`, googleOff: !useGoogle };
}

/**
 * Full-screen map to choose a place, like a maps app: search any address,
 * jump to where you are now, or move the map so the pin sits on the exact spot.
 */
export function PlaceMapPicker({ visible, title, start, onClose, onPick }: {
  visible: boolean;
  title: string;
  start?: Place | null;
  onClose: () => void;
  onPick: (p: Place) => void;
}) {
  const map = useRef<MapView>(null);
  const gmap = useRef<GoogleMapHandle>(null);
  const googleReady = useGoogleMap();
  const [googleFailed, setGoogleFailed] = useState(false);
  const useGoogle = googleReady === true && !googleFailed;
  const insets = useSafeAreaInsets();
  const [center, setCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [locating, setLocating] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Suggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const google = useRef(true);
  const session = useRef(newSession());
  const knownName = useRef<string | null>(null); // set when a search result moves the map
  const lookupId = useRef(0);

  /** Moves the map; zoom is like Google's (15 = streets, 17 = buildings). */
  const flyTo = (lat: number, lng: number, zoom = 15) => {
    if (useGoogle) gmap.current?.flyTo(lat, lng, zoom);
    else {
      const delta = 360 / 2 ** zoom;
      map.current?.animateToRegion({ latitude: lat, longitude: lng, latitudeDelta: delta, longitudeDelta: delta }, 600);
    }
  };

  const showMe = (pos: Location.LocationObject) =>
    gmap.current?.setMe(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy ?? 30);

  const goToMe = async (quiet = false) => {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        if (!quiet) Alert.alert('Location is off', 'Allow location for Expo Go / RideShare in your iPhone Settings to use your current position.');
        return;
      }
      const last = await Location.getLastKnownPositionAsync();
      if (last) {
        showMe(last);
        flyTo(last.coords.latitude, last.coords.longitude, 15);
      }
      const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      knownName.current = null;
      showMe(now);
      flyTo(now.coords.latitude, now.coords.longitude, 17);
    } catch {
      if (!quiet) Alert.alert('Oops', 'Could not find your position. Try again outside or near a window.');
    } finally {
      setLocating(false);
    }
  };

  // Open on the chosen place, or on where the user is now.
  useEffect(() => {
    if (!visible) return;
    setQuery('');
    setResults([]);
    session.current = newSession();
    if (start) {
      knownName.current = start.name;
      setName(start.name);
      setCenter({ lat: start.lat, lng: start.lng });
    } else {
      setName(null);
      setCenter(null);
      goToMe(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Keep the blue "you are here" dot moving on the Google map.
  useEffect(() => {
    if (!visible || !useGoogle) return;
    let sub: Location.LocationSubscription | null = null;
    let live = true;
    (async () => {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted' || !live) return;
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 5 }, showMe);
      if (!live) sub.remove();
    })();
    return () => {
      live = false;
      sub?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, useGoogle, locating]);

  // Name the spot under the pin once the map stops moving.
  const onMoved = async (lat: number, lng: number) => {
    const r = { latitude: lat, longitude: lng };
    setCenter({ lat, lng });
    if (knownName.current) {
      setName(knownName.current);
      knownName.current = null;
      return;
    }
    const id = ++lookupId.current;
    setLooking(true);
    const found = await nameOf(r.latitude, r.longitude, google.current);
    if (found.googleOff) google.current = false;
    if (id === lookupId.current) {
      setName(found.name);
      setLooking(false);
    }
  };

  // Search while typing (Google suggestions, or the phone's own search).
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    let live = true;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        if (google.current) {
          try {
            const list = await api.get<{ place_id: string; name: string; address: string; lat?: number | null; lng?: number | null }[]>('/places/autocomplete', {
              q,
              session: session.current,
              ...(center ? { lat: center.lat, lng: center.lng } : {}),
            });
            if (live) {
              setResults(
                list.map((s) =>
                  // OpenStreetMap results come with their position; Google ones need a details call.
                  s.lat != null && s.lng != null
                    ? { key: s.place_id, title: s.name, sub: s.address, lat: s.lat, lng: s.lng }
                    : { key: s.place_id, title: s.name, sub: s.address, placeId: s.place_id },
                ),
              );
            }
            return;
          } catch (e) {
            if (e instanceof ApiError && e.code === 'PLACES_NOT_CONFIGURED') google.current = false;
            else throw e;
          }
        }
        const spots = (await Location.geocodeAsync(q)).slice(0, 5);
        const named = await Promise.all(
          spots.map(async (p, i) => {
            const [a] = await Location.reverseGeocodeAsync({ latitude: p.latitude, longitude: p.longitude }).catch(() => []);
            return {
              key: `${i}-${p.latitude}`,
              title: a ? addressName(a) || q : q,
              sub: a ? [a.city, a.region, a.country].filter(Boolean).join(', ') : undefined,
              lat: p.latitude,
              lng: p.longitude,
            };
          }),
        );
        if (live) setResults(named);
      } catch {
        if (live) setResults([]);
      } finally {
        if (live) setSearching(false);
      }
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const chooseResult = async (item: Suggestion) => {
    Keyboard.dismiss();
    setResults([]);
    setQuery(item.title);
    let lat = item.lat;
    let lng = item.lng;
    if (item.placeId) {
      try {
        const place = await api.get<Place>(`/places/details/${encodeURIComponent(item.placeId)}`, { session: session.current });
        lat = place.lat;
        lng = place.lng;
        session.current = newSession();
      } catch {
        Alert.alert('Oops', 'Could not open that place. Try again');
        return;
      }
    }
    if (lat === undefined || lng === undefined) return;
    knownName.current = item.title;
    setName(item.title);
    flyTo(lat, lng, 17);
  };

  const confirm = () => {
    if (center && name) onPick({ name, lat: center.lat, lng: center.lng });
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        {googleReady === null ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator color={colors.brand} size="large" />
          </View>
        ) : useGoogle ? (
          <GoogleWebMap
            ref={gmap}
            start={start ? { lat: start.lat, lng: start.lng, zoom: 17 } : { lat: HOME_REGION.latitude, lng: HOME_REGION.longitude, zoom: 9 }}
            onCenter={onMoved}
            onMoving={() => Keyboard.dismiss()}
            onFail={() => setGoogleFailed(true)}
          />
        ) : (
          <MapView
            ref={map}
            style={{ flex: 1 }}
            initialRegion={start ? { latitude: start.lat, longitude: start.lng, latitudeDelta: 0.005, longitudeDelta: 0.005 } : HOME_REGION}
            showsUserLocation
            showsMyLocationButton={false}
            showsCompass={false}
            onRegionChangeComplete={(r) => onMoved(r.latitude, r.longitude)}
            onPress={(e) => {
              Keyboard.dismiss();
              const c = e.nativeEvent.coordinate;
              flyTo(c.latitude, c.longitude, 16);
            }}
          />
        )}

        {/* The pin always stays in the middle; move the map under it. */}
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ marginBottom: 44, alignItems: 'center' }}>
            <Ionicons name="location" size={48} color={colors.danger} />
            <View style={{ width: 8, height: 4, borderRadius: 4, backgroundColor: 'rgba(0,0,0,0.35)', marginTop: -4 }} />
          </View>
        </View>

        {/* Search bar */}
        <View style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12 }}>
          <View style={[s.row, { backgroundColor: '#fff', borderRadius: 28, paddingHorizontal: 14, height: 54, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 6 }]}>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="arrow-back" size={24} color="#333" />
            </Pressable>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={`Search ${title.toLowerCase()}`}
              placeholderTextColor="#777"
              returnKeyType="search"
              style={{ flex: 1, fontSize: 17, color: '#111', marginHorizontal: 10 }}
            />
            {searching ? (
              <ActivityIndicator color="#555" />
            ) : query ? (
              <Pressable onPress={() => setQuery('')} hitSlop={10}>
                <Ionicons name="close" size={22} color="#555" />
              </Pressable>
            ) : (
              <Ionicons name="search" size={22} color="#555" />
            )}
          </View>

          {results.length > 0 ? (
            <View style={{ backgroundColor: '#fff', borderRadius: 18, marginTop: 8, paddingVertical: 4, maxHeight: 320, overflow: 'hidden', elevation: 6 }}>
              <ScrollView keyboardShouldPersistTaps="handled">
                {results.map((r) => (
                  <Pressable key={r.key} onPress={() => chooseResult(r)} style={({ pressed }) => [s.row, { paddingHorizontal: 14, paddingVertical: 12 }, pressed && { backgroundColor: '#f1f1f1' }]}>
                    <Ionicons name="location-outline" size={20} color="#666" style={{ marginRight: 12 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: '#111', fontSize: 16 }} numberOfLines={1}>{r.title}</Text>
                      {r.sub ? <Text style={{ color: '#777', fontSize: 13 }} numberOfLines={1}>{r.sub}</Text> : null}
                    </View>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : (
            <Pressable onPress={() => goToMe()} style={[s.row, { alignSelf: 'flex-start', backgroundColor: '#fff', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8, marginTop: 10, elevation: 4 }]}>
              <Ionicons name="navigate" size={16} color="#1A73E8" style={{ marginRight: 6 }} />
              <Text style={{ color: '#111', fontWeight: '600' }}>Use my current location</Text>
            </Pressable>
          )}
        </View>

        {/* My location button */}
        <Pressable
          onPress={() => goToMe()}
          style={{ position: 'absolute', right: 16, bottom: 190 + insets.bottom, width: 54, height: 54, borderRadius: 27, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, elevation: 6 }}
        >
          {locating ? <ActivityIndicator color="#1A73E8" /> : <Ionicons name="locate" size={26} color="#1A73E8" />}
        </Pressable>

        {/* Chosen spot */}
        <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, paddingBottom: Math.max(insets.bottom, 16) }}>
          <Text style={s.muted}>{title}</Text>
          <View style={[s.row, { minHeight: 30, marginTop: 4, marginBottom: 8 }]}>
            <Ionicons name="location" size={20} color={colors.brand} style={{ marginRight: 8 }} />
            {looking || (!name && center) ? (
              <Text style={{ color: colors.muted, fontSize: 16 }}>Finding the address…</Text>
            ) : (
              <Text style={{ color: name ? colors.text : colors.muted, fontSize: 17, fontWeight: '600', flex: 1 }} numberOfLines={2}>
                {name ?? 'Move the map to put the pin on your spot'}
              </Text>
            )}
          </View>
          <Button title="Choose this place" onPress={confirm} disabled={!center || !name || looking} />
          {!useGoogle && <Text style={[s.muted, { fontSize: 11, textAlign: 'center', marginTop: 4 }]}>Search and addresses © OpenStreetMap contributors</Text>}
        </View>
      </View>
    </Modal>
  );
}
