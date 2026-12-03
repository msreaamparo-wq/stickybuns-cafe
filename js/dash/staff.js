import { esc, statusLabel, peso, fmtDate, timeAgo, toast, errMsg, sb, $ } from '../lib/core.js';
import { guard, shell, STAFF_NAV, OWNER_NAV, watchOrders, fetchOrders, orderCard, handleOrderAction, startOfDayPH, beep } from './common.js';

const ACTIVE = ['pending', 'confirmed', 'preparing', 'ready'];

export async function render(app, { path }) {
  const profile = await guard(app, ['staff', 'owner'], '/staff/login');
  if (!profile) return;
  const nav = profile.role === 'owner' ? OWNER_NAV : profile.can_edit_menu ? [...STAFF_NAV, ['/owner/menu', 'Menu']] : STAFF_NAV;
  if (path === '/staff/kitchen') return kitchen(app, profile);
  if (path === '/staff/order-history') return history(app, profile, nav);
  return board(app, profile, nav, path === '/staff/dashboard');
}

async function board(app, profile, nav, overview) {
  const body = shell(app, { profile, nav, current: overview ? '/staff/dashboard' : '/staff/orders', title: overview ? 'Today' : 'Active orders' });
  let orders = [], today = [];
  const draw = () => {
    const count = (s) => today.filter((o) => o.status === s).length;
    const cols = ACTIVE.map((s) => {
      const list = orders.filter((o) => o.status === s);
      return `<section class="col"><h2>${statusLabel[s]} <span>${list.length}</span></h2>
        ${list.length ? list.map((o) => orderCard(o, { role: profile.role, perms: profile })).join('') : `<p class="col-empty">${s === 'pending' ? 'No new orders. They appear here the moment a customer orders.' : 'Nothing here.'}</p>`}</section>`;
    }).join('');
    body.innerHTML = `${overview ? `<div class="stats">${['pending', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled'].map((s) =>
      `<div class="stat"><span>${statusLabel[s]}</span><b>${count(s)}</b></div>`).join('')}</div>
      <p class="muted small">Counts are for today (Philippine time).</p>` : ''}
      <div class="board">${cols}</div>`;
  };
  const refresh = async () => {
    try {
      [orders, today] = await Promise.all([fetchOrders({ statuses: ACTIVE, limit: 150 }), overview ? fetchOrders({ from: startOfDayPH(), limit: 500 }) : Promise.resolve([])]);
      draw();
    } catch (e) { body.innerHTML = `<p class="notice">${esc(errMsg(e))}</p>`; }
  };
  await refresh();
  app.onclick = (e) => handleOrderAction(e, orders, refresh);
  const stop = watchOrders(() => refresh(), { onNew: (o) => toast(`New order ${o.order_number} from ${o.customer_name}`, 'ok', 8000) });
  return stop;
}

