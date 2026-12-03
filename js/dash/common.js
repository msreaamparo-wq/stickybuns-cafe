import { sb, esc, peso, fmtDate, timeAgo, statusLabel, orderTypeLabel, dialog, toast, errMsg, $ } from '../lib/core.js';
import { requireRole, signOut } from '../lib/auth.js';

// ---------- Shell ----------
export async function guard(app, roles, loginPath) {
  const p = await requireRole(roles, loginPath);
  if (!p) return null;
  if (p.denied) {
    app.innerHTML = `<section class="page narrow"><h1>No access</h1><p>${p.profile.is_active ? 'Your account cannot open this page.' : 'Your account is deactivated. Ask the owner to reactivate it.'}</p>
      <p><a class="btn primary" href="#/">Go to the website</a> <button class="btn ghost" id="so">Sign out</button></p></section>`;
    $('#so', app).onclick = async () => { await signOut(); location.hash = loginPath ? '#' + loginPath : '#/'; };
    return null;
  }
  return p;
}

export function shell(app, { profile, nav, current, title, actions = '' }) {
  app.innerHTML = `<div class="dash">
    <aside class="dash-side">
      <a class="dash-brand" href="#/">Stickybuns <small>${profile.role === 'owner' ? 'Owner' : 'Staff'}</small></a>
      <button class="dash-menu-btn" aria-expanded="false" aria-controls="dash-nav">Menu</button>
      <nav id="dash-nav" class="dash-nav">${nav.map(([href, label]) => `<a href="#${href}" ${href === current ? 'aria-current="page"' : ''}>${esc(label)}</a>`).join('')}</nav>
      <div class="dash-user"><span>${esc(profile.full_name || profile.email || '')}</span>
        <button class="sound-btn" id="sound-btn" aria-pressed="${soundOn()}" title="New order sound">${soundOn() ? 'Sound on' : 'Sound off'}</button>
        <span class="rt" id="rt-state" title="Live updates">Connecting…</span>
        <button class="linkish" id="dash-out">Sign out</button></div>
    </aside>
    <section class="dash-main"><header class="dash-head"><h1>${esc(title)}</h1><div class="dash-actions">${actions}</div></header><div id="dash-body"><p class="loading">Loading…</p></div></section>
  </div>`;
  $('#dash-out', app).onclick = async () => { await signOut(); location.hash = profile.role === 'owner' ? '#/owner/login' : '#/staff/login'; };
  $('.dash-menu-btn', app).onclick = (e) => { const n = $('#dash-nav', app); const o = !n.classList.contains('open'); n.classList.toggle('open', o); e.target.setAttribute('aria-expanded', String(o)); };
  $('#sound-btn', app).onclick = (e) => { const on = !soundOn(); try { localStorage.setItem('sb-sound', on ? '1' : '0'); } catch {} e.target.setAttribute('aria-pressed', String(on)); e.target.textContent = on ? 'Sound on' : 'Sound off'; if (on) beep(); };
  return $('#dash-body', app);
}

export const STAFF_NAV = [['/staff/dashboard', 'Overview'], ['/staff/orders', 'Orders'], ['/staff/kitchen', 'Kitchen display'], ['/staff/order-history', 'Order history']];
export const OWNER_NAV = [['/owner/dashboard', 'Overview'], ['/owner/orders', 'Orders'], ['/owner/menu', 'Menu'], ['/owner/categories', 'Categories'],
  ['/owner/transactions', 'Transactions'], ['/owner/reports', 'Reports'], ['/owner/staff', 'Staff'], ['/owner/customers', 'Customers'],
  ['/owner/inquiries', 'Messages'], ['/owner/gallery', 'Gallery'], ['/owner/settings', 'Settings'], ['/owner/audit-logs', 'Audit log'], ['/staff/kitchen', 'Kitchen display']];

// ---------- Sound ----------
export const soundOn = () => { try { return localStorage.getItem('sb-sound') !== '0'; } catch { return true; } };
let actx;
export function beep() {
  if (!soundOn()) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime;
    [660, 880].forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = f; o.type = 'sine'; g.gain.setValueAtTime(0.0001, t + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.18 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.25);
      o.connect(g).connect(actx.destination); o.start(t + i * 0.18); o.stop(t + i * 0.18 + 0.3);
    });
  } catch { /* audio blocked until the user interacts */ }
}

