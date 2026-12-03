import { esc, $ } from '../lib/core.js';
import { fetchMenu, productCard, openProduct } from '../lib/menu.js';

export async function render(app, { query }) {
  app.innerHTML = `<section class="page"><p class="loading">Loading the menu…</p></section>`;
  let menu;
  try { menu = await fetchMenu(); }
  catch (e) {
    app.innerHTML = `<section class="page narrow"><h1>The menu did not load</h1><p>Check your connection and try again.</p><button class="btn primary" onclick="location.reload()">Try again</button></section>`;
    return;
  }
  const { categories, products } = menu;
  let active = query.get('c') || 'all';
  if (active === 'pastries') active = categories.find((c) => /pastr|food/i.test(c.name))?.id || 'all';
  let term = '';

  app.innerHTML = `<section class="page">
    <div class="page-head"><div><h1>Menu</h1><p>Order ahead for pickup or dine-in. Prices are in pesos.</p></div></div>
    <div class="menu-tools">
      <label class="fld" style="margin:0"><span class="sr" style="position:absolute;left:-999px">Search the menu</span>
        <input type="search" id="menu-search" placeholder="Search drinks and food" autocomplete="off"></label>
      <div class="cat-tabs" role="group" aria-label="Filter by category">
        <button data-cat="all">All</button>
        ${categories.map((c) => `<button data-cat="${c.id}">${esc(c.name)}</button>`).join('')}
      </div>
    </div>
    <div id="menu-list" aria-live="polite"></div>
  </section>`;

  const list = $('#menu-list', app);
  const draw = () => {
    const t = term.toLowerCase();
    app.querySelectorAll('[data-cat]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cat === active)));
    const sections = categories.filter((c) => active === 'all' || c.id === active).map((c) => {
      const items = products.filter((p) => p.category_id === c.id && (!t || p.name.toLowerCase().includes(t) || (p.description || '').toLowerCase().includes(t)));
      if (!items.length) return '';
      return `<section class="menu-section"><h2>${esc(c.name)} <small>${items.length} ${items.length === 1 ? 'item' : 'items'}</small></h2>
        <div class="products">${items.map(productCard).join('')}</div></section>`;
    }).join('');
    list.innerHTML = sections || (products.length
      ? `<div class="empty"><h3>No match for “${esc(term)}”</h3><p>Try another word, or clear the search to see everything.</p></div>`
      : `<div class="empty"><h3>The online menu is being confirmed</h3><p>The café is checking its prices before they go online. You can still order at the counter or call ahead.</p></div>`);
  };
  app.onclick = (e) => {
    const cat = e.target.closest('[data-cat]');
    if (cat) { active = cat.dataset.cat; draw(); return; }
    const b = e.target.closest('[data-product]');
    if (b) { const p = products.find((x) => x.id === b.dataset.product); if (p) openProduct(p); }
  };
  $('#menu-search', app).oninput = (e) => { term = e.target.value.trim(); if (term) active = 'all'; draw(); };
  draw();
}
