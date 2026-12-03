import { sb } from './core.js';

let cached = { userId: null, profile: null };

export async function getSession() {
  const { data } = await sb.auth.getSession();
  return data.session;
}

// Profile (role) is always read from the database, never from client state the user controls.
export async function getProfile(force = false) {
  const session = await getSession();
  if (!session) { cached = { userId: null, profile: null }; return null; }
  if (!force && cached.userId === session.user.id && cached.profile) return cached.profile;
  const { data } = await sb.from('sb_profiles').select('*').eq('id', session.user.id).maybeSingle();
  cached = { userId: session.user.id, profile: data || null };
  return cached.profile;
}

export function clearProfileCache() { cached = { userId: null, profile: null }; }

export async function signIn(email, password) {
  const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  clearProfileCache();
  return getProfile(true);
}

export async function signOut() { await sb.auth.signOut(); clearProfileCache(); }

// Route guard. Returns the profile when allowed; otherwise null and redirects.
export async function requireRole(roles, loginPath) {
  const profile = await getProfile();
  if (!profile) { location.hash = '#' + loginPath; return null; }
  if (!profile.is_active || !roles.includes(profile.role)) return { denied: true, profile };
  return profile;
}

sb.auth.onAuthStateChange(() => clearProfileCache());
