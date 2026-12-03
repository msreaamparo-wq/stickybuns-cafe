// Public, browser-safe configuration only.
// The publishable key is designed to be public; Row Level Security protects the data.
// NEVER put the service-role key in any frontend file.
export const SUPABASE_URL = window.__SB_ENV__?.SUPABASE_URL || 'https://okkftsurstnouvjvygre.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = window.__SB_ENV__?.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_48hh1b9Y29lHu4Ku-hHICQ_oc5_L4ib';
export const MEDIA_BUCKET = 'stickybuns-media';
export const STAFF_FUNCTION = 'sb-staff-admin';
