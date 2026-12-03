import { sb, errMsg, toast, $ } from '../lib/core.js';
import { signIn, signOut, getProfile } from '../lib/auth.js';

export async function render(app, { path }) {
  const want = path.startsWith('/owner') ? 'owner' : 'staff';
  const existing = await getProfile().catch(() => null);
  if (existing && existing.is_active && (existing.role === want || (want === 'staff' && existing.role === 'owner'))) {
    location.hash = `#/${existing.role === 'owner' && want === 'owner' ? 'owner' : want}/dashboard`; return;
  }
  app.innerHTML = `<section class="auth-wrap"><form class="auth-card" id="lf">
    <a class="dash-brand" href="#/">Stickybuns</a>
    <h1>${want === 'owner' ? 'Owner sign in' : 'Staff sign in'}</h1>
    <p class="muted">${want === 'owner' ? 'Manage the menu, staff, sales and settings.' : 'Receive and prepare orders.'}</p>
    <label class="fld"><span>Email</span><input name="email" type="email" required autocomplete="username"></label>
    <label class="fld"><span>Password</span><input name="password" type="password" required autocomplete="current-password"></label>
    <p class="form-error" role="alert"></p>
    <button class="btn primary" style="width:100%">Sign in</button>
    <p class="small" style="margin-top:1rem"><button type="button" class="linkish" id="forgot">Forgot password</button> · Accounts are created by the owner. There is no public sign-up.</p>
  </form></section>`;
  const form = $('#lf', app);
  form.onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(form)); const err = form.querySelector('.form-error'); err.textContent = '';
    const btn = form.querySelector('button.primary'); btn.disabled = true;
    try {
      const p = await signIn(f.email, f.password);
      if (!p || !p.is_active || (want === 'owner' && p.role !== 'owner') || (want === 'staff' && !['staff', 'owner'].includes(p.role))) {
        await signOut();
        err.textContent = !p || p.is_active ? `This account does not have ${want} access.` : 'This account is deactivated. Ask the owner to reactivate it.';
        return;
      }
      location.hash = `#/${want}/dashboard`;
    } catch (ex) { err.textContent = errMsg(ex); }
    finally { btn.disabled = false; }
  };
  $('#forgot', app).onclick = async () => {
    const email = form.email.value.trim(); if (!email) { toast('Enter your email first'); return; }
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    toast(error ? errMsg(error) : 'If the account exists, a reset link is on its way', error ? 'error' : 'ok');
  };
}