// ---------- Realtime ----------
// Calls onChange on any order insert/update. Reconnects on error and refreshes once when back online.
export function watchOrders(onChange, { onNew } = {}) {
  let ch, stopped = false, retry;
  const setState = (txt, ok) => { const el = $('#rt-state'); if (el) { el.textContent = txt; el.dataset.ok = ok ? '1' : '0'; } };
  const connect = () => {
    ch = sb.channel('sb-orders-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'sb_orders' }, (p) => { onNew?.(p.new); beep(); onChange(p); })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'sb_orders' }, (p) => onChange(p))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') { setState('Live', true); onChange(null); }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setState('Reconnecting…', false);
          if (!stopped) { clearTimeout(retry); retry = setTimeout(() => { sb.removeChannel(ch); connect(); }, 4000); }
        }
      });
  };
  connect();
  const online = () => onChange(null);
  window.addEventListener('online', online);
  // Safety net in case a realtime message is missed.
  const poll = setInterval(() => { if (!document.hidden) onChange(null); }, 30000);
  return () => { stopped = true; clearTimeout(retry); clearInterval(poll); window.removeEventListener('online', online); sb.removeChannel(ch); };
}

// ---------- Orders ----------
export const ORDER_SELECT = '*, sb_order_items(*), sb_payments(*)';
export async function fetchOrders({ statuses, from, to, limit = 200, search } = {}) {
  let q = sb.from('sb_orders').select(ORDER_SELECT).order('created_at', { ascending: false }).limit(limit);
  if (statuses) q = q.in('status', statuses);
  if (from) q = q.gte('created_at', from);
  if (to) q = q.lt('created_at', to);
  if (search) q = q.or(`order_number.ilike.%${search.replace(/[%,()]/g, '')}%,customer_name.ilike.%${search.replace(/[%,()]/g, '')}%,customer_phone.ilike.%${search.replace(/[%,()]/g, '')}%`);
  const { data, error } = await q;
  if (error) throw error;
  return data;
}

export const NEXT = {
  pending: [['confirmed', 'Accept'], ['cancelled', 'Reject']],
  confirmed: [['preparing', 'Start preparing'], ['cancelled', 'Cancel']],
  preparing: [['ready', 'Mark ready'], ['cancelled', 'Cancel']],
  ready: [['completed', 'Complete'], ['cancelled', 'Cancel']],
};

export function orderCard(o, { role, perms = {}, compact = false } = {}) {
  const items = o.sb_order_items || [];
  const acts = (NEXT[o.status] || []).filter(([s]) => !(s === 'completed' && o.payment_status !== 'paid'));
  const canPay = perms.can_record_payments && o.payment_status === 'unpaid' && o.status !== 'cancelled';
  return `<article class="ocard st-${o.status}" data-id="${o.id}">
    <header><b class="onum">${esc(o.order_number)}</b><span class="pill st-${o.status}">${statusLabel[o.status]}</span></header>
    <p class="ometa">${esc(o.customer_name)} · <a href="tel:${esc(o.customer_phone)}">${esc(o.customer_phone)}</a><br>
      ${esc(orderTypeLabel[o.order_type])}${o.table_number ? `, table ${esc(o.table_number)}` : ''} · ${fmtDate(o.created_at)} <span class="muted">(${timeAgo(o.created_at)})</span></p>
    <ul class="oitems">${items.map((i) => `<li><b>${i.quantity}×</b> ${esc(i.product_name_snapshot)}${i.variant_name_snapshot ? ` <span class="muted">${esc(i.variant_name_snapshot)}</span>` : ''}${i.instructions ? `<em>${esc(i.instructions)}</em>` : ''}</li>`).join('')}</ul>
    ${o.special_instructions ? `<p class="onote">${esc(o.special_instructions)}</p>` : ''}
    ${compact ? '' : `<p class="ototal">Subtotal ${peso(o.subtotal)}${Number(o.fees) ? ` + fee ${peso(o.fees)}` : ''} = <b>${peso(o.total)}</b><br>
      <span class="pay pay-${o.payment_status}">${esc(o.payment_method)} · ${esc(o.payment_status)}</span></p>`}
    ${o.cancel_reason ? `<p class="onote">Reason: ${esc(o.cancel_reason)}</p>` : ''}
    <footer>
      ${canPay ? `<button class="btn small accent" data-act="pay">Record payment</button>` : ''}
      ${acts.map(([s, label]) => `<button class="btn small ${s === 'cancelled' ? 'ghost' : 'primary'}" data-act="status" data-to="${s}">${label}</button>`).join('')}
      ${role === 'owner' && o.payment_status === 'paid' ? `<button class="btn small ghost" data-act="refund">Refund</button>` : ''}
    </footer></article>`;
}

