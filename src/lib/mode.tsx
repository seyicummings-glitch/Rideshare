import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { useAuth } from './auth';

export type Mode = 'passenger' | 'driver';

type ModeValue = {
  /** What the app shows: passenger screens, or driver screens (approved drivers only). */
  mode: Mode;
  /** True for approved drivers, who can switch between the two. */
  canDrive: boolean;
  switchTo: (mode: Mode) => Promise<void>;
};

const ModeContext = createContext<ModeValue>({ mode: 'passenger', canDrive: false, switchTo: async () => {} });

const storageKey = (userId: string) => `app_mode_${userId}`;

/**
 * Everyone starts as a passenger. Approved drivers see the driver screens, and can
 * switch to passenger mode (to find a ride themselves) and back; the choice is kept
 * on this phone.
 */
export function ModeProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const canDrive = profile?.driver_status === 'approved';
  const [saved, setSaved] = useState<Mode | null>(null);

  useEffect(() => {
    setSaved(null);
    if (!profile) return;
    SecureStore.getItemAsync(storageKey(profile.id))
      .then((value) => setSaved(value === 'passenger' || value === 'driver' ? value : null))
      .catch(() => undefined);
  }, [profile?.id]);

  const switchTo = useCallback(
    async (next: Mode) => {
      setSaved(next);
      if (profile) await SecureStore.setItemAsync(storageKey(profile.id), next).catch(() => undefined);
      router.replace(next === 'driver' ? '/dashboard' : '/');
    },
    [profile?.id],
  );

  const mode: Mode = canDrive ? (saved ?? 'driver') : 'passenger';
  return <ModeContext.Provider value={{ mode, canDrive, switchTo }}>{children}</ModeContext.Provider>;
}

export const useMode = () => useContext(ModeContext);
