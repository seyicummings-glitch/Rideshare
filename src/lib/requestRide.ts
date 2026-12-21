import { router } from 'expo-router';
import { Alert } from 'react-native';

import { api, ApiError } from './api';
import type { Place, RideRequest } from './models';

/**
 * Posts a "ride now" request for this route, so every driver near the pick-up
 * can send a price, then opens it. If one is already open, offers to open that one.
 */
export async function requestRideNow(from: Place, to: Place, seats: number) {
  try {
    const created = await api.post<RideRequest>('/ride-requests', { origin: from, destination: to, seats });
    router.push(`/my-request/${created.id}`);
  } catch (e) {
    if (e instanceof ApiError && e.code === 'REQUEST_OPEN') {
      const mine = await api.get<RideRequest[]>('/ride-requests/mine').catch(() => []);
      const open = mine.find((r) => r.status === 'open');
      Alert.alert('You already asked for a ride', 'Cancel your open request first if you want a different route.', [
        { text: 'Close', style: 'cancel' },
        ...(open ? [{ text: 'Open my request', onPress: () => router.push(`/my-request/${open.id}`) }] : []),
      ]);
      return;
    }
    throw e;
  }
}
