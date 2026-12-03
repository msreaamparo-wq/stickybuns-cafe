import { sb, esc, peso, getSettings, errMsg, $, toast } from '../lib/core.js';
import { cart } from '../lib/cart.js';
import { fetchMenu } from '../lib/menu.js';
import { getProfile } from '../lib/auth.js';

export const MY_ORDERS_KEY = 'stickybuns-my-orders';
export function rememberOrder(o) {
  try {
    const list = JSON.parse(localStorage.getItem(MY_ORDERS_KEY) || '[]').filter((x) => x.n !== o.n);
    list.unshift(o); localStorage.setItem(MY_ORDERS_KEY, JSON.stringify(list.slice(0, 10)));
  } catch { /* private mode: the link on the confirmation screen still works */ }
}

const typeLabel = { pickup: 'Pickup', dine_in: 'Dine-in', delivery: 'Delivery' };
const payLabel = { cash: 'Cash at the counter', gcash: 'GCash (verified by staff)' };

export async function render(app) {
  app.innerHTML = `<section class="page"><p class="loading">Checking your cart…</p></section>`;
  const [settings, menu, profile] = await Promise.all([getSettings(true).catch(() => null), fetchMenu().catch(() => null), getProfile().catch(() => null)]);
  const s = settings || {};

  // Re-validate cart lines against the live menu so the preview matches what the server will charge.
  const notes = [];
  if (menu) {
    const items = cart.items();
    for (const it of items) {
      const p = menu.products.find((x) => x.id === it.product_id);
      const v = p && it.variant_id ? p.variants.find((x) => x.id === it.variant_id) : null;
      if (!p || (it.variant_id && !v) || (!it.variant_id && p.variants.length)) { cart.remove(it.key); notes.push(`${it.name} is no longer on the menu and was removed.`); continue; }
      if (!p.is_available) notes.push(`${p.name} is not available right now. Remove it to continue.`);
      const price = Number(v ? v.price : p.base_price);
      if (price !== it.price) { cart.setPrice(it.key, price); notes.push(`The price of ${p.name} changed to ${peso(price)}.`); }
    }
  }

  const draw = () => {
    const items = cart.items();
    if (!items.length) {
      app.innerHTML = `<section class="page narrow"><h1>Your cart is empty</h1><p>Pick a drink or a pastry from the menu to start an order.</p><a class="btn primary" href="#/menu">Open the menu</a></section>`;
      return;
    }
    const sub = cart.subtotal(), fee = Number(s.service_fee || 0);
    const types = (s.enabled_order_types || ['pickup']);
    const pays = (s.enabled_payment_methods || ['cash']);
    const unavailable = menu ? items.filter((it) => !menu.products.find((p) => p.id === it.product_id)?.is_available) : [];
    app.innerHTML = `<section class="page">
      <div class="page-head"><div><h1>Checkout</h1><p>Review your order, then tell us who it's for.</p></div></div>
      ${notes.map((n) => `<p class="notice">${esc(n)}</p>`).join('')}
      ${s.accepting_orders === false ? `<p class="notice">The café is not taking online orders right now. Please order at the counter.</p>` : ''}
      <div class="checkout">
        <div>
          <ul class="cart-lines">${items.map((it) => `<li class="cart-line">
            <div><div class="name">${esc(it.name)}</div><div class="sub">${[it.variant, it.instructions && `Note: ${it.instructions}`, `${peso(it.price)} each`].filter(Boolean).map(esc).join('<br>')}</div>
              <button class="link-btn" data-remove="${esc(it.key)}">Remove</button></div>
            <div class="qty"><button type="button" data-dec="${esc(it.key)}" aria-label="Decrease ${esc(it.name)}">−</button><span>${it.quantity}</span><button type="button" data-inc="${esc(it.key)}" aria-label="Increase ${esc(it.name)}">+</button></div>
            <div class="line-total">${peso(it.price * it.quantity)}</div></li>`).join('')}</ul>
          <div class="totals">
            <div><span>Subtotal</span><span>${peso(sub)}</span></div>
            ${fee ? `<div><span>Service fee</span><span>${peso(fee)}</span></div>` : ''}
            <div class="grand"><span>Total</span><span>${peso(sub + fee)}</span></div>
            <p class="small muted">The café confirms the final total when your order is placed.</p>
          </div>
          <p><a href="#/menu">Add more items</a></p>
        </div>
        <form class="checkout-box" id="co" novalidate>
          <h2>Your details</h2>
          <label class="fld"><span>Name</span><input name="name" required maxlength="120" autocomplete="name" value="${esc(profile?.full_name || '')}"></label>
          <label class="fld"><span>Contact number</span><input name="phone" type="tel" required maxlength="20" autocomplete="tel" inputmode="tel" placeholder="09XX XXX XXXX" value="${esc(profile?.phone || '')}"></label>
          <fieldset style="border:0;padding:0;margin:0 0 .4rem"><legend class="fld"><span>How will you get it?</span></legend>
            <div class="seg">${types.map((t, i) => `<label><input type="radio" name="type" value="${t}" ${i === 0 ? 'checked' : ''}>${typeLabel[t] || t}</label>`).join('')}</div></fieldset>
          <label class="fld" id="table-fld" hidden><span>Table number</span><input name="table" maxlength="10" inputmode="numeric"></label>
          <fieldset style="border:0;padding:0;margin:0 0 .4rem"><legend class="fld"><span>Payment</span></legend>
            ${pays.map((m, i) => `<label class="chk"><input type="radio" name="pay" value="${m}" ${i === 0 ? 'checked' : ''}> ${payLabel[m] || m}</label>`).join('')}
            ${pays.includes('gcash') && s.gcash_number ? `<p class="small muted" id="gcash-info" hidden>Send to ${esc(s.gcash_account_name || '')} ${esc(s.gcash_number)}. Staff mark it paid after they check the transfer.</p>` : ''}
          </fieldset>
          <label class="fld"><span>Instructions (optional)</span><textarea name="note" rows="2" maxlength="500" placeholder="Pickup time, allergies to tell the barista…"></textarea></label>
          <p class="form-error" role="alert"></p>
          <button class="btn accent" style="width:100%" ${s.accepting_orders === false || unavailable.length ? 'disabled' : ''}>Place order · ${peso(sub + fee)}</button>
          ${profile ? '' : `<p class="small muted" style="margin-top:.8rem">Ordering as a guest. <a href="#/customer/login">Sign in</a> to keep your order history.</p>`}
        </form>
      </div></section>`;
    bind();
  };

  const bind = () => {
    const form = $('#co', app);
    const syncType = () => { const t = form.elements.type.value; $('#table-fld', app).hidden = t !== 'dine_in'; };
    const syncPay = () => { const g = $('#gcash-info', app); if (g) g.hidden = form.elements.pay.value !== 'gcash'; };
    form.addEventListener('change', () => { syncType(); syncPay(); }); syncType(); syncPay();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const err = form.querySelector('.form-error'); err.textContent = '';
      const f = Object.fromEntries(new FormData(form));
      if ((f.name || '').trim().length < 2) { err.textContent = 'Enter your name.'; form.elements.name.focus(); return; }
      if (!/^\+?[0-9\s-]{7,18}$/.test((f.phone || '').trim())) { err.textContent = 'Enter a contact number, like 0917 123 4567.'; form.elements.phone.focus(); return; }
      if (f.type === 'dine_in' && !(f.table || '').trim()) { err.textContent = 'Enter your table number.'; form.elements.table.focus(); return; }
      const btn = form.querySelector('button.accent'); btn.disabled = true; btn.textContent = 'Placing order…';
      const items = cart.items().map((i) => ({ product_id: i.product_id, variant_id: i.variant_id, quantity: i.quantity, instructions: i.instructions }));
      const { data, error } = await sb.rpc('sb_place_order', {
        p_items: items, p_customer_name: f.name, p_customer_phone: f.phone, p_order_type: f.type,
        p_table_number: f.table || null, p_payment_method: f.pay || 'cash', p_instructions: f.note || null,
      });
      if (error) { btn.disabled = false; btn.textContent = 'Place order'; err.textContent = errMsg(error); return; }
      rememberOrder({ n: data.order_number, t: data.tracking_token, at: Date.now(), total: data.total });
      cart.clear();
      toast(`Order ${data.order_number} placed`, 'ok');
      location.hash = `#/order-tracking?o=${encodeURIComponent(data.order_number)}&t=${encodeURIComponent(data.tracking_token)}&new=1`;
    };
  };

  app.onclick = (e) => {
    const t = e.target.closest('[data-remove],[data-inc],[data-dec]'); if (!t) return;
    const key = t.dataset.remove || t.dataset.inc || t.dataset.dec;
    const it = cart.items().find((i) => i.key === key); if (!it) return;
    if (t.dataset.remove) cart.remove(key);
    else cart.setQty(key, it.quantity + (t.dataset.inc ? 1 : -1));
    draw();
  };
  draw();
}
