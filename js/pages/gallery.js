import { sb, esc } from '../lib/core.js';

export async function render(app) {
  app.innerHTML = `<section class="page"><p class="loading">Loading photos…</p></section>`;
  const { data, error } = await sb.from('sb_gallery_images').select('*').eq('is_published', true).order('display_order');
  const imgs = data || [];
  const cats = [...new Set(imgs.map((i) => i.category).filter(Boolean))];
  app.innerHTML = `<section class="page">
    <div class="page-head"><div><h1>Gallery</h1><p>Coffee, bakes and corners of the café.</p></div></div>
    ${error ? `<div class="empty">The gallery did not load. Try again in a moment.</div>` :
      !imgs.length ? `<div class="empty"><h3>Photos are coming soon</h3><p>The café will add its own photos here. In the meantime, see more on <a href="https://www.instagram.com/stickybuns_cafe/" target="_blank" rel="noopener">Instagram</a>.</p></div>` :
      `${cats.length > 1 ? `<div class="cat-tabs" role="group" aria-label="Filter photos" style="margin-bottom:1.5rem"><button data-g="all" aria-pressed="true">All</button>${cats.map((c) => `<button data-g="${esc(c)}" aria-pressed="false">${esc(c)}</button>`).join('')}</div>` : ''}
      <div class="gallery-grid">${imgs.map((g) => `<figure data-cat="${esc(g.category || '')}"><img src="${esc(g.image_url)}" alt="${esc(g.caption || 'Stickybuns Cafe')}" loading="lazy">
        ${g.caption || !g.is_actual_photo ? `<figcaption>${esc(g.caption || '')}${!g.is_actual_photo ? ' (illustrative image, not a photo of the café)' : ''}</figcaption>` : ''}</figure>`).join('')}</div>`}
  </section>`;
  app.onclick = (e) => {
    const b = e.target.closest('[data-g]'); if (!b) return;
    app.querySelectorAll('[data-g]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    app.querySelectorAll('.gallery-grid figure').forEach((f) => { f.hidden = b.dataset.g !== 'all' && f.dataset.cat !== b.dataset.g; });
  };
}