// Handles clicks on order card buttons. Returns true if it handled something.
export async function handleOrderAction(e, orders, refresh) {
  const btn = e.target.closest('[data-act]'); if (!btn) return false;
  const card = btn.closest('[data-id]'); const o = orders.find((x) => x.id === card?.dataset.id); if (!o) return false;
  const act = btn.dataset.act;
  btn.disabled = true;
  try {
    if (act === 'status') {
      let reason = null;
      if (btn.dataset.to === 'cancelled') {
        const r = await dialog({ title: `${o.status === 'pending' ? 'Reject' : 'Cancel'} ${o.order_number}?`, body: 'The customer will see this reason on their tracking page.', fields: [{ name: 'reason', label: 'Reason', required: true, maxlength: 200 }], confirm: o.status === 'pending' ? 'Reject order' : 'Cancel order', danger: true });
        if (!r) return true; reason = r.reason;
      }
      const { error } = await sb.rpc('sb_update_order_status', { p_order_id: o.id, p_new_status: btn.dataset.to, p_reason: reason });
      if (error) throw error;
      toast(`${o.order_number}: ${statusLabel[btn.dataset.to]}`, 'ok');
    } else if (act === 'pay') {
      const r = await dialog({ title: `Record payment for ${o.order_number}`, body: `Total due: <b>${peso(o.total)}</b>`, confirm: 'Record payment', fields: [
        { name: 'method', label: 'Method', type: 'select', value: o.payment_method, options: [{ value: 'cash', label: 'Cash' }, { value: 'gcash', label: 'GCash (checked in the GCash app)' }] },
        { name: 'received', label: 'Cash received (₱)', type: 'number', min: 0, step: '0.01', value: o.total, hint: 'For cash only. Change is calculated for you.' },
        { name: 'ref', label: 'GCash reference number', maxlength: 100, hint: 'For GCash only. Only record it after you see the money in the account.' }] });
      if (!r) return true;
      const { data, error } = await sb.rpc('sb_record_payment', { p_order_id: o.id, p_method: r.method, p_amount_received: r.method === 'cash' ? Number(r.received) : null, p_reference: r.method === 'gcash' ? r.ref : null });
      if (error) throw error;
      toast(r.method === 'cash' ? `Paid. Change: ${peso(data.change_given)}` : 'GCash payment recorded', 'ok');
    } else if (act === 'refund') {
      const r = await dialog({ title: `Refund ${o.order_number}?`, body: `This records a refund of ${peso(o.total)}. Return the money to the customer yourself.`, fields: [{ name: 'reason', label: 'Reason', required: true, maxlength: 200 }], confirm: 'Record refund', danger: true });
      if (!r) return true;
      const { error } = await sb.rpc('sb_refund_order', { p_order_id: o.id, p_reason: r.reason });
      if (error) throw error;
      toast('Refund recorded', 'ok');
    }
    await refresh();
  } catch (ex) { toast(errMsg(ex), 'error', 6000); }
  finally { btn.disabled = false; }
  return true;
}

// ---------- Small helpers ----------
export function barChart(rows, { height = 180, fmt = peso } = {}) {
  if (!rows.length) return '<div class="empty">No data for this period.</div>';
  const max = Math.max(1, ...rows.map((r) => r.value));
  const w = 100 / rows.length;
  return `<div class="chart" role="img" aria-label="Bar chart">
    <svg viewBox="0 0 100 ${height / 3}" preserveAspectRatio="none" style="height:${height}px">
      ${rows.map((r, i) => { const hh = (r.value / max) * (height / 3 - 1); return `<rect x="${i * w + w * 0.15}" y="${height / 3 - hh}" width="${w * 0.7}" height="${hh}"><title>${esc(r.label)}: ${esc(fmt(r.value))}</title></rect>`; }).join('')}
    </svg>
    <div class="chart-x">${rows.map((r, i) => `<span style="width:${w}%">${rows.length > 16 && i % Math.ceil(rows.length / 8) ? '' : esc(r.short || r.label)}</span>`).join('')}</div></div>`;
}

export const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
export const startOfDayPH = (offsetDays = 0) => { const k = dayKey(Date.now() + offsetDays * 86400000); return new Date(k + 'T00:00:00+08:00').toISOString(); };
