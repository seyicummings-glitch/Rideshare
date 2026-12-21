import * as WebBrowser from 'expo-web-browser';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { api, ApiError, rememberedEmail, session, setLoggedOutHandler } from './api';
import type { Profile } from './models';
import { unregisterPush } from './push';

export type Stage = 'loading' | 'loggedOut' | 'needsFace' | 'active';

type AuthValue = {
  stage: Stage;
  profile: Profile | null;
  login: (email: string, password: string, remember: boolean) => Promise<void>;
  /** Opens Google. 'consent' means the member must accept the terms first (see acceptGoogleTerms). */
  loginWithGoogle: (remember: boolean) => Promise<'done' | 'consent' | 'cancelled'>;
  acceptGoogleTerms: () => Promise<void>;
  cancelGoogle: () => Promise<void>;
  refreshProfile: () => Promise<Profile>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

type Tokens = { access_token: string; refresh_token: string };

/** Reads "a=1&b=2" from the part after # (or ?) of the address Google sends back. */
function returnParams(url: string): Record<string, string> {
  const part = url.includes('#') ? url.split('#')[1] : (url.split('?')[1] ?? '');
  const out: Record<string, string> = {};
  for (const pair of part.split('&')) {
    const [key, value = ''] = pair.split('=');
    if (key) out[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, ' '));
  }
  return out;
}

let pendingGoogle: { tokens: Tokens; remember: boolean } | null = null;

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
      async loginWithGoogle(remember) {
        // The sign-in window catches this address itself, so it also works inside Expo Go.
        const redirect = 'rideshare://auth/callback';
        const { url } = await api.get<{ url: string }>('/auth/google/url', { redirect_to: redirect });
        const result = await WebBrowser.openAuthSessionAsync(url, redirect);
        if (result.type !== 'success') return 'cancelled';

        const params = returnParams(result.url);
        if (!params.access_token || !params.refresh_token) {
          throw new ApiError(0, 'GOOGLE_FAILED', params.error_description || 'Google sign-in did not finish. Try again');
        }
        const tokens = { access_token: params.access_token, refresh_token: params.refresh_token };
        await session.save(tokens, false);
        const answer = await api.post<{ needs_consent: boolean }>('/auth/google/complete', { accept_all: false });
        if (answer.needs_consent) {
          pendingGoogle = { tokens, remember };
          return 'consent';
        }
        await session.save(tokens, remember);
        await refreshProfile();
        return 'done';
      },
      async acceptGoogleTerms() {
        if (!pendingGoogle) return;
        await api.post('/auth/google/complete', { accept_all: true, language: 'en' });
        await session.save(pendingGoogle.tokens, pendingGoogle.remember);
        pendingGoogle = null;
        await refreshProfile();
      },
      async cancelGoogle() {
        pendingGoogle = null;
        await session.clear();
      },
      async logout() {
        await unregisterPush();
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
