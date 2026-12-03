import { sb, esc, peso, fmtDate, fmtDay, timeAgo, statusLabel, errMsg, toast, dialog, $, $$, h, fieldHtml,
  clearSettingsCache, downloadFile, toCsv } from '../lib/core.js';
import { MEDIA_BUCKET, STAFF_FUNCTION, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../config.js';
import { guard, shell, OWNER_NAV, STAFF_NAV, watchOrders, fetchOrders, orderCard, handleOrderAction, barChart, dayKey, startOfDayPH } from './common.js';

const TITLES = {
  '/owner/dashboard': 'Overview', '/owner/orders': 'Orders', '/owner/menu': 'Menu', '/owner/categories': 'Categories',
  '/owner/staff': 'Staff', '/owner/customers': 'Customers', '/owner/transactions': 'Transactions', '/owner/reports': 'Reports',
  '/owner/gallery': 'Gallery', '/owner/settings': 'Business settings', '/owner/audit-logs': 'Audit log', '/owner/inquiries': 'Messages',
};

export async function render(app, { path, query }) {
  const menuEditor = path === '/owner/menu';
  const profile = await guard(app, menuEditor ? ['owner', 'staff'] : ['owner'], menuEditor ? '/staff/login' : '/owner/login');
  if (!profile) return;
  if (profile.role === 'staff' && !profile.can_edit_menu) { app.innerHTML = '<section class="page narrow"><h1>No access</h1><p>Ask the owner to allow you to edit the menu.</p><a class="btn primary" href="#/staff/dashboard">Back to dashboard</a></section>'; return; }
  const body = shell(app, { profile, nav: profile.role === 'owner' ? OWNER_NAV : [...STAFF_NAV, ['/owner/menu', 'Menu']], current: path, title: TITLES[path] || 'Owner' });
  const views = { '/owner/dashboard': overview, '/owner/orders': orders, '/owner/menu': menu, '/owner/categories': categories, '/owner/staff': staff,
    '/owner/customers': customers, '/owner/transactions': transactions, '/owner/reports': reports, '/owner/gallery': gallery,
    '/owner/settings': settings, '/owner/audit-logs': audit, '/owner/inquiries': inquiries };
  try { return await views[path](body, { app, profile, query }); }
  catch (e) { console.error(e); body.innerHTML = `<p class="notice">${esc(errMsg(e))}</p>`; }
}

// ---------- shared money rules ----------
// Sales = payments marked paid in the period minus refunds recorded in the period.
// Unpaid = open (not cancelled) orders that have no payment yet. Cancelled unpaid orders count nowhere.
function money(payments) {
  const paid = payments.filter((p) => p.payment_status === 'paid').reduce((n, p) => n + Number(p.amount), 0);
  const refunded = payments.filter((p) => p.payment_status === 'refunded').reduce((n, p) => n + Number(p.amount), 0);
  return { paid, refunded, net: paid - refunded };
}
async function paymentsBetween(from, to) {
  let q = sb.from('sb_payments').select('*, sb_orders(order_number, customer_name, customer_phone, order_type, status)').order('created_at', { ascending: false }).limit(5000);
  if (from) q = q.gte('created_at', from); if (to) q = q.lt('created_at', to);
  const { data, error } = await q; if (error) throw error; return data;
}
const phDate = (d) => new Date(d + 'T00:00:00+08:00').toISOString();
const plusDay = (iso) => new Date(new Date(iso).getTime() + 86400000).toISOString();

// ---------- Overview ----------
async function overview(body, { app }) {
  const draw = async () => {
    const today = startOfDayPH(), since14 = startOfDayPH(-13);
    const [todayOrders, pays14, openUnpaid, unverified, newMsgs] = await Promise.all([
      fetchOrders({ from: today, limit: 1000 }),
      paymentsBetween(since14),
      sb.from('sb_orders').select('id,total', { count: 'exact' }).eq('payment_status', 'unpaid').neq('status', 'cancelled'),
      sb.from('sb_products').select('id', { count: 'exact', head: true }).eq('price_approved', false).is('archived_at', null),
      sb.from('sb_customer_inquiries').select('id', { count: 'exact', head: true }).eq('status', 'new'),
    ]);
    const m = money(pays14.filter((p) => p.created_at >= today));
    const paidOrders = todayOrders.filter((o) => o.payment_status === 'paid');
    const aov = paidOrders.length ? paidOrders.reduce((n, o) => n + Number(o.total), 0) / paidOrders.length : 0;
    const days = [...Array(14)].map((_, i) => dayKey(Date.now() - (13 - i) * 86400000));
    const series = days.map((d) => ({ label: d, short: d.slice(5), value: money(pays14.filter((p) => dayKey(p.created_at) === d)).net }));
    const c = (s) => todayOrders.filter((o) => o.status === s).length;
    const outstanding = (openUnpaid.data || []).reduce((n, o) => n + Number(o.total), 0);
    body.innerHTML = `
      ${unverified.count ? `<p class="notice">${unverified.count} menu items still have unverified prices and are hidden from customers. <a href="#/owner/menu?f=unverified">Review prices</a></p>` : ''}
      ${newMsgs.count ? `<p class="notice">${newMsgs.count} new customer ${newMsgs.count === 1 ? 'message' : 'messages'}. <a href="#/owner/inquiries">Read</a></p>` : ''}
      <div class="stats">
        <div class="stat big"><span>Sales today</span><b>${peso(m.net)}</b><small>${m.refunded ? `${peso(m.paid)} paid, ${peso(m.refunded)} refunded` : 'Paid orders, after refunds'}</small></div>
        <div class="stat"><span>Orders today</span><b>${todayOrders.length}</b></div>
        <div class="stat"><span>Average paid order</span><b>${peso(aov)}</b></div>
        <div class="stat"><span>Unpaid open orders</span><b>${peso(outstanding)}</b><small>${openUnpaid.count || 0} orders</small></div>
      </div>
      <div class="stats">${['pending', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled'].map((s) => `<div class="stat"><span>${statusLabel[s]}</span><b>${c(s)}</b></div>`).join('')}</div>
      <section class="card"><h2>Net sales, last 14 days</h2>${barChart(series)}</section>
      <section class="card"><h2>Latest orders</h2>${todayOrders.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Order</th><th>Time</th><th>Customer</th><th>Total</th><th>Payment</th><th>Status</th></tr></thead><tbody>
        ${todayOrders.slice(0, 10).map((o) => `<tr><td>${esc(o.order_number)}</td><td>${timeAgo(o.created_at)}</td><td>${esc(o.customer_name)}</td><td class="num">${peso(o.total)}</td><td>${esc(o.payment_status)}</td><td><span class="pill st-${o.status}">${statusLabel[o.status]}</span></td></tr>`).join('')}
        </tbody></table></div><p><a href="#/owner/orders">Manage orders</a></p>` : '<div class="empty">No orders yet today.</div>'}</section>`;
  };
  await draw();
  return watchOrders(() => draw().catch(() => {}), { onNew: (o) => toast(`New order ${o.order_number}`, 'ok', 7000) });
}

// ---------- Orders ----------
async function orders(body, { app, profile }) {
  body.innerHTML = `<form class="filters" id="of">
    <label class="fld"><span>From</span><input type="date" name="from" value="${dayKey(Date.now() - 6 * 86400000)}"></label>
    <label class="fld"><span>To</span><input type="date" name="to" value="${dayKey(Date.now())}"></label>
    <label class="fld"><span>Status</span><select name="status"><option value="">Any</option>${Object.entries(statusLabel).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label class="fld"><span>Payment</span><select name="pay"><option value="">Any</option><option value="unpaid">Unpaid</option><option value="paid">Paid</option><option value="refunded">Refunded</option></select></label>
    <label class="fld"><span>Search</span><input name="q" placeholder="Order no., name or phone"></label>
    <button class="btn primary">Show</button></form><div id="ol"></div>`;
  let list = [];
  const load = async () => {
    const f = Object.fromEntries(new FormData($('#of', body)));
    try {
      list = await fetchOrders({ statuses: f.status ? [f.status] : undefined, from: f.from ? phDate(f.from) : undefined, to: f.to ? plusDay(phDate(f.to)) : undefined, search: f.q.trim() || undefined, limit: 300 });
      if (f.pay) list = list.filter((o) => o.payment_status === f.pay);
      $('#ol', body).innerHTML = list.length ? `<p class="muted small">${list.length} orders</p><div class="ogrid">${list.map((o) => orderCard(o, { role: 'owner', perms: profile })).join('')}</div>` : '<div class="empty">No orders match these filters.</div>';
    } catch (e) { $('#ol', body).innerHTML = `<p class="notice">${esc(errMsg(e))}</p>`; }
  };
  $('#of', body).onsubmit = (e) => { e.preventDefault(); load(); };
  app.onclick = (e) => handleOrderAction(e, list, load);
  await load();
  return watchOrders(() => load());
}

// ---------- Menu ----------
async function menu(body, { profile, query }) {
  let cats = [], prods = [], filter = query.get('f') || 'all', term = '';
  const load = async () => {
    const [c, p] = await Promise.all([
      sb.from('sb_categories').select('*').order('display_order'),
      sb.from('sb_products').select('*, sb_product_variants(*)').order('display_order'),
    ]);
    if (c.error || p.error) throw c.error || p.error;
    cats = c.data; prods = p.data;
    prods.forEach((x) => x.sb_product_variants.sort((a, b) => a.display_order - b.display_order));
    draw();
  };
  const priceCell = (p) => p.sb_product_variants.length
    ? p.sb_product_variants.map((v) => `<span class="${v.is_active ? '' : 'muted strike'}">${esc(v.variant_name)} ${peso(v.price)}</span>`).join('<br>')
    : (p.base_price != null ? peso(p.base_price) : '<span class="warn">No price</span>');
  const state = (p) => p.archived_at ? 'Archived' : !p.price_approved ? 'Price not verified' : !p.is_published ? 'Draft' : 'On the menu';
  const draw = () => {
    const t = term.toLowerCase();
    const show = prods.filter((p) => (filter === 'all' ? !p.archived_at : filter === 'unverified' ? !p.price_approved && !p.archived_at : filter === 'draft' ? !p.is_published && !p.archived_at : filter === 'live' ? p.is_published && p.price_approved && !p.archived_at : !!p.archived_at)
      && (!t || p.name.toLowerCase().includes(t)));
    body.innerHTML = `<div class="toolbar">
      <div class="cat-tabs" role="group" aria-label="Filter">${[['all', 'All'], ['unverified', 'Price not verified'], ['draft', 'Drafts'], ['live', 'On the menu'], ['archived', 'Archived']].map(([k, l]) =>
        `<button data-filter="${k}" aria-pressed="${filter === k}">${l} <small>${k === 'all' ? prods.filter((p) => !p.archived_at).length : prods.filter((p) => (k === 'unverified' ? !p.price_approved && !p.archived_at : k === 'draft' ? !p.is_published && !p.archived_at : k === 'live' ? p.is_published && p.price_approved && !p.archived_at : !!p.archived_at)).length}</small></button>`).join('')}</div>
      <input type="search" id="ms" placeholder="Search products" value="${esc(term)}" style="max-width:240px">
      <button class="btn accent" id="add-prod">Add product</button></div>
      <p class="muted small">Customers only see products that are published <i>and</i> have a verified price. Draft prices came from a public menu photo and may be outdated.</p>
      ${cats.map((c) => {
        const items = show.filter((p) => p.category_id === c.id); if (!items.length) return '';
        return `<section class="card"><h2>${esc(c.name)}</h2><div class="table-wrap"><table class="tbl"><thead><tr><th>Product</th><th>Prices</th><th>Status</th><th>Available</th><th>Featured</th><th></th></tr></thead><tbody>
          ${items.map((p) => `<tr data-id="${p.id}"><td><b>${esc(p.name)}</b>${p.verification_note && !p.price_approved ? `<br><small class="muted">${esc(p.verification_note)}</small>` : ''}</td>
            <td>${priceCell(p)}</td><td><span class="pill ${p.is_published && p.price_approved && !p.archived_at ? 'st-completed' : 'st-pending'}">${state(p)}</span></td>
            <td><label class="switch"><input type="checkbox" data-toggle="is_available" ${p.is_available ? 'checked' : ''} aria-label="Available today"><span></span></label></td>
            <td><label class="switch"><input type="checkbox" data-toggle="is_featured" ${p.is_featured ? 'checked' : ''} aria-label="Featured on home page"><span></span></label></td>
            <td class="row-actions"><button class="btn small ghost" data-edit>Edit</button>
              ${!p.archived_at && !p.price_approved ? `<button class="btn small primary" data-approve>Verify price</button>` : ''}
              ${!p.archived_at && p.price_approved ? `<button class="btn small ${p.is_published ? 'ghost' : 'primary'}" data-publish>${p.is_published ? 'Unpublish' : 'Publish'}</button>` : ''}
              <button class="btn small ghost" data-archive>${p.archived_at ? 'Restore' : 'Archive'}</button></td></tr>`).join('')}
          </tbody></table></div></section>`;
      }).join('') || '<div class="empty">No products match.</div>'}`;
  };
  const upd = async (id, patch, msg) => {
    const { error } = await sb.from('sb_products').update(patch).eq('id', id);
    if (error) { toast(errMsg(error), 'error'); return false; }
    if (msg) toast(msg, 'ok'); await load(); return true;
  };
  body.onclick = async (e) => {
    const f = e.target.closest('[data-filter]'); if (f) { filter = f.dataset.filter; draw(); return; }
    if (e.target.closest('#add-prod')) { editProduct(null, cats, profile, load); return; }
    const row = e.target.closest('tr[data-id]'); if (!row) return;
    const p = prods.find((x) => x.id === row.dataset.id);
    if (e.target.closest('[data-edit]')) editProduct(p, cats, profile, load);
    else if (e.target.closest('[data-approve]')) {
      if (p.base_price == null && !p.sb_product_variants.some((v) => v.is_active)) { toast('Add a price first (Edit).', 'error'); return; }
      const ok = await dialog({ title: `Verify prices for ${p.name}?`, body: `Confirm these are the café's current prices:<br><b>${priceCell(p)}</b>`, confirm: 'Prices are correct', fields: [{ name: 'publish', label: 'Also publish it on the menu', type: 'checkbox', value: true }] });
      if (ok) upd(p.id, { price_approved: true, price_status: 'approved', verification_note: null, ...(ok.publish ? { is_published: true } : {}) }, 'Price verified');
    } else if (e.target.closest('[data-publish]')) upd(p.id, { is_published: !p.is_published }, p.is_published ? 'Removed from the menu' : 'Published');
    else if (e.target.closest('[data-archive]')) {
      if (!p.archived_at) { const ok = await dialog({ title: `Archive ${p.name}?`, body: 'It disappears from the menu. Past orders keep their names and prices. You can restore it later.', confirm: 'Archive', danger: true }); if (!ok) return; }
      upd(p.id, p.archived_at ? { archived_at: null } : { archived_at: new Date().toISOString(), is_published: false, is_featured: false }, p.archived_at ? 'Restored as draft' : 'Archived');
    }
  };
  body.onchange = (e) => {
    const t = e.target.closest('[data-toggle]'); if (!t) return;
    const id = t.closest('tr').dataset.id; upd(id, { [t.dataset.toggle]: t.checked });
  };
  body.oninput = (e) => { if (e.target.id === 'ms') { term = e.target.value; const pos = e.target.selectionStart; draw(); const s = $('#ms', body); s.focus(); s.setSelectionRange(pos, pos); } };
  await load();
}

