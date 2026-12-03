import { Redirect } from 'expo-router';

/**
 * Android also hands the OAuth redirect (territoryrunner://auth) to the router.
 * Without this route it would land on "Unmatched Route"; the session itself is
 * completed in lib/supabase.ts, and _layout.tsx sends signed-out users to login.
 */
export default function AuthRedirect() {
  return <Redirect href="/" />;
}
