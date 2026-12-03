import { sb, esc, peso, fmtDate, errMsg, statusLabel, orderTypeLabel, $ } from '../lib/core.js';
import { MY_ORDERS_KEY } from './checkout.js';

const STEPS = ['pending', 'confirmed', 'preparing', 'ready', 'completed'];
const STEP_TEXT = {
  pending: 'Waiting for the café to accept your order.',
  confirmed: 'Accepted. Your order is in the queue.',
  preparing: 'Being prepared now.',
  ready: 'Ready! Come to the counter.',
  completed: 'Completed. Enjoy!',
  cancelled: 'This order was cancelled.',
};

export async function render(app, { query }) {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(MY_ORDERS_KEY) || '[]'); } catch { /* none */ }
  const num = query.get('o') || '', tok = query.get('t') || saved.find((x) => x.n === num)?.t || '';

  app.innerHTML = `<section class="page narrow">
    <h1>Track your order</h1>
    <div id="result"></div>
    <form id="lookup" style="margin-top:2rem">
      <h2 style="font-size:1.3rem">Look up an order</h2>
      <label class="fld"><span>Order number</span><input name="o" required placeholder="SB-261203-AB12C" value="${esc(num)}" autocomplete="off"></label>
      <label class="fld"><span>Tracking code</span><input name="t" placeholder="From your confirmation link" value="${esc(tok)}" autocomplete="off"><small>Not needed if you are signed in and placed the order from your account.</small></label>
      <button class="btn primary">Track order</button>
    </form>
    ${saved.length ? `<h2 style="font-size:1.3rem;margin-top:2.5rem">Orders on this device</h2><ul class="mini-list">${saved.map((o) =>
      `<li><a href="#/order-tracking?o=${encodeURIComponent(o.n)}&t=${encodeURIComponent(o.t)}">${esc(o.n)}</a><span>${o.total != null ? peso(o.total) : ''}</span></li>`).join('')}</ul>` : ''}
  </section>`;

  const result = $('#result', app);
  let timer, channel;
  const load = async (n, t, isNew) => {
    const { data, error } = await sb.rpc('sb_track_order', { p_order_number: n, p_token: t || null });
    if (error) { result.innerHTML = `<p class="notice">${esc(errMsg(error) === 'Order not found' ? 'We could not find that order. Check the order number and tracking code.' : errMsg(error))}</p>`; return false; }
    const idx = STEPS.indexOf(data.status);
    result.innerHTML = `
      ${isNew ? `<p class="notice">Order placed. Save this page or its link to check progress later. Your tracking code is <b>${esc(t)}</b>.</p>` : ''}
      <div class="order-big">${esc(data.order_number)}</div>
      <p><b>${esc(STEP_TEXT[data.status])}</b>${data.cancel_reason ? ` Reason: ${esc(data.cancel_reason)}` : ''}</p>
      ${data.status !== 'cancelled' ? `<ol class="track-steps">${STEPS.map((s, i) => `<li class="${i < idx ? 'done' : i === idx ? 'done current' : ''}">${statusLabel[s]}</li>`).join('')}</ol>` : ''}
      <p class="muted small">${esc(orderTypeLabel[data.order_type])}${data.table_number ? `, table ${esc(data.table_number)}` : ''}. Placed ${fmtDate(data.created_at)}. Payment: ${data.payment_status === 'paid' ? 'paid' : data.payment_status === 'refunded' ? 'refunded' : 'pay at the counter'}.</p>
      <ul class="mini-list">${data.items.map((i) => `<li><span>${i.quantity} × ${esc(i.name)}${i.variant ? ` (${esc(i.variant)})` : ''}${i.instructions ? `<br><small class="muted">${esc(i.instructions)}</small>` : ''}</span><span>${peso(i.subtotal)}</span></li>`).join('')}
        <li><b>Total</b><b>${peso(data.total)}</b></li></ul>`;
    return !['completed', 'cancelled'].includes(data.status);
  };

  const start = async (n, t, isNew) => {
    clearInterval(timer); if (channel) sb.removeChannel(channel);
    result.innerHTML = '<p class="loading">Looking up your order…</p>';
    const live = await load(n, t, isNew);
    if (!live) return;
    // Signed-in customers get realtime pushes (RLS limits them to their own orders); everyone also gets a light poll.
    const { data: sess } = await sb.auth.getSession();
    if (sess.session) {
      channel = sb.channel('track-' + n).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'sb_orders', filter: `order_number=eq.${n}` }, () => load(n, t)).subscribe();
    }
    timer = setInterval(async () => { if (!document.hidden && !(await load(n, t))) clearInterval(timer); }, 10000);
  };

  $('#lookup', app).onsubmit = (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    location.hash = `#/order-tracking?o=${encodeURIComponent(f.o.trim().toUpperCase())}&t=${encodeURIComponent(f.t.trim())}`;
  };
  if (num) start(num, tok, query.get('new') === '1');
  return () => { clearInterval(timer); if (channel) sb.removeChannel(channel); };
}
