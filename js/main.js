import { $, esc, toast, getSettings, sb, dialog } from './lib/core.js';
import { cart } from './lib/cart.js';
import { getProfile, signOut } from './lib/auth.js';

// Hash routes keep the site working on any static host (GitHub Pages, Netlify, Vercel, artifacts).
const routes = {
  '/': ['public', () => import('./pages/home.js')],
  '/menu': ['public', () => import('./pages/menu.js')],
  '/about': ['public', () => import('./pages/about.js')],
  '/gallery': ['public', () => import('./pages/gallery.js')],
  '/contact': ['public', () => import('./pages/contact.js')],
  '/location': ['public', () => import('./pages/contact.js')],
  '/checkout': ['public', () => import('./pages/checkout.js')],
  '/order-tracking': ['public', () => import('./pages/tracking.js')],
  '/customer/login': ['public', () => import('./pages/customer.js')],
  '/customer/register': ['public', () => import('./pages/customer.js')],
  '/customer/dashboard': ['public', () => import('./pages/customer.js')],
  '/customer/orders': ['public', () => import('./pages/customer.js')],
  '/customer/profile': ['public', () => import('./pages/customer.js')],
  '/staff/login': ['auth', () => import('./dash/login.js')],
  '/owner/login': ['auth', () => import('./dash/login.js')],
  '/staff/dashboard': ['staff', () => import('./dash/staff.js')],
  '/staff/orders': ['staff', () => import('./dash/staff.js')],
  '/staff/kitchen': ['kitchen', () => import('./dash/staff.js')],
  '/staff/order-history': ['staff', () => import('./dash/staff.js')],
  '/owner/dashboard': ['owner', () => import('./dash/owner.js')],
  '/owner/orders': ['owner', () => import('./dash/owner.js')],
  '/owner/menu': ['owner', () => import('./dash/owner.js')],
  '/owner/categories': ['owner', () => import('./dash/owner.js')],
  '/owner/staff': ['owner', () => import('./dash/owner.js')],
  '/owner/customers': ['owner', () => import('./dash/owner.js')],
  '/owner/transactions': ['owner', () => import('./dash/owner.js')],
  '/owner/reports': ['owner', () => import('./dash/owner.js')],
  '/owner/gallery': ['owner', () => import('./dash/owner.js')],
  '/owner/settings': ['owner', () => import('./dash/owner.js')],
  '/owner/audit-logs': ['owner', () => import('./dash/owner.js')],
  '/owner/inquiries': ['owner', () => import('./dash/owner.js')],
};

let cleanup = null;
const app = $('#app');

function parse() {
  let raw = location.hash.replace(/^#/, '') || '/';
  if (/(^|&)(access_token|error_description|type)=/.test(raw)) raw = '/'; // auth redirect fragments
  const [path, qs] = raw.split('?');
  return { path: path.replace(/\/+$/, '') || '/', query: new URLSearchParams(qs || '') };
}

async function render() {
  const { path, query } = parse();
  const entry = routes[path];
  if (typeof cleanup === 'function') { try { cleanup(); } catch { /* ignore */ } }
  cleanup = null;
  app.onclick = null; app.onsubmit = null; app.oninput = null; app.onchange = null;
  document.body.dataset.layout = entry ? entry[0] : 'public';
  document.body.dataset.route = path;
  updateNav(path);
  window.scrollTo(0, 0);
  if (!entry) {
    app.innerHTML = `<section class="page narrow"><h1>Page not found</h1><p>That link does not lead anywhere. <a href="#/">Go to the home page</a> or <a href="#/menu">see the menu</a>.</p></section>`;
    return;
  }
  app.setAttribute('aria-busy', 'true');
  try {
    const mod = await entry[1]();
    cleanup = await mod.render(app, { path, query });
  } catch (e) {
    console.error(e);
    app.innerHTML = `<section class="page narrow"><h1>This page did not load</h1><p>${esc(e.message || e)}</p><p><button class="btn primary" onclick="location.reload()">Reload</button></p></section>`;
  } finally {
    app.removeAttribute('aria-busy');
    if (!document.body.dataset.layout.match(/owner|staff|kitchen/)) $('#app').focus({ preventScroll: true });
  }
}

function updateNav(path) {
  document.querySelectorAll('.site-nav a').forEach((a) => {
    const href = a.getAttribute('href').replace('#', '');
    a.toggleAttribute('aria-current', href === path || (href !== '/' && path.startsWith(href)));
  });
  $('.site-nav')?.classList.remove('open');
  $('.nav-toggle')?.setAttribute('aria-expanded', 'false');
}

function updateCartBadge() {
  const n = cart.count();
  const b = $('#cart-count'); if (b) { b.textContent = n; b.hidden = n === 0; }
}

async function updateAccountLink() {
  const a = $('#account-link'); if (!a) return;
  const p = await getProfile().catch(() => null);
  if (!p) { a.href = '#/customer/login'; a.textContent = 'Sign in'; return; }
  const map = { owner: ['#/owner/dashboard', 'Owner'], staff: ['#/staff/dashboard', 'Staff'], customer: ['#/customer/dashboard', 'My orders'] };
  [a.href, a.textContent] = map[p.role] || map.customer;
}

async function fillFooter() {
  try {
    const s = await getSettings();
    if (!s) return;
    $('#ft-address').textContent = s.address || '';
    $('#ft-phone').innerHTML = s.phone ? `<a href="tel:${esc(s.phone.replace(/\s/g, ''))}">${esc(s.phone)}</a>` : '';
    $('#ft-ig').innerHTML = s.instagram_url ? `<a href="${esc(s.instagram_url)}" target="_blank" rel="noopener">Instagram</a>` : '';
  } catch { /* footer stays minimal offline */ }
}

$('.nav-toggle')?.addEventListener('click', (e) => {
  const nav = $('.site-nav'); const open = !nav.classList.contains('open');
  nav.classList.toggle('open', open); e.currentTarget.setAttribute('aria-expanded', String(open));
});
$('#signout-link')?.addEventListener('click', async (e) => { e.preventDefault(); await signOut(); toast('Signed out'); location.hash = '#/'; });

// Password reset links land here with a recovery session: ask for the new password.
const authLinkType = (location.hash.match(/type=(\w+)/) || [])[1];
sb.auth.onAuthStateChange(async (event) => {
  const isInvite = event === 'SIGNED_IN' && authLinkType === 'invite' && !sessionStorage.getItem('sb-invite-done');
  if (event !== 'PASSWORD_RECOVERY' && !isInvite) return;
  if (isInvite) sessionStorage.setItem('sb-invite-done', '1');
  const r = await dialog({ title: 'Set a new password', fields: [{ name: 'pw', label: 'New password', type: 'password', required: true, autocomplete: 'new-password', hint: 'At least 8 characters.' }], confirm: 'Save password' });
  if (!r) return;
  if (r.pw.length < 8) { toast('Use at least 8 characters.', 'error'); return; }
  const { error } = await sb.auth.updateUser({ password: r.pw });
  toast(error ? error.message : 'Password saved. You are signed in.', error ? 'error' : 'ok');
  if (!error && isInvite) location.hash = '#/staff/dashboard';
});

cart.onChange(updateCartBadge);
window.addEventListener('hashchange', () => { render(); updateAccountLink(); });
window.addEventListener('storage', updateCartBadge);
updateCartBadge(); updateAccountLink(); fillFooter(); render();
