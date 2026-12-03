import { sb, esc, getSettings, hoursList, openNow, errMsg, toast, $ } from '../lib/core.js';

export async function render(app) {
  const s = (await getSettings().catch(() => null)) || {};
  const hours = hoursList(s.opening_hours || []);
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Manila' });
  const mapQ = encodeURIComponent(s.address || 'Guindulman, Bohol');
  app.innerHTML = `<section class="page">
    <div class="page-head"><div><h1>Visit and contact</h1><p>${esc(s.address || '')}</p></div></div>
    <div class="split">
      <div>
        <iframe class="map-frame" title="Map of ${esc(s.business_name || 'the café')}" loading="lazy" referrerpolicy="no-referrer-when-downgrade"
          src="https://www.google.com/maps?q=${mapQ}&output=embed"></iframe>
        <p style="margin-top:1rem"><a class="btn primary" href="${esc(s.maps_url || `https://www.google.com/maps/search/?api=1&query=${mapQ}`)}" target="_blank" rel="noopener">Get directions</a></p>
        <h2>Opening hours</h2>
        <span class="open-state ${openNow(s.opening_hours || []) ? 'open' : 'closed'}">${openNow(s.opening_hours || []) ? 'Open now' : 'Closed right now'}</span>
        <ul class="hours">${hours.map((x) => `<li class="${x.day === today ? 'today' : ''}"><span>${esc(x.day)}</span><span>${esc(x.text)}</span></li>`).join('')}</ul>
        <p>${s.phone ? `Phone: <a href="tel:${esc(s.phone.replace(/\s/g, ''))}">${esc(s.phone)}</a><br>` : ''}
        ${s.instagram_url ? `Instagram: <a href="${esc(s.instagram_url)}" target="_blank" rel="noopener">${esc(s.instagram_url.replace(/^https?:\/\/(www\.)?instagram\.com\//, '@').replace(/\/$/, ''))}</a>` : ''}</p>
      </div>
      <form id="inquiry" novalidate>
        <h2>Send a message</h2>
        <p class="muted">For questions, large orders or feedback. For today's order status, use <a href="#/order-tracking">Track order</a>.</p>
        <label class="fld"><span>Your name</span><input name="name" required maxlength="120" autocomplete="name"></label>
        <label class="fld"><span>Email</span><input name="email" type="email" maxlength="200" autocomplete="email"></label>
        <label class="fld"><span>Phone</span><input name="phone" type="tel" maxlength="30" autocomplete="tel"><small>Give an email or a phone number so we can reply.</small></label>
        <label class="fld"><span>Subject</span><input name="subject" maxlength="150"></label>
        <label class="fld"><span>Message</span><textarea name="message" rows="5" required maxlength="2000"></textarea></label>
        <p class="form-error" role="alert"></p>
        <button class="btn primary">Send message</button>
      </form>
    </div></section>`;
  const form = $('#inquiry', app);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const err = form.querySelector('.form-error'); err.textContent = '';
    if (!f.name.trim() || !f.message.trim()) { err.textContent = 'Add your name and a message.'; return; }
    if (!f.email.trim() && !f.phone.trim()) { err.textContent = 'Add an email or phone number so the café can reply.'; return; }
    const btn = form.querySelector('button'); btn.disabled = true; btn.textContent = 'Sending…';
    const { error } = await sb.rpc('sb_submit_inquiry', { p_name: f.name, p_email: f.email, p_phone: f.phone, p_subject: f.subject, p_message: f.message });
    btn.disabled = false; btn.textContent = 'Send message';
    if (error) { err.textContent = errMsg(error); return; }
    form.reset(); toast('Message sent. The café will reply soon.', 'ok');
  };
}