async function uploadImage(file, folder) {
  if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type)) throw new Error('Use a JPG, PNG, WebP or AVIF image.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Images must be 5 MB or smaller.');
  const ext = file.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await sb.storage.from(MEDIA_BUCKET).upload(path, file, { cacheControl: '31536000', upsert: false, contentType: file.type });
  if (error) throw error;
  return { path, url: sb.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl };
}

function editProduct(p, cats, profile, reload) {
  const isNew = !p;
  p = p || { name: '', description: '', category_id: cats[0]?.id, base_price: null, is_available: true, is_featured: false, sb_product_variants: [], image_url: null, price_approved: false };
  let variants = p.sb_product_variants.map((v) => ({ ...v }));
  const d = h(`<dialog class="dlg wide"><form method="dialog">
    <h2>${isNew ? 'Add product' : 'Edit ' + esc(p.name)}</h2>
    <div class="grid2">
      ${fieldHtml({ name: 'name', label: 'Name', required: true, maxlength: 120, value: p.name })}
      ${fieldHtml({ name: 'category_id', label: 'Category', type: 'select', value: p.category_id, options: cats.map((c) => ({ value: c.id, label: c.name })) })}
    </div>
    ${fieldHtml({ name: 'description', label: 'Description (only what is true about this item)', type: 'textarea', maxlength: 1000, value: p.description || '' })}
    <fieldset class="variants"><legend>Price options</legend>
      <p class="small muted">Leave the list empty for one price. Add options only if the café really sells this item in different versions; name them as the café does.</p>
      <div id="vrows"></div><button type="button" class="btn small ghost" id="vadd">Add option</button>
      <div id="single">${fieldHtml({ name: 'base_price', label: 'Price (₱)', type: 'number', min: 0, step: '0.01', value: p.base_price ?? '' })}</div>
    </fieldset>
    <div class="grid2"><div>
      <span class="small"><b>Photo</b></span>
      <div class="img-prev">${p.image_url ? `<img src="${esc(p.image_url)}" alt="">` : '<span class="muted small">No photo</span>'}</div>
      <input type="file" name="image" accept="image/jpeg,image/png,image/webp,image/avif">
      ${p.image_url ? fieldHtml({ name: 'remove_image', label: 'Remove photo', type: 'checkbox' }) : ''}
    </div><div>
      ${fieldHtml({ name: 'is_available', label: 'Available today', type: 'checkbox', value: p.is_available })}
      ${fieldHtml({ name: 'is_featured', label: 'Feature on the home page', type: 'checkbox', value: p.is_featured })}
      ${profile.role === 'owner' ? fieldHtml({ name: 'price_approved', label: 'Prices verified with the café', type: 'checkbox', value: p.price_approved }) : ''}
    </div></div>
    <p class="dlg-error form-error" role="alert"></p>
    <div class="dlg-actions">${!isNew ? '<button type="button" class="btn ghost danger-text" id="del">Delete</button>' : ''}<span style="flex:1"></span>
      <button type="button" class="btn ghost" data-cancel>Cancel</button><button class="btn primary">Save</button></div>
  </form></dialog>`);
  document.body.append(d);
  const form = d.querySelector('form');
  const drawV = () => {
    $('#vrows', d).innerHTML = variants.map((v, i) => `<div class="vrow" data-i="${i}">
      <input aria-label="Option name" value="${esc(v.variant_name)}" data-k="variant_name" maxlength="60" placeholder="e.g. Hot / Iced" required>
      <input aria-label="Price" type="number" min="0" step="0.01" value="${esc(v.price)}" data-k="price" required>
      <label class="chk"><input type="checkbox" data-k="is_active" ${v.is_active !== false ? 'checked' : ''}> On</label>
      <button type="button" class="link-btn" data-rm="${i}">Remove</button></div>`).join('');
    $('#single', d).hidden = variants.length > 0;
  };
  drawV();
  d.addEventListener('input', (e) => { const r = e.target.closest('.vrow'); if (!r || !e.target.dataset.k) return; const v = variants[r.dataset.i]; v[e.target.dataset.k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; });
  d.addEventListener('change', (e) => { const r = e.target.closest('.vrow'); if (r && e.target.type === 'checkbox') variants[r.dataset.i].is_active = e.target.checked; });
  d.addEventListener('click', (e) => { const rm = e.target.closest('[data-rm]'); if (rm) { variants.splice(Number(rm.dataset.rm), 1); drawV(); } });
  $('#vadd', d).onclick = () => { variants.push({ variant_name: '', price: '', is_active: true }); drawV(); };
  d.querySelector('[data-cancel]').onclick = () => d.close();
  $('#del', d)?.addEventListener('click', async () => {
    const ok = await dialog({ title: `Delete ${p.name}?`, body: 'This removes the product permanently. Past orders keep their own copy of the name and price. Archive it instead if you might sell it again.', confirm: 'Delete product', danger: true });
    if (!ok) return;
    const { error } = await sb.from('sb_products').delete().eq('id', p.id);
    if (error) { toast(errMsg(error), 'error'); return; }
    toast('Product deleted', 'ok'); d.close(); reload();
  });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const err = d.querySelector('.form-error'); err.textContent = '';
    if (!form.reportValidity()) return;
    const f = new FormData(form);
    const base = variants.length ? null : (f.get('base_price') === '' ? null : Number(f.get('base_price')));
    for (const v of variants) { if (!String(v.variant_name).trim() || v.price === '' || Number(v.price) < 0) { err.textContent = 'Every option needs a name and a price.'; return; } }
    const btn = form.querySelector('button.primary'); btn.disabled = true; btn.textContent = 'Saving…';
    try {
      const pricesChanged = isNew || base !== (p.base_price == null ? null : Number(p.base_price)) || JSON.stringify(variants.map((v) => [v.variant_name, Number(v.price), v.is_active !== false]))
        !== JSON.stringify(p.sb_product_variants.map((v) => [v.variant_name, Number(v.price), v.is_active]));
      let approved = profile.role === 'owner' ? form.elements.price_approved.checked : (pricesChanged ? false : p.price_approved);
      if (approved && base == null && !variants.some((v) => v.is_active !== false)) approved = false;
      const patch = { name: f.get('name').trim(), category_id: f.get('category_id'), description: (f.get('description') || '').trim() || null, base_price: base,
        is_available: form.elements.is_available.checked, is_featured: form.elements.is_featured.checked,
        price_approved: approved, price_status: approved ? 'approved' : 'needs_review', ...(approved ? { verification_note: null } : {}) };
      if (!approved) patch.is_published = false;
      const file = f.get('image');
      if (file && file.size) { const up = await uploadImage(file, 'products'); patch.image_url = up.url; }
      else if (form.elements.remove_image?.checked) patch.image_url = null;
      let id = p.id;
      if (isNew) { const { data, error } = await sb.from('sb_products').insert({ ...patch, is_published: false }).select('id').single(); if (error) throw error; id = data.id; }
      else { const { error } = await sb.from('sb_products').update(patch).eq('id', id); if (error) throw error; }
      const keep = variants.filter((v) => v.id).map((v) => v.id);
      const removed = p.sb_product_variants.filter((v) => !keep.includes(v.id)).map((v) => v.id);
      if (removed.length) { const { error } = await sb.from('sb_product_variants').delete().in('id', removed); if (error) throw error; }
      for (const [i, v] of variants.entries()) {
        const row = { product_id: id, variant_name: String(v.variant_name).trim(), price: Number(v.price), is_active: v.is_active !== false, display_order: i + 1 };
        const { error } = v.id ? await sb.from('sb_product_variants').update(row).eq('id', v.id) : await sb.from('sb_product_variants').insert(row);
        if (error) throw error;
      }
      toast(isNew ? 'Product added as a draft' : 'Product saved', 'ok');
      d.close(); reload();
    } catch (ex) { err.textContent = errMsg(ex); btn.disabled = false; btn.textContent = 'Save'; }
  };
  d.addEventListener('close', () => d.remove());
  d.showModal();
}

