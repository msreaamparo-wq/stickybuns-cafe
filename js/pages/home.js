import { esc, getSettings, hoursList, openNow, sb, $ } from '../lib/core.js';
import { fetchMenu, priceText, productCard, openProduct } from '../lib/menu.js';
import { webglAvailable } from '../three/experience.js';

const NOTE = 'The 3D scene is a conceptual illustration, not a picture of the actual café.';

export async function render(app) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const use3D = webglAvailable();
  const [settings, menu, gallery] = await Promise.all([
    getSettings().catch(() => null),
    fetchMenu().catch(() => ({ categories: [], products: [] })),
    sb.from('sb_gallery_images').select('*').eq('is_published', true).order('display_order').limit(6).then((r) => r.data || []).catch(() => []),
  ]);
  const s = settings || {};
  const featured = menu.products.filter((p) => p.is_featured);
  const drinks = (featured.length ? featured : menu.products).filter((p) => !/pastr|food/i.test(catName(menu, p))).slice(0, 5);
  const pastries = menu.products.filter((p) => /pastr|food/i.test(catName(menu, p))).slice(0, 4);
  const hours = hoursList(s.opening_hours || []);
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Manila' });
  const isOpen = openNow(s.opening_hours || []);

  const heroInner = `<div class="hero-panel">
      <h1>${esc(s.business_name?.replace(/\s*Guindulman$/i, '') || 'Stickybuns Cafe')}</h1>
      <p>${esc(s.tagline || 'Coffee and baked goods in Guindulman, Bohol.')}</p>
      <div class="actions" style="display:flex;gap:.6rem;flex-wrap:wrap">
        <a class="btn accent" href="#/menu">Order now</a><a class="btn ghost" href="#/menu">See the menu</a>
      </div>
      ${use3D && !reduced ? '<p class="scroll-cue">Scroll to walk through</p>' : ''}
    </div>`;

  const heroChapter = `<section class="chapter bottom" aria-label="Welcome">${heroInner}</section>`;
  const restChapters = `
    <section class="chapter"><div class="panel">
      <h2>Welcome in</h2>
      <p>${esc(s.intro_text || '')}</p>
      <div class="actions"><a class="btn primary" href="#/menu">Browse the menu</a></div>
    </div></section>
    <section class="chapter right"><div class="panel">
      <h2>From cake shop to café</h2>
      <p>${esc(s.background_text || '')}</p>
      <div class="actions"><a class="btn ghost" href="#/about">Read about us</a></div>
    </div></section>
    <section class="chapter"><div class="panel">
      <h2>At the bar</h2>
      ${drinks.length ? `<ul class="mini-list">${drinks.map((p) => `<li><span>${esc(p.name)}</span><span>${esc(priceText(p))}</span></li>`).join('')}</ul>
        <div class="actions"><a class="btn primary" href="#/menu">Order a drink</a></div>`
        : `<p>The menu is being checked with the café. Drinks will appear here once their prices are confirmed.</p>`}
    </div></section>
    <section class="chapter right"><div class="panel">
      <h2>Come by</h2>
      <span class="open-state ${isOpen ? 'open' : 'closed'}">${isOpen ? 'Open now' : 'Closed right now'}</span>
      <ul class="hours">${hours.map((x) => `<li class="${x.day === today ? 'today' : ''}"><span>${esc(x.day)}</span><span>${esc(x.text)}</span></li>`).join('')}</ul>
      <p class="small">${esc(s.address || '')}</p>
      <div class="actions"><a class="btn primary" href="#/contact">Directions</a></div>
    </div></section>`;
  const chapters = heroChapter + restChapters;

  const after = `<div class="after">
    <section class="band">
      <div class="band-head"><h2>Pastries and food</h2><a href="#/menu?c=pastries">All pastries and food</a></div>
      ${pastries.length ? `<div class="products">${pastries.map(productCard).join('')}</div>`
        : `<div class="empty"><h3>Pastries are on their way to the menu</h3><p>Croissants, banana loaf, sandwiches and more are waiting for confirmed prices. Ask at the counter for today's bakes.</p></div>`}
    </section>
    <section class="band">
      <div class="band-head"><h2>The menu</h2><p>${menu.products.length} items you can order online</p></div>
      ${menu.categories.length ? `<ul class="cat-index">${menu.categories.map((c) => {
        const n = menu.products.filter((p) => p.category_id === c.id).length;
        return `<li><a href="#/menu?c=${c.id}">${esc(c.name)}</a><span class="muted">${n ? n + ' items' : 'coming soon'}</span></li>`;
      }).join('')}</ul>` : '<div class="empty">The menu is not available right now.</div>'}
    </section>
    ${gallery.length ? `<section class="band"><div class="band-head"><h2>Around the café</h2><a href="#/gallery">Open the gallery</a></div>
      <div class="gallery-grid">${gallery.map((g) => `<figure><img src="${esc(g.image_url)}" alt="${esc(g.caption || 'Stickybuns Cafe')}" loading="lazy">${g.caption ? `<figcaption>${esc(g.caption)}</figcaption>` : ''}</figure>`).join('')}</div></section>` : ''}
    <section class="band split">
      <div><h2>Find us in Guindulman</h2><p>${esc(s.address || '')}</p>
        <p>${s.phone ? `Call <a href="tel:${esc(s.phone.replace(/\s/g, ''))}">${esc(s.phone)}</a>` : ''}${s.instagram_url ? ` or message us on <a href="${esc(s.instagram_url)}" target="_blank" rel="noopener">Instagram</a>` : ''}.</p>
        <p><a class="btn primary" href="${esc(s.maps_url || '#/contact')}" target="_blank" rel="noopener">Get directions in Google Maps</a></p></div>
      <ul class="hours">${hours.map((x) => `<li class="${x.day === today ? 'today' : ''}"><span>${esc(x.day)}</span><span>${esc(x.text)}</span></li>`).join('')}</ul>
    </section>
  </div>`;

  // Static version: no WebGL, or the visitor prefers reduced motion.
  if (!use3D) {
    app.innerHTML = `<section class="static-hero">${heroInner}</section>
      <div class="after">${restChapters.replace(/class="chapter[^"]*"/g, 'class="band"').replace(/class="panel"/g, 'class="panel static"')}</div>${after}`;
    bindProducts(app, menu);
    return;
  }

  app.innerHTML = `
    <canvas class="xp-canvas" aria-label="Animated 3D illustration of a tropical café with a water channel" role="img"></canvas>
    <div class="xp-loader"><div class="inner"><div class="word">Stickybuns</div><div class="bar"><i></i></div><div class="step">Loading</div></div></div>
    <div class="xp-intro" ${reduced ? 'hidden' : ''}>
      <h1>Let the<br>water in</h1>
      <p class="sub">A short walk from a dry garden channel to the café. It starts on its own in a moment.</p>
      <div class="row"><button class="btn accent" data-start>Start</button><button class="btn ghost" data-skip>Skip to the café</button></div>
    </div>
    <p class="xp-note">${NOTE}</p>
    <div class="journey" style="visibility:hidden">${chapters}</div>
    ${after}`;
  bindProducts(app, menu);

  const canvas = $('.xp-canvas', app), loader = $('.xp-loader', app), intro = $('.xp-intro', app), journey = $('.journey', app);
  const setLoad = (p, step) => { loader.querySelector('i').style.width = Math.round(p * 100) + '%'; loader.querySelector('.step').textContent = step; };
  setLoad(0.05, 'Loading 3D engine');

  let xp, gsap, ScrollTrigger, introTl, autoTimer, disposed = false;
  const lowQ = matchMedia('(max-width: 760px), (pointer: coarse)').matches || (navigator.hardwareConcurrency || 8) <= 4;
  try {
    const [m1, m2, m3] = await Promise.all([import('../three/experience.js'), import('gsap'), import('gsap/ScrollTrigger')]);
    gsap = m2.gsap || m2.default; ScrollTrigger = m3.ScrollTrigger || m3.default;
    gsap.registerPlugin(ScrollTrigger);
    if (disposed) return;
    xp = new m1.CafeExperience(canvas, { quality: lowQ ? 'low' : 'high', reducedMotion: reduced, onProgress: setLoad });
  } catch (e) {
    console.error('3D failed, showing static page', e);
    loader.remove(); canvas.remove(); intro.remove(); $('.xp-note', app)?.remove();
    journey.style.visibility = ''; journey.classList.add('no-3d');
    app.insertAdjacentHTML('afterbegin', `<section class="static-hero">${heroInner}</section>`);
    journey.querySelector('.chapter')?.remove();
    return;
  }
  setLoad(1, 'Ready');
  window.__stickybunsScene = xp; // handy for debugging in the console
  xp.start();
  setTimeout(() => loader.classList.add('done'), 250);

  const root = document.documentElement;
  const unlock = () => { root.style.overflow = ''; };
  const state = { p: 0 };

  const finish = () => {
    clearTimeout(autoTimer);
    introTl?.kill();
    xp.setProgress(1.35); xp.finishIntro();
    intro.classList.add('hidden'); setTimeout(() => intro.remove(), 800);
    journey.style.visibility = '';
    unlock();
    setupScroll();
  };

  const play = () => {
    clearTimeout(autoTimer);
    intro.querySelector('.row').style.visibility = 'hidden';
    intro.querySelector('h1').style.opacity = '0.0';
    intro.querySelector('.sub').style.opacity = '0';
    introTl = gsap.timeline({ onComplete: finish })
      .to(state, { p: 1, duration: lowQ ? 6.5 : 8, ease: 'sine.inOut', onUpdate: () => xp.setProgress(state.p) })
      .to(state, { p: 1.35, duration: 3.2, ease: 'power2.out', onUpdate: () => xp.setProgress(state.p) });
  };

  function setupScroll() {
    ScrollTrigger.create({
      trigger: journey, start: 'top top', end: 'bottom bottom', scrub: 0.6,
      onUpdate: (self) => xp.setScroll(self.progress),
      onLeave: () => { canvas.classList.add('faded'); setTimeout(() => xp?.stop(), 600); },
      onEnterBack: () => { canvas.classList.remove('faded'); xp?.start(); },
    });
  }

  if (reduced) { finish(); }
  else {
    root.style.overflow = 'hidden';
    intro.querySelector('[data-start]').onclick = play;
    intro.querySelector('[data-skip]').onclick = finish;
    autoTimer = setTimeout(play, 2600);
    const skipKey = (e) => { if (e.key === 'Escape') finish(); };
    window.addEventListener('keydown', skipKey, { once: true });
  }

  const onVis = () => { if (document.hidden) xp?.stop(); else if (!canvas.classList.contains('faded')) xp?.start(); };
  document.addEventListener('visibilitychange', onVis);

  return () => {
    disposed = true;
    clearTimeout(autoTimer); introTl?.kill();
    ScrollTrigger?.getAll().forEach((t) => t.kill());
    document.removeEventListener('visibilitychange', onVis);
    unlock();
    xp?.dispose();
  };
}

function catName(menu, p) { return menu.categories.find((c) => c.id === p.category_id)?.name || ''; }

function bindProducts(app, menu) {
  app.onclick = (e) => {
    const b = e.target.closest('[data-product]'); if (!b) return;
    const p = menu.products.find((x) => x.id === b.dataset.product); if (p) openProduct(p);
  };
}
