import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { api } from './api';

// Show notifications as a banner even while the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

let currentToken: string | null = null;

/**
 * Asks for permission and sends this phone's push address to the server.
 * Quietly does nothing on simulators or when the user says no.
 */
export async function registerForPush(): Promise<void> {
  if (!Device.isDevice || Platform.OS === 'web') return;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'RideShare',
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: '#E8B04E',
      });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return;

    // Set in .env (not app.json), so anyone can open the app in Expo Go without an Expo login.
    const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID || Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
    if (!projectId) return;
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    currentToken = data;
    await api.post('/me/push-tokens', { token: data, platform: Platform.OS });
  } catch {
    // Push is optional: the in-app list still works without it.
  }
}

/** Stop sending notifications to this phone (called on log out). */
export async function unregisterPush(): Promise<void> {
  if (!currentToken) return;
  try {
    await api.post('/me/push-tokens/remove', { token: currentToken });
  } catch {
    // The server drops dead addresses by itself later.
  }
  currentToken = null;
}

/** Opens the screen a notification points to. */
export function openFromNotification(data: unknown) {
  const url = (data as { url?: unknown } | null)?.url;
  if (typeof url === 'string' && url.startsWith('/')) router.push(url as never);
}

/** Listens for taps on notifications; returns a cleanup function. */
export function listenForTaps(): () => void {
  const last = Notifications.getLastNotificationResponse();
  if (last) openFromNotification(last.notification.request.content.data);
  const sub = Notifications.addNotificationResponseReceivedListener((response) =>
    openFromNotification(response.notification.request.content.data),
  );
  return () => sub.remove();
}

export const setAppBadge = (n: number) => Notifications.setBadgeCountAsync(n).catch(() => undefined);
