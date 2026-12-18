import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

/**
 * The server address. EXPO_PUBLIC_API_URL wins when set; in development the app
 * otherwise uses the computer that serves it, on port 8000.
 */
function serverUrl() {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const devHost = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${devHost ?? 'localhost'}:8000`;
}

export const API_URL = serverUrl();

/** An error from the server, with a stable code and a readable message. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: Record<string, any> = {},
  ) {
    super(message);
  }

  /** For form errors: every field message, or the password rule messages. */
  get fullMessage(): string {
    const lines = [this.message];
    if (Array.isArray(this.details.fields)) {
      for (const f of this.details.fields) {
        if (f?.message) lines.push(f.field ? `${f.field}: ${f.message}` : f.message);
      }
    }
    if (Array.isArray(this.details.messages)) {
      lines.push(...this.details.messages.map((m: string) => `• ${m}`));
    }
    return lines.join('\n');
  }
}

export type UploadFile = { field: string; uri: string; name: string; type: string };

let accessToken: string | null = null;
let refreshToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
let onLoggedOut: (() => void) | null = null;

export function setLoggedOutHandler(fn: () => void) {
  onLoggedOut = fn;
}

// With "Remember me" off, the login lives in memory only and ends when the app is closed.
let keepLoggedIn = true;

export const session = {
  get hasSession() {
    return refreshToken !== null;
  },
  async load() {
    accessToken = await SecureStore.getItemAsync('access_token');
    refreshToken = await SecureStore.getItemAsync('refresh_token');
  },
  async save(data: { access_token: string; refresh_token: string }, remember = keepLoggedIn) {
    keepLoggedIn = remember;
    accessToken = data.access_token;
    refreshToken = data.refresh_token;
    if (remember) {
      await SecureStore.setItemAsync('access_token', accessToken);
      await SecureStore.setItemAsync('refresh_token', refreshToken);
    } else {
      await SecureStore.deleteItemAsync('access_token');
      await SecureStore.deleteItemAsync('refresh_token');
    }
  },
  async clear() {
    accessToken = null;
    refreshToken = null;
    await SecureStore.deleteItemAsync('access_token');
    await SecureStore.deleteItemAsync('refresh_token');
  },
};

/** The email shown on the login screen when "Remember me" was ticked. */
export const rememberedEmail = {
  get: () => SecureStore.getItemAsync('remembered_email'),
  async set(email: string | null) {
    if (email) await SecureStore.setItemAsync('remembered_email', email);
    else await SecureStore.deleteItemAsync('remembered_email');
  },
};

function url(path: string, query?: Record<string, unknown>) {
  const params = Object.entries(query ?? {})
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return `${API_URL}/api/v1${path}${params ? `?${params}` : ''}`;
}

async function withTimeout(promise: Promise<Response>, ms: number): Promise<Response> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ApiError(0, 'TIMEOUT', 'The server took too long to answer. Try again')), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function decode(response: Response): Promise<any> {
  const text = await response.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (response.ok) return data;
  const error = data?.error;
  if (error) {
    throw new ApiError(response.status, error.code ?? 'ERROR', error.message ?? 'Something went wrong', error.details ?? {});
  }
  throw new ApiError(response.status, 'ERROR', 'Something went wrong. Try again');
}

/** Only one refresh at a time, even if several requests fail together. */
function refresh(): Promise<boolean> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const response = await withTimeout(
          fetch(url('/auth/refresh'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh_token: refreshToken }),
          }),
          20000,
        );
        if (!response.ok) return false;
        await session.save(await response.json());
        return true;
      } catch {
        return false;
      } finally {
        refreshing = null;
      }
    })();
  }
  return refreshing;
}

type Options = { method?: string; body?: unknown; query?: Record<string, unknown>; auth?: boolean; form?: FormData; timeoutMs?: number };

export async function request<T = any>(path: string, opts: Options = {}, retry = true): Promise<T> {
  const auth = opts.auth ?? true;
  const headers: Record<string, string> = {};
  if (!opts.form) headers['Content-Type'] = 'application/json';
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let response: Response;
  try {
    response = await withTimeout(
      fetch(url(path, opts.query), {
        method: opts.method ?? 'GET',
        headers,
        body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      }),
      opts.timeoutMs ?? 20000,
    );
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const detail = __DEV__ ? ` (${path}: ${e instanceof Error ? e.message : String(e)})` : '';
    throw new ApiError(0, 'OFFLINE', `Cannot reach the server. Check your connection${detail}`);
  }

  if (response.status === 401 && auth && retry && refreshToken) {
    if (await refresh()) return request<T>(path, opts, false);
    await session.clear();
    onLoggedOut?.();
  }
  return decode(response);
}

export const api = {
  get: <T = any>(path: string, query?: Record<string, unknown>) => request<T>(path, { query }),
  post: <T = any>(path: string, body?: unknown, auth = true) => request<T>(path, { method: 'POST', body: body ?? {}, auth }),
  patch: <T = any>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body: body ?? {} }),
  delete: <T = any>(path: string) => request<T>(path, { method: 'DELETE' }),
  upload: <T = any>(path: string, fields: Record<string, string>, files: UploadFile[], timeoutMs = 120000) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    // React Native's FormData sends a local file when given { uri, name, type }.
    for (const f of files) form.append(f.field, { uri: f.uri, name: f.name, type: f.type } as any);
    return request<T>(path, { method: 'POST', form, timeoutMs });
  },
};
