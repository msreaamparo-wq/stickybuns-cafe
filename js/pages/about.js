import { esc, getSettings } from '../lib/core.js';

export async function render(app) {
  const s = await getSettings().catch(() => ({}));
  const para = (t) => (t || '').split(/\n{2,}/).filter(Boolean).map((x) => `<p>${esc(x)}</p>`).join('');
  app.innerHTML = `<section class="page narrow">
    <h1>About Stickybuns</h1>
    ${para(s?.about_text)}
    <h2>How it started</h2>
    ${para(s?.background_text)}
    <h2>What we care about</h2>
    ${para(s?.philosophy_text)}
    <p><a class="btn primary" href="#/menu">See the menu</a> <a class="btn ghost" href="#/contact">Plan a visit</a></p>
  </section>`;
}
