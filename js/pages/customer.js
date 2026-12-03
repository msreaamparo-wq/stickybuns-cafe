import { sb, esc, peso, fmtDate, errMsg, toast, statusLabel, orderTypeLabel, $ } from '../lib/core.js';
import { getProfile, signIn, signOut, clearProfileCache } from '../lib/auth.js';

export async function render(app, { path }) {
  if (path === '/customer/login') return loginView(app);
  if (path === '/customer/register') return registerView(app);
  const { data } = await sb.auth.getSession();
  if (!data.session) { location.hash = '#/customer/login'; return; }
  let profile = await getProfile(true);
  if (!profile) {
    const meta = data.session.user.user_metadata || {};
    const r = await sb.rpc('sb_ensure_customer_profile', { p_full_name: meta.full_name || '', p_phone: meta.phone || null });
    if (r.error) { app.innerHTML = `<section class="page narrow"><p class="notice">${esc(errMsg(r.error))}</p></section>`; return; }
    clearProfileCache(); profile = await getProfile(true);
  }
  if (profile.role !== 'customer') {
    app.innerHTML = `<section class="page narrow"><h1>You are signed in as ${esc(profile.role)}</h1><p>Use your ${esc(profile.role)} dashboard instead.</p><a class="btn primary" href="#/${profile.role}/dashboard">Open dashboard</a></section>`;
    return;
  }
  const tabs = `<nav class="cat-tabs" aria-label="Account" style="margin-bottom:2rem">
    <a class="btn small ${path === '/customer/dashboard' ? 'primary' : 'ghost'}" href="#/customer/dashboard">Current orders</a>
    <a class="btn small ${path === '/customer/orders' ? 'primary' : 'ghost'}" href="#/customer/orders">Order history</a>
    <a class="btn small ${path === '/customer/profile' ? 'primary' : 'ghost'}" href="#/customer/profile">Profile</a>
    <button class="btn small ghost" id="out">Sign out</button></nav>`;
  const head = `<div class="page-head"><div><h1>Hi, ${esc(profile.full_name || 'there')}</h1><p>${esc(profile.email || '')}</p></div></div>`;
  const bindOut = () => { $('#out', app).onclick = async () => { await signOut(); toast('Signed out'); location.hash = '#/'; }; };

  if (path === '/customer/profile') {
    app.innerHTML = `<section class="page narrow">${head}${tabs}
      <form id="pf"><label class="fld"><span>Name</span><input name="full_name" required maxlength="120" value="${esc(profile.full_name)}"></label>
      <label class="fld"><span>Contact number</span><input name="phone" type="tel" maxlength="30" value="${esc(profile.phone || '')}"></label>
      <p class="form-error" role="alert"></p><button class="btn primary">Save profile</button></form>
      <h2 style="margin-top:2.5rem;font-size:1.3rem">Password</h2>
      <form id="pw"><label class="fld"><span>New password</span><input name="pw" type="password" minlength="8" required autocomplete="new-password"></label><button class="btn ghost">Change password</button></form>
    </section>`;
    bindOut();
    $('#pf', app).onsubmit = async (e) => {
      e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
      const { error } = await sb.from('sb_profiles').update({ full_name: f.full_name.trim(), phone: f.phone.trim() || null }).eq('id', profile.id);
      if (error) e.target.querySelector('.form-error').textContent = errMsg(error); else { clearProfileCache(); toast('Profile saved', 'ok'); }
    };
    $('#pw', app).onsubmit = async (e) => {
      e.preventDefault(); const { error } = await sb.auth.updateUser({ password: e.target.pw.value });
      if (error) toast(errMsg(error), 'error'); else { e.target.reset(); toast('Password changed', 'ok'); }
    };
    return;
  }

  const current = path === '/customer/dashboard';
  app.innerHTML = `<section class="page">${head}${tabs}<div id="orders"><p class="loading">Loading orders…</p></div></section>`;
  bindOut();
  const load = async () => {
    let q = sb.from('sb_orders').select('*, sb_order_items(*)').eq('customer_id', profile.id).order('created_at', { ascending: false }).limit(50);
    q = current ? q.not('status', 'in', '(completed,cancelled)') : q;
    const { data: orders, error } = await q;
    const box = $('#orders', app); if (!box) return;
    if (error) { box.innerHTML = `<p class="notice">${esc(errMsg(error))}</p>`; return; }
    box.innerHTML = orders.length ? orders.map((o) => `<article class="checkout-box" style="position:static;margin-bottom:1rem">
      <div style="display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap"><a class="order-big" style="font-size:1.4rem;text-decoration:none" href="#/order-tracking?o=${encodeURIComponent(o.order_number)}">${esc(o.order_number)}</a>
      <b>${esc(statusLabel[o.status])}</b></div>
      <p class="small muted">${fmtDate(o.created_at)} · ${esc(orderTypeLabel[o.order_type])} · ${peso(o.total)} · ${esc(o.payment_status)}</p>
      <p class="small">${o.sb_order_items.map((i) => `${i.quantity} × ${esc(i.product_name_snapshot)}${i.variant_name_snapshot ? ` (${esc(i.variant_name_snapshot)})` : ''}`).join(', ')}</p></article>`).join('')
      : `<div class="empty"><h3>${current ? 'No orders in progress' : 'No orders yet'}</h3><p><a class="btn primary" href="#/menu">Order from the menu</a></p></div>`;
  };
  await load();
  const ch = sb.channel('cust-orders-' + profile.id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'sb_orders', filter: `customer_id=eq.${profile.id}` }, load).subscribe();
  return () => sb.removeChannel(ch);
}

