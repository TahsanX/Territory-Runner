import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';

/**
 * Supabase Auth on mobile.
 *
 * This is where the Phase 1 decision to use Supabase Auth pays off twice:
 * there is no custom mobile token flow to write, and token refresh and secure
 * persistence come with the client.
 */

const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string>;

export const SUPABASE_URL = extra.supabaseUrl || '';
export const SUPABASE_ANON_KEY = extra.supabaseAnonKey || '';

/**
 * Sessions go in the Keychain / Android Keystore, never AsyncStorage.
 *
 * AsyncStorage is plaintext on disk; an auth token sitting there is readable on
 * a rooted or jailbroken device, and by anything with filesystem access.
 *
 * SecureStore has a 2048-byte limit per value, and a Supabase session with a
 * large JWT can approach it, so oversized values are chunked.
 */
const CHUNK = 1800;

const secureAdapter = {
  getItem: async (key: string): Promise<string | null> => {
    try {
      const head = await SecureStore.getItemAsync(key);
      if (head === null) return null;
      if (!head.startsWith('__chunks__:')) return head;

      const count = Number(head.split(':')[1]);
      let out = '';
      for (let i = 0; i < count; i++) {
        const part = await SecureStore.getItemAsync(`${key}.${i}`);
        if (part === null) return null;   // incomplete write; treat as absent
        out += part;
      }
      return out;
    } catch {
      return null;
    }
  },

  setItem: async (key: string, value: string): Promise<void> => {
    try {
      if (value.length <= CHUNK) {
        await SecureStore.setItemAsync(key, value);
        return;
      }
      const count = Math.ceil(value.length / CHUNK);
      for (let i = 0; i < count; i++) {
        await SecureStore.setItemAsync(`${key}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK));
      }
      await SecureStore.setItemAsync(key, `__chunks__:${count}`);
    } catch (err) {
      console.warn('[auth] could not persist session:', (err as Error).message);
    }
  },

  removeItem: async (key: string): Promise<void> => {
    try {
      const head = await SecureStore.getItemAsync(key);
      if (head?.startsWith('__chunks__:')) {
        const count = Number(head.split(':')[1]);
        for (let i = 0; i < count; i++) {
          await SecureStore.deleteItemAsync(`${key}.${i}`);
        }
      }
      await SecureStore.deleteItemAsync(key);
    } catch { /* already gone */ }
  },
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: secureAdapter,
    storageKey: 'tr-session',
    persistSession: true,
    autoRefreshToken: true,
    // Nothing here completes a sign-in from a browser URL: the app is email
    // and password only.
    detectSessionInUrl: false,
  },
});

/** The current access token, refreshed if it has expired. */
export async function accessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function currentUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? null;
}

export async function signInWithPassword(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}
