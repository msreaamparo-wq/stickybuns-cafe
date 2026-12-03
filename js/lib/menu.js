import { sb, peso, esc, h, toast } from './core.js';
import { cart } from './cart.js';

export async function fetchMenu() {
  const [{ data: cats, error: e1 }, { data: prods, error: e2 }] = await Promise.all([
    sb.from('sb_categories').select('*').eq('is_active', true).order('display_order'),
    sb.from('sb_products').select('*, sb_product_variants(*)').eq('is_published', true).eq('price_approved', true).is('archived_at', null).order('display_order'),
  ]);
  if (e1 || e2) throw e1 || e2;
  prods.forEach((p) => { p.variants = (p.sb_product_variants || []).filter((v) => v.is_active).sort((a, b) => a.display_order - b.display_order); });
  return { categories: cats, products: prods };
}

export function priceText(p) {
  if (p.variants?.length) {
    const ps = p.variants.map((v) => Number(v.price));
    const lo = Math.min(...ps), hi = Math.max(...ps);
    return lo === hi ? peso(lo) : `${peso(lo)} – ${peso(hi)}`;
  }
  return p.base_price != null ? peso(p.base_price) : '';
}

const monogram = (name) => esc(name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2));

export function productCard(p) {
  return `<article class="product">
    <button class="open" data-product="${p.id}" aria-label="${esc(p.name)}, ${esc(priceText(p))}. View details">
      <div class="ph">${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">` : `<span class="mono" aria-hidden="true">${monogram(p.name)}</span>`}
      ${p.is_available ? '' : '<span class="soldout">Not available today</span>'}</div>
    </button>
    <div class="meta"><h3>${esc(p.name)}</h3><span class="price">${esc(priceText(p))}</span></div>
    ${p.description ? `<p class="desc">${esc(p.description)}</p>` : ''}
  </article>`;
}

// Detail sheet with options, quantity, note and Add to cart.
export function openProduct(p) {
  const hasVariants = p.variants?.length > 0;
  let qty = 1;
  const d = h(`<dialog class="sheet" aria-label="${esc(p.name)}">
    <div class="sheet-img">${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}">` : `<span class="mono" style="font-family:var(--display);font-size:4rem;color:var(--beige)">${monogram(p.name)}</span>`}</div>
    <form class="sheet-body" method="dialog">
      <h2>${esc(p.name)}</h2>
      ${p.description ? `<p>${esc(p.description)}</p>` : ''}
      ${hasVariants ? `<fieldset style="border:0;padding:0;margin:0"><legend class="small muted">Choose an option</legend><div class="opt-list">
        ${p.variants.map((v, i) => `<label class="opt"><span><input type="radio" name="variant" value="${v.id}" ${i === 0 ? 'checked' : ''}> ${esc(v.variant_name)}</span><b>${peso(v.price)}</b></label>`).join('')}
      </div></fieldset>` : `<p class="price" style="font-size:1.2rem;color:var(--wood);font-weight:600">${peso(p.base_price)}</p>`}
      <label class="fld"><span>Note for the barista (optional)</span><input name="note" maxlength="200" placeholder="Less ice, no sugar…"></label>
      <div class="sheet-actions">
        <div class="qty"><button type="button" data-q="-1" aria-label="Decrease quantity">−</button><output aria-live="polite">1</output><button type="button" data-q="1" aria-label="Increase quantity">+</button></div>
        <div style="display:flex;gap:.5rem"><button type="button" class="btn ghost" data-close>Close</button>
        <button class="btn primary" ${p.is_available ? '' : 'disabled'}>${p.is_available ? 'Add to cart' : 'Not available'}</button></div>
      </div>
    </form></dialog>`);
  document.body.append(d);
  const out = d.querySelector('output');
  d.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => { qty = Math.max(1, Math.min(50, qty + Number(b.dataset.q))); out.textContent = qty; }));
  d.querySelector('[data-close]').onclick = () => d.close();
  d.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    if (!p.is_available) return;
    const f = new FormData(e.target);
    const v = hasVariants ? p.variants.find((x) => x.id === f.get('variant')) : null;
    cart.add({ product_id: p.id, variant_id: v?.id || null, name: p.name, variant: v?.variant_name || null,
      price: Number(v ? v.price : p.base_price), quantity: qty, instructions: (f.get('note') || '').trim() || null });
    toast(`Added ${qty} × ${p.name} to your cart`, 'ok');
    d.close();
  };
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.showModal();
}