async function history(app, profile, nav) {
  const body = shell(app, { profile, nav, current: '/staff/order-history', title: 'Order history' });
  body.innerHTML = `<form class="filters" id="hf">
      <label class="fld"><span>From</span><input type="date" name="from"></label>
      <label class="fld"><span>To</span><input type="date" name="to"></label>
      <label class="fld"><span>Status</span><select name="status"><option value="">Completed and cancelled</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label>
      <label class="fld"><span>Search</span><input name="q" placeholder="Order no., name or phone"></label>
      <button class="btn primary">Show</button></form><div id="hl"></div>`;
  let orders = [];
  const load = async () => {
    const f = Object.fromEntries(new FormData($('#hf', app)));
    const box = $('#hl', app); box.innerHTML = '<p class="loading">Loading…</p>';
    try {
      orders = await fetchOrders({ statuses: f.status ? [f.status] : ['completed', 'cancelled'], from: f.from ? new Date(f.from + 'T00:00:00+08:00').toISOString() : undefined,
        to: f.to ? new Date(new Date(f.to + 'T00:00:00+08:00').getTime() + 86400000).toISOString() : undefined, search: f.q.trim() || undefined, limit: 200 });
      box.innerHTML = orders.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Order</th><th>When</th><th>Customer</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th></tr></thead><tbody>
        ${orders.map((o) => `<tr><td><b>${esc(o.order_number)}</b></td><td>${fmtDate(o.created_at)}</td><td>${esc(o.customer_name)}<br><small>${esc(o.customer_phone)}</small></td>
        <td>${o.sb_order_items.map((i) => `${i.quantity}× ${esc(i.product_name_snapshot)}`).join(', ')}</td><td class="num">${peso(o.total)}</td>
        <td>${esc(o.payment_status)}</td><td><span class="pill st-${o.status}">${statusLabel[o.status]}</span>${o.cancel_reason ? `<br><small>${esc(o.cancel_reason)}</small>` : ''}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">No orders match these filters.</div>';
    } catch (e) { box.innerHTML = `<p class="notice">${esc(errMsg(e))}</p>`; }
  };
  $('#hf', app).onsubmit = (e) => { e.preventDefault(); load(); };
  load();
}

async function kitchen(app, profile) {
  document.body.dataset.layout = 'kitchen';
  app.innerHTML = `<div class="kds">
    <header><b>Kitchen and bar</b><span id="kds-clock"></span><span class="rt" id="rt-state">Connecting…</span>
      <a class="btn small ghost" href="#/${profile.role}/dashboard">Back to dashboard</a></header>
    <div class="kds-cols" id="kds"></div></div>`;
  let orders = [];
  const col = (s, title) => {
    const list = orders.filter((o) => o.status === s).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    return `<section class="kcol k-${s}"><h2>${title} <span>${list.length}</span></h2>${list.map((o) => `<article class="ktile" data-id="${o.id}">
      <header><b>${esc(o.order_number.slice(-5))}</b><span>${esc(o.table_number ? 'Table ' + o.table_number : o.order_type === 'pickup' ? 'Pickup' : 'Dine-in')}</span><span class="age">${timeAgo(o.created_at)}</span></header>
      <ul>${o.sb_order_items.map((i) => `<li><b>${i.quantity}</b> ${esc(i.product_name_snapshot)}${i.variant_name_snapshot ? ` <small>${esc(i.variant_name_snapshot)}</small>` : ''}${i.instructions ? `<em>${esc(i.instructions)}</em>` : ''}</li>`).join('')}</ul>
      ${o.special_instructions ? `<p class="knote">${esc(o.special_instructions)}</p>` : ''}
      <small>${esc(o.customer_name)} · received ${fmtDate(o.created_at)}</small>
      ${s === 'confirmed' ? `<button class="btn primary" data-to="preparing">Start</button>` : s === 'preparing' ? `<button class="btn accent" data-to="ready">Ready</button>` : ''}
    </article>`).join('') || '<p class="col-empty">Nothing here.</p>'}</section>`;
  };
  const draw = () => {
    $('#kds', app).innerHTML = `${col('pending', 'New (accept on the orders screen)')}${col('confirmed', 'To make')}${col('preparing', 'Preparing')}${col('ready', 'Ready for pickup')}`;
  };
  const refresh = async () => { try { orders = await fetchOrders({ statuses: ACTIVE, limit: 100 }); draw(); } catch (e) { $('#kds', app).innerHTML = `<p class="notice">${esc(errMsg(e))}</p>`; } };
  await refresh();
  const clock = setInterval(() => { const c = $('#kds-clock'); if (c) c.textContent = new Date().toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }); draw(); }, 30000);
  app.onclick = async (e) => {
    const b = e.target.closest('[data-to]'); if (!b) return;
    b.disabled = true;
    const { error } = await sb.rpc('sb_update_order_status', { p_order_id: b.closest('[data-id]').dataset.id, p_new_status: b.dataset.to });
    if (error) toast(errMsg(error), 'error'); await refresh();
  };
  const stop = watchOrders(() => refresh());
  return () => { clearInterval(clock); stop(); };
}