// ---------- Categories ----------
async function categories(body) {
  const load = async () => {
    const [{ data: cats, error }, { data: prods }] = await Promise.all([sb.from('sb_categories').select('*').order('display_order'), sb.from('sb_products').select('id,category_id')]);
    if (error) throw error;
    body.innerHTML = `<div class="toolbar"><button class="btn accent" id="addc">Add category</button></div>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Order</th><th>Name</th><th>Products</th><th>Shown</th><th></th></tr></thead><tbody>
      ${cats.map((c) => `<tr data-id="${c.id}"><td>${c.display_order}</td><td><b>${esc(c.name)}</b>${c.description ? `<br><small class="muted">${esc(c.description)}</small>` : ''}</td>
        <td>${prods.filter((p) => p.category_id === c.id).length}</td><td>${c.is_active ? 'Yes' : 'Hidden'}</td>
        <td class="row-actions"><button class="btn small ghost" data-e>Edit</button><button class="btn small ghost" data-d>Delete</button></td></tr>`).join('')}
      </tbody></table></div>`;
    body.onclick = async (e) => {
      if (e.target.closest('#addc')) return edit(null, cats.length + 1);
      const row = e.target.closest('tr[data-id]'); if (!row) return; const c = cats.find((x) => x.id === row.dataset.id);
      if (e.target.closest('[data-e]')) edit(c);
      if (e.target.closest('[data-d]')) {
        if (prods.some((p) => p.category_id === c.id)) { toast('Move or delete its products first.', 'error'); return; }
        if (!(await dialog({ title: `Delete ${c.name}?`, confirm: 'Delete', danger: true }))) return;
        const { error: er } = await sb.from('sb_categories').delete().eq('id', c.id); if (er) toast(errMsg(er), 'error'); else { toast('Category deleted', 'ok'); load(); }
      }
    };
  };
  const edit = async (c, nextOrder) => {
    const r = await dialog({ title: c ? 'Edit category' : 'Add category', fields: [
      { name: 'name', label: 'Name', required: true, maxlength: 80, value: c?.name }, { name: 'description', label: 'Description', type: 'textarea', maxlength: 500, value: c?.description },
      { name: 'display_order', label: 'Position', type: 'number', min: 0, value: c?.display_order ?? nextOrder }, { name: 'is_active', label: 'Show on the menu', type: 'checkbox', value: c ? c.is_active : true }] });
    if (!r) return;
    const row = { name: r.name.trim(), description: r.description.trim() || null, display_order: Number(r.display_order) || 0, is_active: r.is_active };
    const { error } = c ? await sb.from('sb_categories').update(row).eq('id', c.id) : await sb.from('sb_categories').insert(row);
    if (error) toast(errMsg(error), 'error'); else { toast('Saved', 'ok'); load(); }
  };
  await load();
}

