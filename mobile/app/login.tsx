import { useState } from 'react';
import {
  View, Text, TextInput, Pressable, StyleSheet,
  KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator,
} from 'react-native';

import {
  ENABLE_GOOGLE_OAUTH,
  signInWithGoogle,
  signInWithPassword,
} from '../lib/supabase';
import { api } from '../lib/api';
import { colors, radius, shadow, spacing, type as t } from '../lib/theme';

type Mode = 'signin' | 'signup' | 'forgot';

const COPY: Record<Mode, { sub: string; submit: string; switch: string }> = {
  signin: {
    sub: 'Sign in to claim your ground.',
    submit: 'Sign in',
    switch: 'No account? Create one',
  },
  signup: {
    sub: 'Start claiming territory on your next run.',
    submit: 'Create account',
    switch: 'Already have an account? Sign in',
  },
  forgot: {
    sub: "Enter your email and we'll send you a reset link.",
    submit: 'Send reset link',
    switch: 'Remember your password? Sign in',
  },
};

/**
 * Sign in / sign up / forgot password.
 *
 * Supabase Auth handles OAuth and sign-in. Signup and password reset go through
 * the Express API, which sends both emails with Resend, same as the web app.
 */
export default function Login() {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  /** Supabase's messages are terse; turn them into something actionable. */
  function friendly(raw: string): string {
    const m = raw.toLowerCase();
    if (m.includes('invalid login credentials')) return 'That email and password do not match.';
    if (m.includes('email not confirmed')) return 'Confirm your email first — check your inbox.';
    if (m.includes('already registered') || m.includes('already been registered')) {
      return 'That email already has an account. Try signing in.';
    }
    if (m.includes('rate limit')) return 'Too many attempts. Wait a minute and try again.';
    if (m.includes('cancelled')) return '';
    return raw;
  }

  async function google() {
    setError(''); setNotice(''); setBusy(true);
    try {
      await signInWithGoogle();
      // The auth listener in _layout.tsx navigates on success.
    } catch (err: any) {
      setError(friendly(err?.message ?? 'Google sign-in failed.'));
    } finally {
      setBusy(false);
    }
  }

  function switchTo(next: Mode) {
    setMode(next);
    setPassword('');
    setConfirm('');
    setError('');
    setNotice('');
  }

  async function submit() {
    setError(''); setNotice('');

    const address = email.trim();
    if (mode === 'signup' && username.trim().length < 2) {
      return setError('Enter a display name of at least 2 characters.');
    }
    if (!address) return setError('Enter your email address.');
    if (mode === 'signin' && !password) return setError('Enter your password.');
    if (mode === 'signup') {
      if (password.length < 8) return setError('Password must be at least 8 characters.');
      if (password !== confirm) return setError('The passwords do not match.');
    }

    setBusy(true);
    try {
      if (mode === 'signin') {
        await signInWithPassword(address, password);
      } else if (mode === 'signup') {
        await api.signup(address, password, username.trim());
        // There is no session until the emailed link is confirmed.
        switchTo('signin');
        setNotice(`Account created. Open the link we sent to ${address}, then sign in.`);
      } else {
        await api.forgotPassword(address);
        // Worded so it never reveals whether the account exists.
        switchTo('signin');
        setNotice('If an account exists for that email, we sent a password-reset link. It expires in 1 hour.');
      }
    } catch (err: any) {
      setError(friendly(err?.message ?? 'Something went wrong.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={s.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">

        <View style={s.brand}>
          <View style={s.mark}>
            <Text style={s.markText}>TR</Text>
          </View>
          <Text style={s.title}>Territory Runner</Text>
          <Text style={s.sub}>{COPY[mode].sub}</Text>
        </View>

        <View style={s.card}>
          {ENABLE_GOOGLE_OAUTH && mode !== 'forgot' && (
            <>
              <Pressable
                style={[s.btn, s.btnOauth, busy && s.disabled]}
                onPress={google}
                disabled={busy}
              >
                <Text style={s.btnOauthText}>
                  {mode === 'signin' ? 'Continue with Google' : 'Sign up with Google'}
                </Text>
              </Pressable>

              <View style={s.divider}>
                <View style={s.line} />
                <Text style={s.dividerText}>or</Text>
                <View style={s.line} />
              </View>
            </>
          )}

          {mode === 'signup' && (
            <View style={s.field}>
              <Text style={s.label}>Display name</Text>
              <TextInput
                style={s.input}
                value={username}
                onChangeText={setUsername}
                placeholder="Shown on the leaderboard"
                placeholderTextColor={colors.ink[400]}
                autoCapitalize="words"
                autoCorrect={false}
                editable={!busy}
              />
            </View>
          )}

          <View style={s.field}>
            <Text style={s.label}>Email</Text>
            <TextInput
              style={s.input}
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={colors.ink[400]}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              editable={!busy}
            />
          </View>

          {mode !== 'forgot' && (
            <View style={s.field}>
              <Text style={s.label}>Password</Text>
              <TextInput
                style={s.input}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                editable={!busy}
              />
              {mode === 'signup' && <Text style={s.hint}>At least 8 characters.</Text>}
            </View>
          )}

          {mode === 'signup' && (
            <View style={s.field}>
              <Text style={s.label}>Confirm password</Text>
              <TextInput
                style={s.input}
                value={confirm}
                onChangeText={setConfirm}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="new-password"
                editable={!busy}
              />
            </View>
          )}

          {!!error && <Text style={s.error}>{error}</Text>}
          {!!notice && <Text style={s.notice}>{notice}</Text>}

          <Pressable
            style={[s.btn, s.btnPrimary, busy && s.disabled]}
            onPress={submit}
            disabled={busy}
          >
            {busy
              ? <ActivityIndicator color={colors.white} />
              : <Text style={s.btnPrimaryText}>{COPY[mode].submit}</Text>}
          </Pressable>

          {mode === 'signin' && (
            <Pressable
              onPress={() => switchTo('forgot')}
              style={s.switchMode}
              disabled={busy}
            >
              <Text style={s.switchText}>Forgot your password?</Text>
            </Pressable>
          )}

          <Pressable
            onPress={() => switchTo(mode === 'signin' ? 'signup' : 'signin')}
            style={s.switchMode}
            disabled={busy}
          >
            <Text style={s.switchText}>{COPY[mode].switch}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ink[100] },
  content: { flexGrow: 1, justifyContent: 'center', padding: spacing.lg, gap: spacing.xl },

  brand: { alignItems: 'center', gap: spacing.xs },
  mark: {
    width: 52, height: 52, borderRadius: radius.xl,
    backgroundColor: colors.accent[500],
    alignItems: 'center', justifyContent: 'center',
  },
  markText: { color: colors.white, fontSize: 19, fontWeight: '700', letterSpacing: -0.5 },
  title: { ...t.title, color: colors.ink[900], marginTop: spacing.xs },
  sub: { fontSize: 13, color: colors.ink[500], textAlign: 'center' },

  card: {
    backgroundColor: colors.white, borderRadius: radius.lg,
    borderWidth: 1, borderColor: colors.ink[200],
    padding: spacing.lg, gap: spacing.md, ...shadow.card,
  },

  field: { gap: 5 },
  label: { fontSize: 13, fontWeight: '500', color: colors.ink[700] },
  input: {
    borderWidth: 1, borderColor: colors.ink[300], borderRadius: radius.DEFAULT,
    paddingHorizontal: spacing.md, paddingVertical: 11,
    fontSize: 15, color: colors.ink[900], backgroundColor: colors.white,
  },
  hint: { fontSize: 11, color: colors.ink[500] },

  btn: { borderRadius: radius.DEFAULT, paddingVertical: 13, alignItems: 'center', justifyContent: 'center' },
  btnPrimary: { backgroundColor: colors.accent[600] },
  btnPrimaryText: { color: colors.white, fontSize: 15, fontWeight: '600' },
  // Google's brand guidelines require its button on a white/near-white surface.
  btnOauth: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.ink[300] },
  btnOauthText: { color: colors.ink[800], fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.55 },

  divider: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  line: { flex: 1, height: 1, backgroundColor: colors.ink[200] },
  dividerText: { fontSize: 11, color: colors.ink[400] },

  error: { fontSize: 12, color: colors.danger, lineHeight: 17 },
  notice: { fontSize: 12, color: colors.success, lineHeight: 17 },

  switchMode: { alignItems: 'center', paddingTop: spacing.xs },
  switchText: { fontSize: 13, color: colors.accent[600], fontWeight: '500' },
});