function loginView(app) {
  app.innerHTML = `<section class="page narrow">
    <h1>Sign in</h1><p>See your orders and check out faster. You can also order as a guest without an account.</p>
    <form id="lf"><label class="fld"><span>Email</span><input name="email" type="email" required autocomplete="email"></label>
    <label class="fld"><span>Password</span><input name="password" type="password" required autocomplete="current-password"></label>
    <p class="form-error" role="alert"></p>
    <button class="btn primary">Sign in</button> <button type="button" class="btn ghost" id="forgot">Forgot password</button></form>
    <p style="margin-top:1.5rem">New here? <a href="#/customer/register">Create an account</a></p></section>`;
  $('#lf', app).onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const err = e.target.querySelector('.form-error');
    try {
      const p = await signIn(f.email, f.password);
      if (p && p.role !== 'customer') { location.hash = `#/${p.role}/dashboard`; return; }
      location.hash = '#/customer/dashboard';
    } catch (ex) { err.textContent = errMsg(ex); }
  };
  $('#forgot', app).onclick = async () => {
    const email = $('#lf', app).email.value.trim(); if (!email) { toast('Enter your email first'); return; }
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    toast(error ? errMsg(error) : 'Check your email for a reset link', error ? 'error' : 'ok');
  };
}

function registerView(app) {
  app.innerHTML = `<section class="page narrow">
    <h1>Create an account</h1><p>Optional. It keeps your order history in one place.</p>
    <form id="rf"><label class="fld"><span>Name</span><input name="name" required maxlength="120" autocomplete="name"></label>
    <label class="fld"><span>Contact number</span><input name="phone" type="tel" maxlength="30" autocomplete="tel"></label>
    <label class="fld"><span>Email</span><input name="email" type="email" required autocomplete="email"></label>
    <label class="fld"><span>Password</span><input name="password" type="password" required minlength="8" autocomplete="new-password"><small>At least 8 characters.</small></label>
    <p class="form-error" role="alert"></p><button class="btn primary">Create account</button></form>
    <p style="margin-top:1.5rem">Already have one? <a href="#/customer/login">Sign in</a></p></section>`;
  $('#rf', app).onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const err = e.target.querySelector('.form-error');
    const btn = e.target.querySelector('button'); btn.disabled = true;
    const { data, error } = await sb.auth.signUp({ email: f.email.trim(), password: f.password,
      options: { data: { full_name: f.name.trim(), phone: f.phone.trim() }, emailRedirectTo: location.origin + location.pathname } });
    btn.disabled = false;
    if (error) { err.textContent = errMsg(error); return; }
    if (!data.session) { app.querySelector('.page').innerHTML = `<h1>Check your email</h1><p>We sent a confirmation link to ${esc(f.email)}. Open it to finish creating your account.</p>`; return; }
    await sb.rpc('sb_ensure_customer_profile', { p_full_name: f.name.trim(), p_phone: f.phone.trim() || null });
    toast('Account created', 'ok'); location.hash = '#/customer/dashboard';
  };
}