// ---------- Staff ----------
async function callStaffFn(payload) {
  const { data: s } = await sb.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${STAFF_FUNCTION}`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token}`, apikey: SUPABASE_PUBLISHABLE_KEY }, body: JSON.stringify(payload) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}

async function staff(body) {
  const load = async () => {
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const [{ data: people, error }, { data: acts }] = await Promise.all([
      sb.from('sb_profiles').select('*').in('role', ['owner', 'staff']).order('role').order('full_name'),
      sb.from('sb_order_status_history').select('changed_by, created_at').gte('created_at', since).not('changed_by', 'is', null).limit(5000),
    ]);
    if (error) throw error;
    const activity = (id) => { const a = (acts || []).filter((x) => x.changed_by === id); return { n: a.length, last: a.reduce((m, x) => (x.created_at > m ? x.created_at : m), '') }; };
    body.innerHTML = `<div class="toolbar"><button class="btn accent" id="adds">Add staff member</button></div>
      <p class="muted small">Staff can see and process orders. Only you can change menu prices unless you allow it, and nobody can make themselves an owner.</p>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Role</th><th>Status</th><th>Can record payments</th><th>Can edit menu</th><th>Activity (30 days)</th><th></th></tr></thead><tbody>
      ${people.map((p) => { const a = activity(p.id); return `<tr data-id="${p.id}"><td><b>${esc(p.full_name)}</b><br><small>${esc(p.email || '')}</small></td><td>${esc(p.role)}</td>
        <td>${p.is_active ? 'Active' : '<span class="warn">Deactivated</span>'}</td>
        <td>${p.role === 'staff' ? `<label class="switch"><input type="checkbox" data-perm="can_record_payments" ${p.can_record_payments ? 'checked' : ''} aria-label="Can record payments"><span></span></label>` : 'Yes'}</td>
        <td>${p.role === 'staff' ? `<label class="switch"><input type="checkbox" data-perm="can_edit_menu" ${p.can_edit_menu ? 'checked' : ''} aria-label="Can edit menu"><span></span></label>` : 'Yes'}</td>
        <td>${a.n} status changes${a.last ? `<br><small>last ${timeAgo(a.last)}</small>` : ''}</td>
        <td class="row-actions">${p.role === 'staff' ? `<button class="btn small ghost" data-active>${p.is_active ? 'Deactivate' : 'Reactivate'}</button>
          <button class="btn small ghost" data-reset>Send password reset</button><button class="btn small ghost" data-revoke>Remove access</button>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>`;
    body.onchange = async (e) => {
      const t = e.target.closest('[data-perm]'); if (!t) return;
      const { error: er } = await sb.from('sb_profiles').update({ [t.dataset.perm]: t.checked }).eq('id', t.closest('tr').dataset.id);
      if (er) { toast(errMsg(er), 'error'); t.checked = !t.checked; } else toast('Permission updated', 'ok');
    };
    body.onclick = async (e) => {
      if (e.target.closest('#adds')) return add();
      const row = e.target.closest('tr[data-id]'); if (!row) return; const p = people.find((x) => x.id === row.dataset.id);
      try {
        if (e.target.closest('[data-active]')) {
          if (p.is_active && !(await dialog({ title: `Deactivate ${p.full_name}?`, body: 'They will be signed out and cannot sign in until you reactivate them.', confirm: 'Deactivate', danger: true }))) return;
          await callStaffFn({ action: 'set_active', user_id: p.id, active: !p.is_active }); toast(p.is_active ? 'Deactivated' : 'Reactivated', 'ok'); load();
        } else if (e.target.closest('[data-reset]')) {
          const { error: er } = await sb.auth.resetPasswordForEmail(p.email, { redirectTo: location.origin + location.pathname });
          if (er) throw er; toast(`Reset link sent to ${p.email}`, 'ok');
        } else if (e.target.closest('[data-revoke]')) {
          if (!(await dialog({ title: `Remove ${p.full_name}'s staff access?`, body: 'Their sign-in is blocked and they lose all staff permissions. Their past actions stay in the records.', confirm: 'Remove access', danger: true }))) return;
          await callStaffFn({ action: 'revoke', user_id: p.id }); toast('Access removed', 'ok'); load();
        }
      } catch (ex) { toast(errMsg(ex), 'error'); }
    };
  };
  const add = async () => {
    const r = await dialog({ title: 'Add staff member', body: 'Leave the password empty to email them an invitation link. Or set a temporary password (10+ characters) and give it to them in person.', confirm: 'Add staff', fields: [
      { name: 'full_name', label: 'Full name', required: true, maxlength: 120 }, { name: 'email', label: 'Email', type: 'email', required: true },
      { name: 'password', label: 'Temporary password (optional)', type: 'password', autocomplete: 'new-password' },
      { name: 'can_record_payments', label: 'Can record payments', type: 'checkbox', value: true }, { name: 'can_edit_menu', label: 'Can edit menu and prices', type: 'checkbox', value: false }] });
    if (!r) return;
    try {
      const res = await callStaffFn({ action: 'create_staff', ...r, redirect_to: location.origin + location.pathname });
      toast(res.invited ? `Invitation sent to ${r.email}` : 'Staff account created', 'ok'); load();
    } catch (ex) { toast(errMsg(ex), 'error', 7000); }
  };
  await load();
}

// ---------- Customers ----------
async function customers(body) {
  const [{ data: accts, error }, { data: ords }] = await Promise.all([
    sb.from('sb_profiles').select('*').eq('role', 'customer').order('created_at', { ascending: false }),
    sb.from('sb_orders').select('customer_id, customer_name, customer_phone, total, payment_status, created_at').order('created_at', { ascending: false }).limit(5000),
  ]);
  if (error) throw error;
  const stat = (filter) => { const o = ords.filter(filter); return { n: o.length, spent: o.filter((x) => x.payment_status === 'paid').reduce((s, x) => s + Number(x.total), 0), last: o[0]?.created_at }; };
  const guests = {};
  ords.filter((o) => !o.customer_id).forEach((o) => { const k = o.customer_phone; guests[k] = guests[k] || { name: o.customer_name, phone: k, list: [] }; guests[k].list.push(o); });
  const guestRows = Object.values(guests).sort((a, b) => b.list.length - a.list.length).slice(0, 100);
  body.innerHTML = `<section class="card"><h2>Registered customers (${accts.length})</h2>${accts.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Contact</th><th>Orders</th><th>Paid total</th><th>Last order</th><th>Account</th><th></th></tr></thead><tbody>
    ${accts.map((c) => { const s = stat((o) => o.customer_id === c.id); return `<tr data-id="${c.id}"><td>${esc(c.full_name)}</td><td>${esc(c.email || '')}<br><small>${esc(c.phone || '')}</small></td><td>${s.n}</td><td class="num">${peso(s.spent)}</td><td>${s.last ? fmtDay(s.last) : '—'}</td>
      <td>${c.is_active ? 'Active' : '<span class="warn">Disabled</span>'}</td><td><button class="btn small ghost" data-toggle-active>${c.is_active ? 'Disable' : 'Enable'}</button></td></tr>`; }).join('')}
    </tbody></table></div>` : '<div class="empty">No registered customers yet.</div>'}</section>
    <section class="card"><h2>Guest customers</h2><p class="muted small">Grouped by phone number. Shown only to help fulfil and follow up on orders.</p>
    ${guestRows.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Phone</th><th>Orders</th><th>Paid total</th><th>Last order</th></tr></thead><tbody>
    ${guestRows.map((g) => `<tr><td>${esc(g.name)}</td><td>${esc(g.phone)}</td><td>${g.list.length}</td><td class="num">${peso(g.list.filter((x) => x.payment_status === 'paid').reduce((s, x) => s + Number(x.total), 0))}</td><td>${fmtDay(g.list[0].created_at)}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">No guest orders yet.</div>'}</section>`;
  body.onclick = async (e) => {
    const b = e.target.closest('[data-toggle-active]'); if (!b) return;
    const c = accts.find((x) => x.id === b.closest('tr').dataset.id);
    const { error: er } = await sb.from('sb_profiles').update({ is_active: !c.is_active }).eq('id', c.id);
    if (er) toast(errMsg(er), 'error'); else { toast('Updated', 'ok'); customers(body); }
  };
}

// ---------- Transactions ----------
async function transactions(body) {
  body.innerHTML = `<form class="filters" id="tf">
    <label class="fld"><span>From</span><input type="date" name="from" value="${dayKey(Date.now() - 29 * 86400000)}"></label>
    <label class="fld"><span>To</span><input type="date" name="to" value="${dayKey(Date.now())}"></label>
    <label class="fld"><span>Type</span><select name="type"><option value="">Payments and refunds</option><option value="paid">Payments</option><option value="refunded">Refunds</option></select></label>
    <label class="fld"><span>Method</span><select name="method"><option value="">Any</option><option value="cash">Cash</option><option value="gcash">GCash</option></select></label>
    <button class="btn primary">Show</button><button type="button" class="btn ghost" data-exp="csv">Export CSV</button><button type="button" class="btn ghost" data-exp="pdf">Export PDF</button></form>
    <div id="tl"></div>`;
  let rows = [], unpaid = [], range = {};
  const load = async () => {
    const f = Object.fromEntries(new FormData($('#tf', body)));
    range = f;
    const [pays, up] = await Promise.all([paymentsBetween(f.from ? phDate(f.from) : null, f.to ? plusDay(phDate(f.to)) : null),
      sb.from('sb_orders').select('order_number, customer_name, customer_phone, total, status, created_at').eq('payment_status', 'unpaid').neq('status', 'cancelled').order('created_at')]);
    rows = pays.filter((p) => (!f.type || p.payment_status === f.type) && (!f.method || p.payment_method === f.method));
    unpaid = up.data || [];
    const m = money(rows);
    const staffIds = [...new Set(rows.map((r) => r.received_by).filter(Boolean))];
    const { data: names } = staffIds.length ? await sb.from('sb_profiles').select('id, full_name').in('id', staffIds) : { data: [] };
    const who = (id) => names?.find((n) => n.id === id)?.full_name || '—';
    rows.forEach((r) => (r._by = who(r.received_by)));
    $('#tl', body).innerHTML = `<div class="stats"><div class="stat"><span>Payments</span><b>${peso(m.paid)}</b></div><div class="stat"><span>Refunds</span><b>${peso(m.refunded)}</b></div>
      <div class="stat big"><span>Net</span><b>${peso(m.net)}</b></div><div class="stat"><span>Unpaid open orders</span><b>${peso(unpaid.reduce((s, o) => s + Number(o.total), 0))}</b><small>${unpaid.length} orders (all dates)</small></div></div>
      ${rows.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>When</th><th>Order</th><th>Customer</th><th>Type</th><th>Method</th><th>Amount</th><th>Received</th><th>Change</th><th>Reference / note</th><th>Recorded by</th></tr></thead><tbody>
      ${rows.map((p) => `<tr><td>${fmtDate(p.created_at)}</td><td>${esc(p.sb_orders?.order_number)}</td><td>${esc(p.sb_orders?.customer_name)}</td><td>${p.payment_status === 'refunded' ? '<span class="warn">Refund</span>' : 'Payment'}</td>
        <td>${esc(p.payment_method)}</td><td class="num">${p.payment_status === 'refunded' ? '−' : ''}${peso(p.amount)}</td><td class="num">${p.amount_received != null ? peso(p.amount_received) : ''}</td><td class="num">${p.change_given != null ? peso(p.change_given) : ''}</td>
        <td>${esc(p.transaction_reference || p.note || '')}</td><td>${esc(p._by)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No transactions in this period.</div>'}
      ${unpaid.length ? `<section class="card"><h2>Unpaid open orders</h2><div class="table-wrap"><table class="tbl"><thead><tr><th>Order</th><th>Placed</th><th>Customer</th><th>Status</th><th>Total</th></tr></thead><tbody>
      ${unpaid.map((o) => `<tr><td>${esc(o.order_number)}</td><td>${fmtDate(o.created_at)}</td><td>${esc(o.customer_name)} <small>${esc(o.customer_phone)}</small></td><td>${statusLabel[o.status]}</td><td class="num">${peso(o.total)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
  };
  $('#tf', body).onsubmit = (e) => { e.preventDefault(); load().catch((ex) => toast(errMsg(ex), 'error')); };
  body.onclick = async (e) => {
    const b = e.target.closest('[data-exp]'); if (!b) return;
    const data = rows.map((p) => ({ date: new Date(p.created_at).toLocaleString('en-PH'), order: p.sb_orders?.order_number, customer: p.sb_orders?.customer_name, type: p.payment_status === 'refunded' ? 'refund' : 'payment',
      method: p.payment_method, amount: (p.payment_status === 'refunded' ? -1 : 1) * Number(p.amount), received: p.amount_received ?? '', change: p.change_given ?? '', reference: p.transaction_reference || p.note || '', recorded_by: p._by }));
    if (!data.length) { toast('Nothing to export'); return; }
    const name = `stickybuns-transactions-${range.from}-to-${range.to}`;
    if (b.dataset.exp === 'csv') downloadFile(name + '.csv', toCsv(data));
    else { const m = money(rows); await pdfTable(name + '.pdf', 'Transactions', `${range.from} to ${range.to}`, data, [`Payments ${peso(m.paid)}`, `Refunds ${peso(m.refunded)}`, `Net ${peso(m.net)}`]); }
  };
  await load();
}

async function pdfTable(filename, title, subtitle, rows, summary = []) {
  let jsPDF;
  try { ({ jsPDF } = await import('https://cdn.jsdelivr.net/npm/jspdf@2.5.2/+esm')); }
  catch { toast('PDF export could not load. Check your connection.', 'error'); return; }
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const cols = Object.keys(rows[0]); const W = doc.internal.pageSize.getWidth() - 60; const cw = W / cols.length;
  let y = 50;
  doc.setFontSize(16); doc.text(`Stickybuns Cafe: ${title}`, 30, y); y += 18;
  doc.setFontSize(10); doc.text(subtitle + `   Generated ${new Date().toLocaleString('en-PH')}`, 30, y); y += 14;
  if (summary.length) { doc.text(summary.join('    '), 30, y); y += 18; }
  const header = () => { doc.setFont(undefined, 'bold'); cols.forEach((c, i) => doc.text(String(c).replace(/_/g, ' '), 30 + i * cw, y)); doc.setFont(undefined, 'normal'); y += 14; };
  doc.setFontSize(8); header();
  for (const r of rows) {
    if (y > doc.internal.pageSize.getHeight() - 30) { doc.addPage(); y = 40; header(); }
    cols.forEach((c, i) => { const v = r[c]; const s = typeof v === 'number' ? 'PHP ' + v.toFixed(2) : String(v ?? ''); doc.text(doc.splitTextToSize(s, cw - 6)[0] || '', 30 + i * cw, y); });
    y += 12;
  }
  doc.save(filename);
}

// ---------- Reports ----------
async function reports(body) {
  const today = dayKey(Date.now());
  body.innerHTML = `<form class="filters" id="rf">
    <label class="fld"><span>Period</span><select name="preset"><option value="7">Last 7 days</option><option value="30" selected>Last 30 days</option><option value="month">This month</option><option value="year">This year</option><option value="custom">Custom</option></select></label>
    <label class="fld"><span>From</span><input type="date" name="from" value="${dayKey(Date.now() - 29 * 86400000)}"></label>
    <label class="fld"><span>To</span><input type="date" name="to" value="${today}"></label>
    <label class="fld"><span>Group by</span><select name="group"><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option><option value="year">Year</option></select></label>
    <label class="fld"><span>Payment status</span><select name="pay"><option value="paid">Paid sales</option><option value="all">All orders (incl. unpaid)</option></select></label>
    <button class="btn primary">Update</button><button type="button" class="btn ghost" data-exp="csv">Export CSV</button><button type="button" class="btn ghost" data-exp="pdf">Export PDF</button></form><div id="rl"></div>`;
  const form = $('#rf', body);
  form.preset.onchange = () => {
    const p = form.preset.value, now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
    if (p === '7' || p === '30') form.from.value = dayKey(Date.now() - (Number(p) - 1) * 86400000);
    if (p === 'month') form.from.value = dayKey(new Date(now.getFullYear(), now.getMonth(), 1, 12));
    if (p === 'year') form.from.value = dayKey(new Date(now.getFullYear(), 0, 1, 12));
    if (p !== 'custom') form.to.value = today;
  };
  let exportRows = [], meta = {};
  const bucket = (iso, g) => { const k = dayKey(iso); if (g === 'day') return k; if (g === 'month') return k.slice(0, 7); if (g === 'year') return k.slice(0, 4);
    const d = new Date(k + 'T12:00:00+08:00'); const wd = (d.getUTCDay() + 6) % 7; return 'Week of ' + dayKey(d.getTime() - wd * 86400000); };
  const load = async () => {
    const f = Object.fromEntries(new FormData(form));
    const from = phDate(f.from), to = plusDay(phDate(f.to));
    const [pays, ords, cats, prods] = await Promise.all([paymentsBetween(from, to), fetchOrders({ from, to, limit: 5000 }),
      sb.from('sb_categories').select('id,name'), sb.from('sb_products').select('id,category_id')]);
    const salesBuckets = {};
    pays.forEach((p) => { const k = bucket(p.created_at, f.group); salesBuckets[k] = (salesBuckets[k] || 0) + (p.payment_status === 'refunded' ? -1 : 1) * Number(p.amount); });
    const series = Object.keys(salesBuckets).sort().map((k) => ({ label: k, short: k.replace('Week of ', '').slice(f.group === 'day' || f.group === 'week' ? 5 : 0), value: salesBuckets[k] }));
    const counted = ords.filter((o) => o.status !== 'cancelled' && (f.pay === 'all' ? true : o.payment_status === 'paid'));
    const catOf = (pid) => cats.data.find((c) => c.id === prods.data.find((p) => p.id === pid)?.category_id)?.name || 'Other / removed';
    const byCat = {}, byProd = {};
    counted.forEach((o) => o.sb_order_items.forEach((i) => {
      const c = catOf(i.product_id); byCat[c] = (byCat[c] || 0) + Number(i.subtotal);
      const k = i.product_name_snapshot; byProd[k] = byProd[k] || { qty: 0, revenue: 0 }; byProd[k].qty += i.quantity; byProd[k].revenue += Number(i.subtotal);
    }));
    const m = money(pays);
    const statusCounts = Object.keys(statusLabel).map((s) => [statusLabel[s], ords.filter((o) => o.status === s).length]);
    const best = Object.entries(byProd).sort((a, b) => b[1].qty - a[1].qty);
    meta = { from: f.from, to: f.to, m };
    exportRows = series.map((s) => ({ period: s.label, net_sales: Number(s.value.toFixed(2)) }));
    $('#rl', body).innerHTML = `<div class="stats"><div class="stat big"><span>Net sales</span><b>${peso(m.net)}</b><small>${peso(m.paid)} paid − ${peso(m.refunded)} refunded</small></div>
      <div class="stat"><span>Orders placed</span><b>${ords.length}</b></div><div class="stat"><span>Paid orders</span><b>${ords.filter((o) => o.payment_status === 'paid').length}</b></div>
      <div class="stat"><span>Average paid order</span><b>${peso(ords.filter((o) => o.payment_status === 'paid').reduce((s, o, _, a) => s + Number(o.total) / a.length, 0))}</b></div></div>
      <p class="muted small">Sales count money received in the period, minus refunds recorded in the period. Category and product figures use ${f.pay === 'all' ? 'all non-cancelled orders' : 'paid orders'} placed in the period.</p>
      <section class="card"><h2>Net sales by ${f.group}</h2>${barChart(series)}</section>
      <div class="split2"><section class="card"><h2>Sales by category</h2>${Object.keys(byCat).length ? `<table class="tbl"><tbody>${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${peso(v)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No sales.</div>'}</section>
      <section class="card"><h2>Orders by status</h2><table class="tbl"><tbody>${statusCounts.map(([k, v]) => `<tr><td>${k}</td><td class="num">${v}</td></tr>`).join('')}</tbody></table></section></div>
      <section class="card"><h2>Best sellers</h2>${best.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Product</th><th>Qty</th><th>Revenue</th></tr></thead><tbody>${best.slice(0, 20).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v.qty}</td><td class="num">${peso(v.revenue)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No sales in this period.</div>'}</section>`;
    meta.best = best.map(([k, v]) => ({ product: k, quantity: v.qty, revenue: Number(v.revenue.toFixed(2)) }));
    meta.cats = Object.entries(byCat).map(([k, v]) => ({ category: k, sales: Number(v.toFixed(2)) }));
  };
  form.onsubmit = (e) => { e.preventDefault(); load().catch((ex) => toast(errMsg(ex), 'error')); };
  body.onclick = async (e) => {
    const b = e.target.closest('[data-exp]'); if (!b) return;
    if (!exportRows.length && !meta.best?.length) { toast('Nothing to export'); return; }
    const name = `stickybuns-report-${meta.from}-to-${meta.to}`;
    if (b.dataset.exp === 'csv') downloadFile(name + '.csv', [toCsv(exportRows), '', toCsv(meta.cats || []), '', toCsv(meta.best || [])].join('\n'));
    else await pdfTable(name + '.pdf', 'Sales report', `${meta.from} to ${meta.to}`, exportRows.length ? exportRows : [{ period: '—', net_sales: 0 }], [`Paid ${peso(meta.m.paid)}`, `Refunded ${peso(meta.m.refunded)}`, `Net ${peso(meta.m.net)}`]);
  };
  await load();
}

// ---------- Gallery ----------
async function gallery(body) {
  const load = async () => {
    const { data, error } = await sb.from('sb_gallery_images').select('*').order('display_order');
    if (error) throw error;
    body.innerHTML = `<div class="toolbar"><label class="btn accent" for="gup">Upload photos</label><input id="gup" type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple hidden></div>
      <p class="muted small">Upload real photos of the café. If you add a stock or illustrative image, untick “Actual photo of the café” so visitors are told it is not.</p>
      ${data.length ? `<div class="gadmin">${data.map((g) => `<figure data-id="${g.id}"><img src="${esc(g.image_url)}" alt="">
        <input data-k="caption" value="${esc(g.caption || '')}" placeholder="Caption" maxlength="200" aria-label="Caption">
        <select data-k="category" aria-label="Category">${['', 'Exterior', 'Interior', 'Coffee', 'Drinks', 'Croissants', 'Pastries', 'Desserts', 'Food', 'Atmosphere'].map((c) => `<option ${c === (g.category || '') ? 'selected' : ''} value="${c}">${c || 'No category'}</option>`).join('')}</select>
        <input data-k="display_order" type="number" value="${g.display_order}" aria-label="Position" style="width:5rem">
        <label class="chk"><input type="checkbox" data-k="is_actual_photo" ${g.is_actual_photo ? 'checked' : ''}> Actual photo of the café</label>
        <label class="chk"><input type="checkbox" data-k="is_published" ${g.is_published ? 'checked' : ''}> Published</label>
        <button class="link-btn" data-del>Delete</button></figure>`).join('')}</div>` : '<div class="empty">No photos yet. Upload the café’s own photos to fill the gallery.</div>'}`;
    $('#gup', body).onchange = async (e) => {
      const files = [...e.target.files]; let n = 0;
      for (const file of files) {
        try { const up = await uploadImage(file, 'gallery'); const { error: er } = await sb.from('sb_gallery_images').insert({ image_url: up.url, storage_path: up.path, display_order: data.length + n, is_published: false }); if (er) throw er; n++; }
        catch (ex) { toast(`${file.name}: ${errMsg(ex)}`, 'error'); }
      }
      if (n) toast(`${n} uploaded. Publish them when ready.`, 'ok'); load();
    };
    body.onchange = async (e) => {
      const k = e.target.dataset.k; if (!k) return; const id = e.target.closest('[data-id]').dataset.id;
      const v = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'number' ? Number(e.target.value) : (e.target.value || null);
      const { error: er } = await sb.from('sb_gallery_images').update({ [k]: v }).eq('id', id); if (er) toast(errMsg(er), 'error'); else toast('Saved', 'ok');
    };
    body.onclick = async (e) => {
      if (!e.target.closest('[data-del]')) return; const g = data.find((x) => x.id === e.target.closest('[data-id]').dataset.id);
      if (!(await dialog({ title: 'Delete this photo?', confirm: 'Delete', danger: true }))) return;
      if (g.storage_path) await sb.storage.from(MEDIA_BUCKET).remove([g.storage_path]);
      const { error: er } = await sb.from('sb_gallery_images').delete().eq('id', g.id); if (er) toast(errMsg(er), 'error'); else load();
    };
  };
  await load();
}

// ---------- Settings ----------
async function settings(body) {
  const { data: s, error } = await sb.from('sb_business_settings').select('*').eq('id', 1).single();
  if (error) throw error;
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const hrs = (d) => (s.opening_hours || []).find((x) => x.day === d) || { day: d, closed: true };
  const has = (arr, v) => (arr || []).includes(v);
  body.innerHTML = `<form id="sf" class="settings">
    <section class="card"><h2>Business</h2><div class="grid2">
      ${fieldHtml({ name: 'business_name', label: 'Business name', required: true, value: s.business_name })}
      ${fieldHtml({ name: 'phone', label: 'Contact number', value: s.phone })}
      ${fieldHtml({ name: 'address', label: 'Address', value: s.address })}
      ${fieldHtml({ name: 'instagram_url', label: 'Instagram URL', type: 'url', value: s.instagram_url })}
      ${fieldHtml({ name: 'maps_url', label: 'Google Maps link', type: 'url', value: s.maps_url })}
    </div></section>
    <section class="card"><h2>Opening hours</h2><div class="hours-edit">${days.map((d) => { const x = hrs(d); return `<div class="hrow" data-day="${d}"><b>${d}</b>
      <label class="chk"><input type="checkbox" data-closed ${x.closed ? 'checked' : ''}> Closed</label>
      <input type="time" data-open value="${x.open || '08:00'}" aria-label="${d} opens"> <span>to</span> <input type="time" data-close value="${x.close || '18:00'}" aria-label="${d} closes"></div>`; }).join('')}</div></section>
    <section class="card"><h2>Online ordering</h2>
      ${fieldHtml({ name: 'accepting_orders', label: 'Accept online orders now', type: 'checkbox', value: s.accepting_orders })}
      <p class="small"><b>Order types</b></p>
      ${fieldHtml({ name: 'ot_pickup', label: 'Pickup', type: 'checkbox', value: has(s.enabled_order_types, 'pickup') })}
      ${fieldHtml({ name: 'ot_dine_in', label: 'Dine-in', type: 'checkbox', value: has(s.enabled_order_types, 'dine_in') })}
      ${fieldHtml({ name: 'ot_delivery', label: 'Delivery (only turn on once delivery is actually arranged)', type: 'checkbox', value: has(s.enabled_order_types, 'delivery') })}
      <p class="small"><b>Payment methods</b></p>
      ${fieldHtml({ name: 'pm_cash', label: 'Cash', type: 'checkbox', value: has(s.enabled_payment_methods, 'cash') })}
      ${fieldHtml({ name: 'pm_gcash', label: 'GCash (staff confirm each transfer before marking it paid)', type: 'checkbox', value: has(s.enabled_payment_methods, 'gcash') })}
      <div class="grid2">${fieldHtml({ name: 'gcash_account_name', label: 'GCash account name (verified)', value: s.gcash_account_name })}
      ${fieldHtml({ name: 'gcash_number', label: 'GCash number (verified)', value: s.gcash_number, pattern: '^\\+?[0-9 ]{10,15}$' })}</div>
      ${fieldHtml({ name: 'service_fee', label: 'Service fee per order (₱)', type: 'number', min: 0, step: '0.01', value: s.service_fee })}
    </section>
    <section class="card"><h2>Website text</h2>
      ${fieldHtml({ name: 'tagline', label: 'Tagline', maxlength: 140, value: s.tagline })}
      ${fieldHtml({ name: 'intro_text', label: 'Welcome text (home page)', type: 'textarea', value: s.intro_text })}
      ${fieldHtml({ name: 'about_text', label: 'About', type: 'textarea', rows: 4, value: s.about_text })}
      ${fieldHtml({ name: 'background_text', label: 'Background / story', type: 'textarea', rows: 4, value: s.background_text })}
      ${fieldHtml({ name: 'philosophy_text', label: 'What you care about', type: 'textarea', value: s.philosophy_text })}
      <p class="small muted">Write only what is true. Do not add awards, dates or claims you cannot back up.</p>
    </section>
    <p class="form-error" role="alert"></p>
    <div class="sticky-save"><button class="btn primary">Save settings</button></div></form>`;
  $('#sf', body).onsubmit = async (e) => {
    e.preventDefault(); const form = e.target; const err = form.querySelector('.form-error'); err.textContent = '';
    if (!form.reportValidity()) return;
    const v = (n) => form.elements[n].value.trim() || null; const c = (n) => form.elements[n].checked;
    const types = ['pickup', 'dine_in', 'delivery'].filter((t) => c('ot_' + t));
    const pays = ['cash', 'gcash'].filter((t) => c('pm_' + t));
    if (!types.length) { err.textContent = 'Turn on at least one order type.'; return; }
    if (!pays.length) { err.textContent = 'Turn on at least one payment method.'; return; }
    if (pays.includes('gcash') && (!v('gcash_number') || !v('gcash_account_name'))) { err.textContent = 'Add the verified GCash account name and number, or turn GCash off.'; return; }
    const opening_hours = $$('.hrow', form).map((r) => r.querySelector('[data-closed]').checked ? { day: r.dataset.day, closed: true }
      : { day: r.dataset.day, open: r.querySelector('[data-open]').value, close: r.querySelector('[data-close]').value });
    const patch = { business_name: v('business_name'), phone: v('phone'), address: v('address'), instagram_url: v('instagram_url'), maps_url: v('maps_url'), opening_hours,
      accepting_orders: c('accepting_orders'), enabled_order_types: types, enabled_payment_methods: pays, gcash_account_name: v('gcash_account_name'), gcash_number: v('gcash_number'),
      service_fee: Number(form.elements.service_fee.value || 0), tagline: v('tagline'), intro_text: v('intro_text'), about_text: v('about_text'), background_text: v('background_text'), philosophy_text: v('philosophy_text') };
    const { error: er } = await sb.from('sb_business_settings').update(patch).eq('id', 1);
    if (er) err.textContent = errMsg(er); else { clearSettingsCache(); toast('Settings saved', 'ok'); }
  };
}

// ---------- Audit log ----------
async function audit(body) {
  const { data, error } = await sb.from('sb_audit_logs').select('*').order('created_at', { ascending: false }).limit(300);
  if (error) throw error;
  const ids = [...new Set(data.map((d) => d.user_id).filter(Boolean))];
  const { data: people } = ids.length ? await sb.from('sb_profiles').select('id, full_name, role').in('id', ids) : { data: [] };
  const who = (id) => { const p = people?.find((x) => x.id === id); return p ? `${p.full_name} (${p.role})` : id ? 'Customer or removed user' : 'System'; };
  const summary = (d) => { const x = d.details || {}; if (x.order_number) return `${x.order_number}${x.reason ? ': ' + x.reason : ''}${x.amount ? ` ${peso(x.amount)}` : ''}`;
    if (d.action === 'update') return Object.entries(x).map(([k, v]) => `${k}: ${JSON.stringify(v.from)} → ${JSON.stringify(v.to)}`).join('; ').slice(0, 220);
    return (x.name || x.business_name || x.caption || x.email || '') + ''; };
  body.innerHTML = `<p class="muted small">The last 300 changes to orders, payments, menu, staff and settings. Entries cannot be edited or deleted.</p>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Area</th><th>Details</th></tr></thead><tbody>
    ${data.map((d) => `<tr><td>${fmtDate(d.created_at)}</td><td>${esc(who(d.user_id))}</td><td>${esc(d.action)}</td><td>${esc(d.entity_type.replace('sb_', '').replace(/_/g, ' '))}</td><td><small>${esc(summary(d))}</small></td></tr>`).join('')}
    </tbody></table></div>`;
}

// ---------- Inquiries ----------
async function inquiries(body) {
  const load = async () => {
    const { data, error } = await sb.from('sb_customer_inquiries').select('*').order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    body.innerHTML = data.length ? data.map((m) => `<article class="card msg ${m.status}" data-id="${m.id}"><header><b>${esc(m.subject || 'Message')}</b><span class="pill">${esc(m.status)}</span></header>
      <p class="small muted">${esc(m.name)} · ${m.email ? `<a href="mailto:${esc(m.email)}">${esc(m.email)}</a>` : ''} ${m.phone ? `<a href="tel:${esc(m.phone)}">${esc(m.phone)}</a>` : ''} · ${fmtDate(m.created_at)}</p>
      <p>${esc(m.message)}</p><footer>${m.status !== 'read' ? '<button class="btn small ghost" data-s="read">Mark read</button>' : ''}${m.status !== 'resolved' ? '<button class="btn small primary" data-s="resolved">Mark resolved</button>' : ''}</footer></article>`).join('')
      : '<div class="empty">No messages yet.</div>';
    body.onclick = async (e) => { const b = e.target.closest('[data-s]'); if (!b) return;
      const { error: er } = await sb.from('sb_customer_inquiries').update({ status: b.dataset.s }).eq('id', b.closest('[data-id]').dataset.id); if (er) toast(errMsg(er), 'error'); else load(); };
  };
  await load();
}
