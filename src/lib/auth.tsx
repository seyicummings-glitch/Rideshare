import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { api, ApiError, rememberedEmail, session, setLoggedOutHandler } from './api';
import type { Profile } from './models';

export type Stage = 'loading' | 'loggedOut' | 'needsFace' | 'active';

type AuthValue = {
  stage: Stage;
  profile: Profile | null;
  login: (email: string, password: string, remember: boolean) => Promise<void>;
  refreshProfile: () => Promise<Profile>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [stage, setStage] = useState<Stage>('loading');
  const [profile, setProfile] = useState<Profile | null>(null);

  const loggedOut = useCallback(() => {
    setProfile(null);
    setStage('loggedOut');
  }, []);

  const refreshProfile = useCallback(async () => {
    const p = await api.get<Profile>('/me');
    setProfile(p);
    setStage(p.status === 'active' ? 'active' : 'needsFace');
    return p;
  }, []);

  useEffect(() => {
    setLoggedOutHandler(loggedOut);
    (async () => {
      await session.load();
      if (!session.hasSession) return loggedOut();
      try {
        await refreshProfile();
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) await session.clear();
        loggedOut();
      }
    })();
  }, [loggedOut, refreshProfile]);

  const value = useMemo<AuthValue>(
    () => ({
      stage,
      profile,
      refreshProfile,
      async login(email, password, remember) {
        const data = await api.post('/auth/login', { email: email.trim(), password }, false);
        await session.save(data, remember);
        await rememberedEmail.set(remember ? email.trim() : null);
        await refreshProfile();
      },
      async logout() {
        try {
          await api.post('/auth/logout');
        } catch {
          // Logging out on the phone is enough if the server cannot be reached.
        }
        await session.clear();
        loggedOut();
      },
      async deleteAccount() {
        await api.delete('/me');
        await session.clear();
        await rememberedEmail.set(null);
        loggedOut();
      },
    }),
    [stage, profile, refreshProfile, loggedOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
