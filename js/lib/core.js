import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../config.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'stickybuns-auth' },
  realtime: { params: { eventsPerSecond: 5 } },
});

export const peso = (n) => (n == null || isNaN(n)) ? '—' : '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const fmtDate = (d) => new Date(d).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const fmtDay = (d) => new Date(d).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
export const timeAgo = (d) => {
  const s = Math.round((Date.now() - new Date(d)) / 1000);
  if (s < 60) return `${s}s ago`; if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`; return fmtDay(d);
};
export const statusLabel = { pending: 'Pending', confirmed: 'Confirmed', preparing: 'Preparing', ready: 'Ready', completed: 'Completed', cancelled: 'Cancelled' };
export const orderTypeLabel = { pickup: 'Pickup', dine_in: 'Dine-in', delivery: 'Delivery' };

// Supabase/Postgres errors → plain sentences for people.
export function errMsg(e) {
  if (!e) return 'Something went wrong. Try again.';
  const m = e.message || String(e);
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'No connection. Check your internet and try again.';
  if (/Invalid login credentials/i.test(m)) return 'Email or password is incorrect.';
  if (/JWT|expired/i.test(m)) return 'Your session ended. Sign in again.';
  if (/permission denied|row-level security/i.test(m)) return 'You do not have permission to do that.';
  return m.replace(/^.*?ERROR:\s*/, '');
}

export function toast(message, kind = 'info', ms = 4200) {
  let box = $('#toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.append(box); }
  const t = document.createElement('div'); t.className = `toast toast-${kind}`; t.textContent = message;
  box.append(t); setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
}

export function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

// Small modal dialog. Returns a promise resolving to form data (object) or null.
export function dialog({ title, body = '', fields = [], confirm = 'Save', danger = false, cancel = 'Cancel' }) {
  return new Promise((resolve) => {
    const d = h(`<dialog class="dlg"><form method="dialog">
      <h2>${esc(title)}</h2>${body ? `<p class="dlg-body">${body}</p>` : ''}
      ${fields.map((f) => fieldHtml(f)).join('')}
      <p class="dlg-error" role="alert"></p>
      <div class="dlg-actions"><button type="button" class="btn ghost" data-cancel>${esc(cancel)}</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" value="ok">${esc(confirm)}</button></div></form></dialog>`);
    document.body.append(d);
    const form = d.querySelector('form');
    d.querySelector('[data-cancel]').onclick = () => { d.close(); };
    form.onsubmit = (ev) => {
      ev.preventDefault();
      if (!form.reportValidity()) return;
      const data = Object.fromEntries(new FormData(form));
      fields.filter((f) => f.type === 'checkbox').forEach((f) => (data[f.name] = form.elements[f.name].checked));
      resolve(data); d.close();
    };
    d.addEventListener('close', () => { resolve(null); d.remove(); });
    d.showModal();
    d.querySelector('input,select,textarea,button.primary,button.danger')?.focus();
  });
}

export function fieldHtml(f) {
  const id = 'f_' + f.name + '_' + Math.random().toString(36).slice(2, 7);
  const req = f.required ? 'required' : '';
  const attrs = `${req} ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${f.step ? `step="${f.step}"` : ''} ${f.maxlength ? `maxlength="${f.maxlength}"` : ''} ${f.pattern ? `pattern="${f.pattern}"` : ''}`;
  if (f.type === 'textarea') return `<label class="fld" for="${id}"><span>${esc(f.label)}</span><textarea id="${id}" name="${f.name}" rows="${f.rows || 3}" ${attrs}>${esc(f.value ?? '')}</textarea></label>`;
  if (f.type === 'select') return `<label class="fld" for="${id}"><span>${esc(f.label)}</span><select id="${id}" name="${f.name}" ${attrs}>${f.options.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(f.value) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></label>`;
  if (f.type === 'checkbox') return `<label class="chk"><input type="checkbox" name="${f.name}" ${f.value ? 'checked' : ''}> <span>${esc(f.label)}</span></label>`;
  return `<label class="fld" for="${id}"><span>${esc(f.label)}</span><input id="${id}" name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value ?? '')}" ${attrs} ${f.autocomplete ? `autocomplete="${f.autocomplete}"` : ''}>${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</label>`;
}

let settingsCache = null;
export async function getSettings(force = false) {
  if (settingsCache && !force) return settingsCache;
  const { data, error } = await sb.from('sb_business_settings').select('*').eq('id', 1).maybeSingle();
  if (error) throw error;
  settingsCache = data; return data;
}
export const clearSettingsCache = () => { settingsCache = null; };

export function hoursList(hours = []) {
  const fmt = (t) => { const [H, M] = t.split(':').map(Number); const d = new Date(2000, 0, 1, H, M); return d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }); };
  return hours.map((d) => ({ day: d.day, text: d.closed ? 'Closed' : `${fmt(d.open)} – ${fmt(d.close)}` }));
}

export function openNow(hours = []) {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
  const day = now.toLocaleDateString('en-US', { weekday: 'long' });
  const d = hours.find((x) => x.day === day);
  if (!d || d.closed) return false;
  const mins = now.getHours() * 60 + now.getMinutes();
  const toMin = (t) => { const [H, M] = t.split(':').map(Number); return H * 60 + M; };
  return mins >= toMin(d.open) && mins < toMin(d.close);
}

export function downloadFile(name, content, type = 'text/csv') {
  const blob = new Blob([content], { type }); const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function toCsv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
}
