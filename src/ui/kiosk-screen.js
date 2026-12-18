// The customer's screen on a kiosk computer: login (2 steps), register, store, filter choice,
// logout warning, cleanup screen, messages, and a hidden admin code.
// Used by the admin preview (platform 'preview') and by the real Windows program (platform 'windows').

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cr = n => (Math.round((+n || 0) * 100) / 100).toLocaleString('en-US');
const money = (n, cur = '$') => cur + (+n || 0).toFixed(2);
function mins(m) { m = Math.round(+m || 0); const h = Math.floor(m / 60), r = m % 60; return h ? `${h}:${String(r).padStart(2, '0')} שעה` : `${r} מינ׳`; }
const LRI = s => '⁨' + s + '⁩';

const IC = {
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/><path class="blink" d="M6 8v4"/>',
  printer: '<path d="M6 9V2h12v7"/><rect x="2" y="9" width="20" height="8" rx="2"/><g class="paper"><rect x="6" y="13" width="12" height="9" rx="1"/><path d="M8.5 16.5h7M8.5 19h4"/></g>',
  mouse: '<rect x="6" y="2.5" width="12" height="19" rx="6"/><path d="M12 6.5v4"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  page: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  headset: '<path d="M3 15v-3a9 9 0 0 1 18 0v3"/><rect x="2" y="14" width="4" height="6" rx="1.2"/><rect x="18" y="14" width="4" height="6" rx="1.2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path class="hand" d="M12 12V6.5"/><path d="M12 12l3.5 2"/>',
  card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  wifi: '<path d="M1.5 9a15 15 0 0 1 21 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path class="beam" d="M3 12h18"/>',
};
const ITEMS = [
  ['monitor', 7, 14, 92, 70, -6, true], ['printer', 83, 13, 84, 55, 5, false], ['mouse', 15, 66, 58, 110, 8, false], ['keyboard', 78, 63, 78, 90, -5, false],
  ['page', 27, 30, 48, 140, 10, true], ['headset', 70, 38, 56, 125, -9, false], ['clock', 7, 44, 50, 150, 0, true], ['card', 90, 40, 54, 135, 7, true],
  ['wifi', 33, 78, 46, 160, 0, false], ['scan', 63, 80, 50, 145, -4, true],
];
const APPI = {
  gmail: ['#ea4335', '<path d="M3 6h18v12H3z"/><path d="M3 6l9 7 9-7"/>'], outlook: ['#0a64d6', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'], mail: ['#7b3fe4', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'],
  google: ['#4285f4', '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>'], chrome: ['#1a73e8', '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 8.5h8.2M9 13.8L4.9 6.7M15 13.8l-4.1 7.1"/>'], web: ['#0f9d8a', '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'],
  word: ['#2b579a', '<path d="M5 4h14v16H5z"/><path d="M8 8l1.5 8L12 10l2.5 6L16 8"/>'], excel: ['#217346', '<path d="M5 4h14v16H5z"/><path d="M9 8l6 8M15 8l-6 8"/>'], powerpoint: ['#d24726', '<path d="M5 4h14v16H5z"/><path d="M9.5 16V8h3a2.5 2.5 0 0 1 0 5h-3"/>'],
  pdf: ['#d93025', '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M8.5 15h7M8.5 18h4"/>'], docs: ['#4285f4', '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M8.5 12h7M8.5 15h7M8.5 18h4"/>'], drive: ['#188038', '<path d="M8 4h8l5 9-4 7H7l-4-7z"/><path d="M8 4l5 9h8M3 13h10l4 7"/>'],
  zoom: ['#2d8cff', '<rect x="2.5" y="7" width="13" height="10" rx="2"/><path d="M15.5 11l6-3.5v9l-6-3.5"/>'], scan: ['#fc7400', IC.scan], folder: ['#e8a400', '<path d="M3 6h7l2 2h9v11H3z"/>'], usb: ['#5f6368', '<path d="M9 2h6v6H9zM7 8h10v8a5 5 0 0 1-10 0z"/><path d="M10.5 4.5h.01M13.5 4.5h.01"/>'],
  print: ['#fc7400', IC.printer], bank: ['#0b6e4f', '<path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>'], gov: ['#3c4a8a', '<path d="M12 3l9 5H3zM5 10v7M9.5 10v7M14.5 10v7M19 10v7M3 20h18"/>'], shop: ['#c2185b', '<path d="M5 8h14l-1.5 12h-11z"/><path d="M9 8a3 3 0 0 1 6 0"/>'], app: ['#fc7400', '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'],
};
const svg = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${IC[k]}</svg>`;

export function mountKioskScreen(scr, opts) {
  const { call, platform = 'preview', toast = () => {}, logo = '', tz = 'America/Toronto' } = opts;
  let cfg = null, who = { login: '', fname: '', password: '' }, ses = null, timer = null, clock = null, buyCtx = null;
  const speed = opts.speed || 5;

  scr.classList.add('ks-screen');
  scr.addEventListener('mousemove', e => {
    const r = scr.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    scr.style.setProperty('--mx', (x * 100).toFixed(1) + '%'); scr.style.setProperty('--my', (y * 100).toFixed(1) + '%');
    scr.style.setProperty('--dx', (x - .5).toFixed(3)); scr.style.setProperty('--dy', (y - .5).toFixed(3));
  });
  scr.addEventListener('mouseleave', () => { scr.style.setProperty('--dx', 0); scr.style.setProperty('--dy', 0); });
  scr.addEventListener('mousedown', e => {
    const r = scr.getBoundingClientRect(); const d = document.createElement('div'); d.className = 'ks-ripple';
    d.style.left = (e.clientX - r.left) + 'px'; d.style.top = (e.clientY - r.top) + 'px'; scr.appendChild(d); setTimeout(() => d.remove(), 800);
  });
  // hidden admin entry: Ctrl + Shift + Alt + A
  window.addEventListener('keydown', e => { if (e.ctrlKey && e.shiftKey && e.altKey && (e.key === 'a' || e.key === 'A')) adminPrompt(); });

  const credit = () => cfg?.settings?.credit_name || 'קרעדיט';
  const cur = () => cfg?.store?.currency || '$';
  const scene = inner => `<div class="ks-bg"></div><div class="ks-grid"></div><div class="ks-glow"></div><div class="ks-ring"></div>
    ${ITEMS.map(([k, x, y, size, depth, rot, orange], i) => `<div class="ks-it ${orange ? 'or' : ''}" style="left:${x}%;top:${y}%;--s:${size}px;--d:${depth};--r:${rot}deg;animation-delay:-${i * 1.3}s"><div class="ks-tile">${svg(k)}</div></div>`).join('')}
    <svg class="ks-arrow" viewBox="0 0 24 24"><path d="M4 2.5l6.8 18 2.6-7.6L21 10.3z" fill="#fc7400" stroke="#fff" stroke-width="1" stroke-linejoin="round"/></svg>
    <div class="ks-top"><div class="ks-time" id="kt"></div><div class="ks-date" id="kd"></div></div>
    <div class="ks-center">${inner}</div>
    <div class="ks-foot">${cfg ? `${LRI(esc(cfg.kiosk.name))} · ${LRI(cr(cfg.kiosk.price_per_min))} ${esc(credit())} א מינוט` : ''}${cfg?.offline ? ' · <b>אן אינטערנעט</b>' : ''}</div>
    ${cfg?.monitor_notice ? `<div class="ks-monitor" title="כשרות"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l7 4v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V7z"/></svg>${esc(cfg.monitor_notice)}</div>` : ''}
    ${(cfg?.settings?.store_phone || cfg?.settings?.support_email) ? `<div class="ks-support">דארפסט הילף? ${cfg.settings.store_phone ? `<b class="ltr">${esc(cfg.settings.store_phone)}</b>` : ''}${cfg.settings.store_phone && cfg.settings.support_email ? ' · ' : ''}${cfg.settings.support_email ? `<b class="ltr">${esc(cfg.settings.support_email)}</b>` : ''}</div>` : ''}`;
  const tick = () => {
    const t = scr.querySelector('#kt'), d = scr.querySelector('#kd'); if (!t) return;
    const n = new Date();
    t.textContent = n.toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true });
    d.textContent = n.toLocaleDateString('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' });
  };
  clock = setInterval(tick, 1000);
  const show = html => { scr.innerHTML = scene(html); tick(); };
  const hint = () => cfg.settings.login_with === 'email' ? 'אימעיל' : cfg.settings.login_with === 'phone' ? 'טעלעפאן' : 'טעלעפאן אדער אימעיל';
  const stop = () => { clearInterval(timer); timer = null; };

  // ---------- login ----------
  async function lock(msg = '', step = 1) {
    stop(); ses = null; buyCtx = null;
    cfg = await call('config');
    const st = cfg.settings;
    let card;
    if (!cfg.open) card = `<div class="ks-card ks-step"><img class="ks-logo" src="${logo}" alt="Right Click Kiosk"><div class="ks-title">${esc(st.title)}</div><div class="ks-note">${esc(st.inactive_message)}</div></div>`;
    else if (step === 1) card = `<form class="ks-card ks-step" id="s1"><img class="ks-logo" src="${logo}" alt="Right Click Kiosk"><div class="ks-title">${esc(st.title)}</div><div class="ks-sub">שרייב אריין דיין ${hint()}</div>
        <input class="ks-in ltr" id="lg" autocomplete="off" placeholder="${hint()}" value="${esc(who.login)}">${msg ? `<div class="ks-err">${esc(msg)}</div>` : ''}
        <button class="ks-btn">ווייטער ←</button>${cfg.kiosk.allow_register ? `<a class="ks-link" id="reg">נייער קונה? רעדזשיסטריר זיך דא</a>` : ''}</form>`;
    else card = `<form class="ks-card ks-step" id="s2"><div class="ks-avatar big">${esc((who.fname || '?').slice(0, 1))}</div><div class="ks-title">שלום, ${esc(who.fname)}!</div><div class="ks-sub ltr">${esc(who.login)}</div>
        <input class="ks-in" id="pw" type="password" placeholder="פּאַסוואָרט">${msg ? `<div class="ks-err">${esc(msg)}</div>` : ''}
        <button class="ks-btn">אריינלאגן ←</button><a class="ks-link" id="forgot">פארגעסן דעם פּאַסוואָרט?</a><a class="ks-link" id="back">→ נישט דו? צוריק</a></form>`;
    show(card);
    const f1 = scr.querySelector('#s1'), f2 = scr.querySelector('#s2');
    if (f1) { const i = f1.querySelector('#lg'); i.focus(); f1.onsubmit = async e => { e.preventDefault(); const v = i.value.trim(); if (!v) return lock('שרייב אריין דיין ' + hint()); try { const r = await call('identify', { login: v }); who = { login: v, fname: r.fname }; if (r.can_set_password) return firstPassword(); if (r.needs_password) return lock('שלום ' + r.fname + '! דו האסט נאך נישט קיין פּאַסוואָרט אין דער נייער סיסטעם. ביטע גיי צום אפיס.', 1); lock('', 2); } catch (er) { who.login = v; lock(er.message, 1); } }; }
    if (f2) {
      const i = f2.querySelector('#pw'); i.focus();
      f2.onsubmit = async e => { e.preventDefault(); who.password = i.value; await doLogin(); };
      f2.querySelector('#back').onclick = () => { who = { login: '', fname: '', password: '' }; lock(); };
      f2.querySelector('#forgot').onclick = () => forgotFlow();
    }
    const rg = scr.querySelector('#reg'); if (rg) rg.onclick = register;
  }
  async function doLogin() {
    let r;
    try { r = await call('login', { login: who.login, password: who.password, confirm_multi: !!who.multi }); } catch (er) { return lock(er.message, 2); }
    if (r.multi_confirm) return multiAsk(r);
    if (r.buy_only) return store({ buy_token: r.buy_token, client: r.client, reason: 'cash' });
    if (r.need_credit) return store({ buy_token: r.buy_token, client: r.client, reason: 'need' });
    if (r.choose_filter) return chooseFilter(r);
    started(r);
  }
  // the account is already logged in on another computer: warn, then let him in
  function multiAsk(r) {
    const list = r.others.map(n => `<b>${esc(n)}</b>`).join(', ');
    show(`<div class="ks-card ks-step ks-ask"><div class="ks-avatar">💻</div><div class="ks-title">דו ביסט שוין אריינגעלאגט</div>
      <div class="ks-sub">דיין אקאונט איז יעצט אריינגעלאגט אויף ${list}.<br><br>מען קען יא זיין אויף עטלעכע קאמפיוטערס אויף איין מאל, אבער <b>יעדער קאמפיוטער רעכנט באזונדער</b>.
      אויב דו לאגסט זיך דא אריין, וועט דיין צייט גיין <b>${r.count} מאל אזוי שנעל (\u2066×${r.count}\u2069)</b>.</div>
      <div class="ks-row"><button class="ks-btn" data-y>יא, לאג מיך אריין דא אויך</button><button class="ks-btn ghost" data-n>ניין, צוריק</button></div></div>`);
    scr.querySelector('[data-y]').onclick = () => { who.multi = true; doLogin(); };
    scr.querySelector('[data-n]').onclick = () => { who = { login: '', fname: '', password: '' }; lock(); };
  }
  function multiBadge(d) {
    if (!d || !(d.computers > 1)) return '';
    return `<div class="ks-multi" title="${esc((d.other_computers || []).join(', '))}">💻 אריינגעלאגט אויף ${d.computers} קאמפיוטערס · די צייט גייט \u2066×${d.computers}\u2069</div>`;
  }
  function started(r) {
    who = { login: '', fname: '', password: '' };
    ses = r;
    if (platform === 'windows') { call('session-started', r); return; }
    desktop();
  }

  function firstPassword(msg = '') {
    show(`<form class="ks-card ks-step" id="fp"><div class="ks-avatar big">${esc((who.fname || '?').slice(0, 1))}</div><div class="ks-title">שלום, ${esc(who.fname)}!</div><div class="ks-sub">מאך דיר א פּאַסוואָרט פאר דער נייער סיסטעם</div>
      <input class="ks-in" id="p1" type="password" placeholder="נייער פּאַסוואָרט"><input class="ks-in" id="p2" type="password" placeholder="נאכאמאל">${msg ? `<div class="ks-err">${esc(msg)}</div>` : ''}<button class="ks-btn">ווייטער ←</button><a class="ks-link" id="back">→ צוריק</a></form>`);
    const f = scr.querySelector('#fp'); f.querySelector('#p1').focus();
    f.querySelector('#back').onclick = () => { who = { login: '', fname: '', password: '' }; lock(); };
    f.onsubmit = async e => { e.preventDefault(); const a = f.querySelector('#p1').value, b = f.querySelector('#p2').value; if (a !== b) return firstPassword('די צוויי זענען נישט די זעלבע'); try { await call('set-password', { login: who.login, password: a }); who.password = a; await doLogin(); } catch (er) { firstPassword(er.message); } };
  }

  // ---------- filter choice (once) ----------
  function chooseFilter(r) {
    show(`<div class="ks-card ks-step wide"><div class="ks-title">קלייב אויס דיין פילטער</div><div class="ks-sub">דאס קלייבט מען נאר איין מאל. שפעטער טוישט מען עס נאר דורך׳ן אפיס.</div>
      <div class="ks-opts">${r.choose_filter.map(f => `<button class="ks-opt" data-f="${f.id}"><b>${esc(f.name)}</b><span>${esc(f.description || '')}</span></button>`).join('')}</div></div>`);
    scr.querySelectorAll('[data-f]').forEach(b => b.onclick = async () => {
      try { const x = await call('set-filter', { session_id: r.session_id, level_id: +b.dataset.f }); r.filter = x.filter; r.choose_filter = null; started(r); }
      catch (e) { toast(e.message, true); }
    });
  }

  // ---------- forgot password ----------
  async function forgotFlow(login = who.login || '') {
    let methods = null, fname = '';
    if (login) { try { const r = await call('reset-options', { login }); methods = r.methods; fname = r.fname || ''; } catch {} }
    if (!methods) {
      show(`<form class="ks-card ks-step" id="fg"><div class="ks-avatar">🔑</div><div class="ks-title">פארגעסן דעם פּאַסוואָרט</div><div class="ks-sub">שרייב דיין ${hint()}</div>
        <input class="ks-in ltr" id="fl" placeholder="${hint()}" value="${esc(login)}"><button class="ks-btn">ווייטער ←</button><a class="ks-link" id="fb">→ צוריק</a></form>`);
      scr.querySelector('#fl').focus();
      scr.querySelector('#fb').onclick = () => lock('', 2);
      scr.querySelector('#fg').onsubmit = e => { e.preventDefault(); forgotFlow(scr.querySelector('#fl').value.trim()); };
      return;
    }
    if (!methods.length) return lock('מיר האבן נישט געפונען דעם אקאונט. פרוביר נאכאמאל אדער רוף אן דעם אפיס.', 2);
    const lbl = { email: m => `📧 שיק א קאָד צו ${m.to}`, sms: m => `📱 שיק א קאָד צו ${m.to}`, card: () => '💳 די לעצטע 4 ציפערן פון מיין קארטל', office: () => '☎️ רוף אן דעם אפיס' };
    show(`<div class="ks-card ks-step"><div class="ks-avatar">🔑</div><div class="ks-title">${fname ? 'שלום ' + esc(fname) + '!' : 'איבערמאכן דעם פּאַסוואָרט'}</div><div class="ks-sub">וויאזוי ווילסטו עס איבערמאכן?</div>
      <div class="ks-opts">${methods.map(m => `<button class="ks-opt" data-m="${m.k}"><b>${lbl[m.k](m)}</b></button>`).join('')}</div><a class="ks-link" id="fb">→ צוריק</a></div>`);
    scr.querySelector('#fb').onclick = () => lock('', 2);
    scr.querySelectorAll('[data-m]').forEach(b => b.onclick = () => forgotMethod(login, b.dataset.m));
  }
  async function forgotMethod(login, method) {
    if (method === 'office') return show(`<div class="ks-card ks-step"><div class="ks-avatar">☎️</div><div class="ks-title">רוף אן דעם אפיס</div><div class="ks-sub">דער אפיס וועט דיר העלפן איבערמאכן דעם פּאַסוואָרט.</div><a class="ks-link" id="fb">→ צוריק צום לאגין</a></div>`), scr.querySelector('#fb').onclick = () => lock('', 2);
    let token = null, sent = false, to = null;
    try { const r = await call('reset-send', { login, method }); token = r.token; sent = r.sent; to = r.to; } catch (e) { return lock(e.message, 2); }
    if ((method === 'email' || method === 'sms') && !sent) return show(`<div class="ks-card ks-step"><div class="ks-avatar">☎️</div><div class="ks-title">נאך נישט גרייט</div><div class="ks-sub">מיר קענען נאך נישט שיקן א קאָד. ביטע רוף אן דעם אפיס.</div><a class="ks-link" id="fb">→ צוריק</a></div>`), scr.querySelector('#fb').onclick = () => lock('', 2);
    const isCard = method === 'card';
    show(`<form class="ks-card ks-step" id="fc"><div class="ks-avatar">${isCard ? '💳' : '📩'}</div><div class="ks-title">${isCard ? 'די לעצטע 4 ציפערן' : 'שרייב דעם קאָד'}</div>
      <div class="ks-sub">${isCard ? 'די לעצטע 4 ציפערן פון דיין קארטל אויף פייל' : 'מיר האבן געשיקט א קאָד צו ' + esc(to || '')}</div>
      <input class="ks-in ltr" id="cd" inputmode="numeric" placeholder="${isCard ? '4 ציפערן' : 'קאָד'}">
      <input class="ks-in" id="np1" type="password" placeholder="נייער פּאַסוואָרט"><input class="ks-in" id="np2" type="password" placeholder="נאכאמאל">
      <div id="fm"></div><button class="ks-btn">איבערמאכן ←</button><a class="ks-link" id="fb">→ צוריק</a></form>`);
    scr.querySelector('#cd').focus();
    scr.querySelector('#fb').onclick = () => lock('', 2);
    scr.querySelector('#fc').onsubmit = async e => {
      e.preventDefault();
      const code = scr.querySelector('#cd').value.trim(), p1 = scr.querySelector('#np1').value, p2 = scr.querySelector('#np2').value;
      if (p1 !== p2) return scr.querySelector('#fm').innerHTML = '<div class="ks-err">די צוויי פּאַסוואָרטן זענען נישט די זעלבע</div>';
      try {
        await call('reset-complete', { token, [isCard ? 'last4' : 'code']: code, password: p1 });
        who = { login, fname: '', password: p1 };
        lock('דער פּאַסוואָרט איז איבערגעמאכט! לאג זיך יעצט אריין.', 2);
      } catch (er) { scr.querySelector('#fm').innerHTML = `<div class="ks-err">${esc(er.message)}</div>`; }
    };
  }

  // ---------- a logged-in customer edits their own details ----------
  async function profileScreen() {
    let data; try { data = await call('profile', { session_id: ses.session_id, get: true }); } catch (e) { return home(ses); }
    const p = data.profile, canEdit = data.can_edit, L = { fname: 'ערשטער נאמען', lname: 'לעצטער נאמען', phone: 'טעלעפאן', email: 'אימעיל', address: 'אדרעס', city: 'שטאט', state: 'פראווינץ', zip: 'פּאָסט־קאָד' };
    const fields = ['fname', 'lname', 'phone', 'email', 'address', 'city', 'state', 'zip'];
    show(`<div class="ks-card ks-step wide ks-profile"><div class="ks-title">מיינע פרטים</div>
      ${canEdit ? `<div class="ks-two">${fields.map(k => `<input class="ks-in${k === 'phone' || k === 'email' ? ' ltr' : ''}" data-p="${k}" placeholder="${L[k]}" value="${esc(p[k] || '')}">`).join('')}</div>
      <div class="ks-sub" style="margin-top:4px">קארטל אויף פייל: ${p.card_last4 ? `${esc(p.card_brand || 'קארטל')} •••• ${esc(p.card_last4)}` : 'נישטא – צו צולייגן, רעד מיט׳ן אפיס'}</div>
      <input class="ks-in" id="pwn" type="password" placeholder="נייער פּאַסוואָרט (לאז ליידיג אויב נישט)">` : '<div class="ks-sub">צו טוישן דיינע פרטים, רעד מיט׳ן אפיס.</div>'}
      ${data.filter_levels ? `<div class="ks-flt"><div class="ks-sub">דיין פילטער־לעוועל:</div><div class="ks-opts">${data.filter_levels.map(f => `<button class="ks-opt sm ${p.filter_level_id === f.id ? 'on' : ''}" data-f="${f.id}"><b>${esc(f.name)}</b>${f.description ? `<span>${esc(f.description)}</span>` : ''}</button>`).join('')}</div></div>` : ''}
      <div id="pm"></div><div class="ks-row">${canEdit ? '<button class="ks-btn" id="psave">היט אפ</button>' : ''}<button class="ks-btn ghost" id="pback">צוריק</button></div></div>`);
    scr.querySelector('#pback').onclick = () => home(ses);
    scr.querySelectorAll('[data-f]').forEach(b => b.onclick = async () => {
      try { const x = await call('set-filter', { session_id: ses.session_id, level_id: +b.dataset.f }); ses.filter = x.filter; toast('דער פילטער איז געטוישט'); profileScreen(); } catch (e) { toast(e.message, true); }
    });
    const sv = scr.querySelector('#psave');
    if (sv) sv.onclick = async () => {
      const body = { session_id: ses.session_id };
      scr.querySelectorAll('[data-p]').forEach(i => body[i.dataset.p] = i.value.trim());
      const np = scr.querySelector('#pwn').value; if (np) body.password = np;
      try { const r = await call('profile', body); ses.client = { ...ses.client, name: `${r.profile.fname} ${r.profile.lname}`.trim() }; toast('געהיטן'); home(ses); } catch (e) { scr.querySelector('#pm').innerHTML = `<div class="ks-err">${esc(e.message)}</div>`; }
    };
  }

  // ---------- register ----------
  function register() {
    const st = cfg.settings, L = { fname: 'ערשטער נאמען', lname: 'לעצטער נאמען', phone: 'טעלעפאן', email: 'אימעיל', address: 'אדרעס', city: 'שטאט' };
    show(`<div class="ks-card ks-step wide"><div class="ks-title">נייער קונה</div>
      <div class="ks-two">${st.register_shown.map(k => `<input class="ks-in" data-r="${k}" placeholder="${L[k]}${st.register_required.includes(k) ? ' *' : ''}">`).join('')}<input class="ks-in" type="password" data-r="password" placeholder="פּאַסוואָרט *"></div>
      <div id="rm"></div><button class="ks-btn" id="rs">רעדזשיסטרירן ←</button><a class="ks-link" id="rb">→ צוריק</a></div>`);
    scr.querySelector('#rb').onclick = () => lock();
    scr.querySelector('#rs').onclick = async () => {
      const b = {}; scr.querySelectorAll('[data-r]').forEach(i => b[i.dataset.r] = i.value);
      try {
        const r = await call('register', b);
        who = { login: b.phone || b.email, fname: b.fname, password: b.password };
        if (r.buy_token && cfg.store?.enabled) store({ buy_token: r.buy_token, client: r.client, reason: 'new' });
        else { lock('', 2); toast('רעדזשיסטרירט! קויף קרעדיט ביים אפיס.'); }
      } catch (e) { scr.querySelector('#rm').innerHTML = `<div class="ks-err">${esc(e.message)}</div>`; }
    };
  }

  // ---------- store ----------
  function store(ctx) {
    buyCtx = ctx;
    const ppm = cfg.kiosk.price_per_min || 1, tax = +cfg.store?.tax_percent || 0;
    const head = ctx.reason === 'new' ? `ברוך הבא, ${esc(ctx.client?.name || '')}! קלייב א פעקעדזש צו אנהייבן` : ctx.reason === 'cash' ? `💵 קעש מאשין – ${esc((ctx.client?.name || '').split(' ')[0])}, וואס ווילסטו קויפן?` : ctx.reason === 'need' ? `${esc(ctx.client?.name || '')}, דו האסט נישט גענוג ${esc(credit())}. קלייב א פעקעדזש` : 'קויף נאך';
    const cashHint = (ctx.reason === 'need' || ctx.reason === 'cash') && cfg.settings?.cash_hint ? `<div class="ks-cashhint">💵 ${esc(cfg.settings.cash_hint)}</div>` : '';
    const cp = cfg.credit_packages || [], sp = cfg.subscription_packages || [];
    const tab = scr.dataset.tab || (cp.length ? 'credit' : 'sub');
    const creditCards = cp.map(p => `<button class="ks-pk ${p.featured ? 'ft' : ''}" data-k="credit" data-id="${p.id}">${p.featured ? `<i>${esc(p.featured_text || 'מערסטע פּאָפּולער')}</i>` : ''}<b>${esc(p.name)}</b>
        <span class="ks-pr">${money(p.price, cur())}</span><span>${cr(p.credits)} ${esc(credit())} · בערך ${mins(p.credits / ppm)}</span>${p.description ? `<small>${esc(p.description)}</small>` : ''}</button>`).join('');
    const subCards = sp.map(p => `<button class="ks-pk ${p.featured ? 'ft' : ''}" data-k="subscription" data-id="${p.id}">${p.featured ? '<i>מערסטע פּאָפּולער</i>' : ''}<b>${esc(p.name)}</b>
        <span class="ks-pr">${LRI(money(p.price, cur()))} <em>א ${p.duration_type === 'day' ? (p.duration > 1 ? p.duration + ' טעג' : 'טאג') : (p.duration > 1 ? p.duration + ' חדשים' : 'חודש')}</em></span>
        <span>⏱ ${p.minutes === null ? 'אן שיעור צייט' : mins(p.minutes)}${p.daily_limit_min ? ' · ביז ' + mins(p.daily_limit_min) + ' א טאג' : ''}</span>
        ${p.bw_prints || p.color_prints ? `<span>🖨 ${p.bw_prints || 0} שווארץ־ווייס · ${p.color_prints || 0} קאליר</span>` : ''}${p.description ? `<small>${esc(p.description)}</small>` : ''}</button>`).join('');
    show(`<div class="ks-store ks-step"><div class="ks-title">${head}</div>
      <div class="ks-tabs">${cp.length ? `<a data-t="credit" class="${tab === 'credit' ? 'on' : ''}">⏱ צייט און פּרינטס</a>` : ''}${sp.length ? `<a data-t="sub" class="${tab === 'sub' ? 'on' : ''}">⭐ סובסקריפּשאנס</a>` : ''}</div>
      <div class="ks-pks">${tab === 'credit' ? creditCards : subCards}</div>
      <div class="ks-sub">פּרינטס: ${(cfg.printers || []).map(p => `${esc(p.name)} – ${cr(p.bw_price)} ש/װ${p.has_color ? ', ' + cr(p.color_price) + ' קאליר' : ''}`).join(' · ') || '—'} ${esc(credit())} א בלאט${tax ? ` · פּרייזן אן טעקס (${tax}%)` : ''}</div>
      ${cashHint}<a class="ks-link" id="sb">${ctx.reason === 'session' ? '→ צוריק' : ctx.reason === 'cash' ? '→ פארטיג / ארויסלאגן' : '→ צוריק צום לאגין'}</a></div>`);
    scr.querySelectorAll('.ks-tabs a').forEach(a => a.onclick = () => { scr.dataset.tab = a.dataset.t; store(ctx); });
    scr.querySelector('#sb').onclick = () => { scr.dataset.tab = ''; if (ctx.reason === 'session') { if (platform === 'windows') call('store-closed'); else desktop(); } else { who = { login: '', fname: '', password: '' }; lock(); } };
    scr.querySelectorAll('[data-id]').forEach(b => b.onclick = () => checkout(b.dataset.k, +b.dataset.id));
  }
  function checkout(kind, id) {
    const p = (kind === 'subscription' ? cfg.subscription_packages : cfg.credit_packages).find(x => x.id === id);
    const tax = +cfg.store?.tax_percent || 0, price = +p.price, total = price * (1 + tax / 100);
    const ov = document.createElement('div'); ov.className = 'ks-over';
    ov.innerHTML = `<div class="ks-card ks-step ks-ask"><div class="ks-avatar">💳</div><div class="ks-title">${esc(p.name)}</div>
      <div class="ks-sum"><span>פּרייז</span><b>${money(price, cur())}</b>${tax ? `<span>טעקס</span><b>${money(total - price, cur())}</b>` : ''}<span>סך הכל</span><b class="t">${money(total, cur())}</b></div>
      ${kind === 'subscription' && p.auto_renew_price ? `<label class="ks-chk"><input type="checkbox" id="ar"> באנייען אויטאמאטיש (${money(p.auto_renew_price, cur())})</label>` : ''}
      <div id="pm"></div><div class="ks-row"><button class="ks-btn" data-y>צאל מיט קרעדיט קארטל</button><button class="ks-btn ghost" data-n>צוריק</button></div>
      <div class="ks-sub">אדער צאל ביים אפיס מיט קעש.</div></div>`;
    scr.appendChild(ov);
    ov.querySelector('[data-n]').onclick = () => ov.remove();
    ov.querySelector('[data-y]').onclick = async () => {
      const btn = ov.querySelector('[data-y]'); btn.disabled = true; btn.textContent = 'ווארט...';
      try {
        const body = { kind, package_id: id, auto_renew: !!ov.querySelector('#ar')?.checked };
        if (buyCtx.buy_token) body.buy_token = buyCtx.buy_token; else body.session_id = ses?.session_id;
        const resp = await call('buy', body);
        const rc = resp && resp.receipt;
        const cont = async () => {
          ov.remove(); scr.dataset.tab = '';
          if (buyCtx.reason === 'session') { if (platform === 'windows') call('store-closed'); else { ses = { ...ses, ...(await call('status', { session_id: ses.session_id })) }; desktop(); } }
          else if (who.password) doLogin(); else { lock('', 2); }
        };
        ov.querySelector('.ks-card').innerHTML = `<div class="ks-avatar big">✓</div><div class="ks-title">געקויפט!</div><div class="ks-sub">${esc(p.name)} איז צוגעלייגט צו דיין אקאונט.</div>
          ${rc ? `<div class="ks-receipt"><div class="row"><span>קבלה נומער</span><b class="ltr">${esc(rc.number)}</b></div><div class="row"><span>סך הכל</span><b>${money(rc.total, cur())}</b></div>${rc.emailed ? '<div class="ks-sub" style="margin-top:6px">📧 א קבלה איז געשיקט צו דיין אימעיל</div>' : ''}</div>` : ''}
          <button class="ks-btn" data-cont style="margin-top:14px">ווייטער ←</button>`;
        ov.querySelector('[data-cont]').onclick = cont;
        setTimeout(() => { if (document.body.contains(ov)) cont(); }, 8000);
      } catch (e) { btn.disabled = false; btn.textContent = 'צאל מיט קרעדיט קארטל'; ov.querySelector('#pm').innerHTML = `<div class="ks-err">${esc(e.message)}</div>`; }
    };
  }

  // ---------- the customer's home screen: apps by group ----------
  function homeHtml(d) {
    const h = cfg.home || { tabs: [], apps: [] };
    const groups = [...h.tabs.map(t => ({ ...t, apps: h.apps.filter(a => a.tab_id === t.id) })), { id: 0, name: 'נאך', apps: h.apps.filter(a => !h.tabs.some(t => t.id === a.tab_id)) }].filter(g => g.apps.length);
    const left = d.unlimited ? 'אן שיעור' : mins(d.minutes_left);
    return `<div class="ks-home"><img class="ks-wm" src="${logo}" alt="">${multiBadge(d)}
      <div class="ks-hhead"><div><div class="ks-hi">שלום, ${esc((d.client.name || '').split(' ')[0])} 👋</div><div class="ks-sub">וואס ווילסטו היינט טון?</div></div>
        <div class="ks-hstat"><div><span>${esc(credit())}</span><b>${cr(d.client.credits)}</b></div><div class="${d.warn ? 'warn' : ''}"><span>נאך צייט</span><b>${left}</b></div>${d.subscription ? `<div><span>${esc(d.subscription.name)}</span><b>${d.subscription.bw_left} ש/װ · ${d.subscription.color_left} קאליר</b></div>` : ''}
        ${cfg.store?.enabled ? '<button class="ks-mini" data-x="buy">🛒 קויפן נאך</button>' : ''}${cfg.settings?.chat_enabled ? '<button class="ks-mini" data-x="chat">💬 טשעט / הילף</button>' : ''}${cfg.settings?.self_edit_profile || cfg.settings?.filter_change_mode === 'anytime' ? '<button class="ks-mini" data-x="me">⚙️ מיינע פרטים</button>' : ''}<button class="ks-mini red" data-x="out">ארויסלאגן</button></div></div>
      ${groups.map(g => `<div class="ks-grp"><div class="ks-gt">${esc(g.name)}</div><div class="ks-apps">${g.apps.map(a => { const [col, path] = APPI[a.icon] || APPI.app; return `<button class="ks-appt" data-app="${a.id}" style="--c:${col}"><span class="ks-ai"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${path}</svg></span>${esc(a.name)}</button>`; }).join('')}</div></div>`).join('')}
      ${d.warn ? `<div class="ks-toast">דיין צייט גייט באלד אויס. <a data-x="buy" style="color:#fff;text-decoration:underline;cursor:pointer">קויף נאך</a></div>` : ''}</div>`;
  }
  function bindHome(root, d) {
    root.querySelectorAll('[data-x=out]').forEach(b => b.onclick = confirmLogout);
    root.querySelectorAll('[data-x=buy]').forEach(b => b.onclick = () => { stop(); store({ reason: 'session', client: d.client }); });
    root.querySelectorAll('[data-x=me]').forEach(b => b.onclick = () => { stop(); profileScreen(); });
    root.querySelectorAll('[data-x=chat]').forEach(b => b.onclick = () => { stop(); chatScreen(); });
    root.querySelectorAll('[data-app]').forEach(b => b.onclick = () => {
      const a = (cfg.home?.apps || []).find(x => x.id === +b.dataset.app);
      if (platform === 'windows') call('launch', a); else toast('אויף א קאמפיוטער עפנט זיך יעצט: ' + a.name);
    });
  }
  function home(d) {
    ses = { ...ses, ...d };
    show(homeHtml(ses)); bindHome(scr, ses);
  }
  function desktop() {
    // preview: home screen + the minute counter (on Windows the program counts and calls home() itself)
    const paint = d => { scr.innerHTML = `<div class="ks-bar"><div class="ks-chip">👤 ${esc(d.client.name)}</div><div class="ks-chip">⏱ ${mins(d.session_minutes || 0)} דא</div><span style="flex:1"></span><button class="ks-mini" id="pr">🖨 דרוקן (פארויסקוק)</button></div>` + homeHtml(d); bindHome(scr, d); scr.querySelector('#pr').onclick = () => opts.onPrint && opts.onPrint(ses, d2 => { ses = { ...ses, ...d2 }; paint(ses); }); };
    paint(ses);
    stop();
    timer = setInterval(async () => {
      try { const d = await call('tick', { session_id: ses.session_id }); if (d.ended) return ended(d.reason); ses = { ...ses, ...d }; paint(ses); } catch (e) { stop(); toast(e.message, true); }
    }, speed * 1000);
  }

  // ---------- logout: one warning, then a cleanup screen that stays long enough to read ----------
  function confirmLogout() {
    const st = cfg.settings;
    const go = async () => { stop(); try { await call('logout', { session_id: ses?.session_id }); } catch {} ended('user'); };
    if (st.logout_mode === 'none') return go();
    const ov = document.createElement('div'); ov.className = 'ks-over';
    ov.innerHTML = `<div class="ks-card ks-step ks-ask"><div class="ks-avatar">⚠️</div><div class="ks-title">ארויסלאגן?</div>
      <div class="ks-sub">${esc(st.logout_warning_text)}<br><br>דאס קען מען נישט צוריקברענגען.</div>
      <div class="ks-row"><button class="ks-btn red" data-y>יא, מעק אויס און לאג מיך ארויס</button><button class="ks-btn ghost" data-n>ניין, איך בלייב</button></div></div>`;
    scr.appendChild(ov);
    ov.querySelector('[data-n]').onclick = () => { ov.remove(); if (platform === 'windows') call('logout-cancelled'); };
    ov.querySelector('[data-y]').onclick = () => { ov.remove(); go(); };
  }
  function ended(reason) {
    stop(); const st = cfg.settings;
    const steps = [st.cleanup_browsers && 'לאגט ארויס פון אלע אקאונטס', st.cleanup_browsers && 'מעקט אויס בראוזער היסטאריע און פּאַסוואָרטן', st.cleanup_files && 'מעקט אויס אלע פיילס', st.cleanup_clipboard && 'מעקט אויס וואס איז קאפּירט', st.cleanup_print_queue && 'מעקט אויס פּרינטס וואס ווארטן'].filter(Boolean);
    const title = reason === 'no_credit' ? 'דער קרעדיט איז אויס' : reason === 'time_limit' ? 'די צייט איז אויס' : reason === 'idle' ? 'ארויסגעלאגט ווייל קיינער האט נישט גענוצט' : reason === 'admin' ? 'ארויסגעלאגט פון אפיס' : 'דו ביסט ארויסגעלאגט';
    const per = 900, hold = 6000;
    show(`<div class="ks-card ks-step"><div class="ks-avatar">✨</div><div class="ks-title">${title}</div>${cfg.kiosk.cleanup ? `<div class="ks-sub">מיר מאכן ריין דעם קאמפיוטער פאר׳ן נעקסטן...</div><div class="ks-steps">${steps.map((s, i) => `<div class="ks-s" style="animation-delay:${0.5 + i * per / 1000}s"><span>✓</span>${s}</div>`).join('')}</div>` : ''}<div class="ks-sub" style="opacity:0;animation:ks-done .5s ${0.5 + steps.length * per / 1000}s forwards">א דאנק, און קום נאכאמאל!</div><div class="ks-prog"><div style="animation-duration:${(steps.length * per + hold) / 1000}s"></div></div></div>`);
    setTimeout(() => { if (scr.isConnected) lock(); }, steps.length * per + hold);
  }

  function message(text, seconds = 8) {
    const ov = document.createElement('div'); ov.className = 'ks-over';
    ov.innerHTML = `<div class="ks-card ks-step ks-ask"><div class="ks-avatar">💬</div><div class="ks-sub" style="font-size:16px">${esc(text)}</div><button class="ks-btn ghost">גוט</button></div>`;
    scr.appendChild(ov); ov.querySelector('button').onclick = () => ov.remove(); setTimeout(() => ov.remove(), seconds * 1000);
  }

  function adminPrompt() {
    if (scr.querySelector('.ks-admin')) return;
    const ov = document.createElement('div'); ov.className = 'ks-over ks-admin';
    ov.innerHTML = `<form class="ks-card ks-step ks-ask"><div class="ks-avatar">🔑</div><div class="ks-title">אדמין</div><input class="ks-in ltr" type="password" id="ac" inputmode="numeric" placeholder="עמערדזשענסי קאָד">
      <div class="ks-row"><button class="ks-btn" data-a="unlock" type="button">אויפשליסן (ביז ריסטארט)</button><button class="ks-btn ghost" data-a="updates" type="button">אפדעיטס יעצט</button><button class="ks-btn ghost" data-a="restart" type="button">ריסטארטן</button><button class="ks-btn red" data-a="uninstall" type="button">אראפנעמען די סיסטעם</button><button class="ks-btn ghost" data-a="x" type="button">צוריק</button></div><div id="am"></div></form>`;
    scr.appendChild(ov); ov.querySelector('#ac').focus();
    ov.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
      if (b.dataset.a === 'x') return ov.remove();
      if (b.dataset.a === 'uninstall' && !ov.dataset.sure) { ov.dataset.sure = 1; b.textContent = 'דריק נאכאמאל צו באשטעטיגן'; return; }
      try { await call('admin', { action: b.dataset.a, code: ov.querySelector('#ac').value }); ov.remove(); }
      catch (e) { ov.querySelector('#am').innerHTML = `<div class="ks-err">${esc(e.message)}</div>`; }
    });
  }

  // ---------- chat (shared room + private office thread) + support ----------
  let chatTimer = null;
  function stopChat() { clearInterval(chatTimer); chatTimer = null; }
  function chatScreen(tab = cfg.settings?.chat_room_enabled ? 'room' : 'support') {
    stopChat();
    const roomOn = cfg.settings?.chat_room_enabled, supOn = cfg.settings?.chat_enabled;
    show(`<div class="ks-card ks-step wide ks-chat"><div class="ks-title">💬 ${tab === 'room' ? 'טשעט־צימער' : 'רעד מיט׳ן אפיס'}</div>
      <div class="ks-tabs">${roomOn ? `<a data-ct="room" class="${tab === 'room' ? 'on' : ''}">👥 אלע קונים</a>` : ''}${supOn ? `<a data-ct="support" class="${tab === 'support' ? 'on' : ''}">🏢 דער אפיס</a>` : ''}</div>
      <div class="ks-msgs" id="msgs"><div class="ks-sub">לאדט…</div></div>
      ${tab === 'support' && cfg.settings?.support_access_enabled ? `<button class="ks-link" id="askacc">🖥 בעט דעם אפיס זאל אריינקומען אין מיין קאמפיוטער</button>` : ''}
      <form id="cf" class="ks-chatbar"><input class="ks-in" id="ci" placeholder="שרייב א מעסעדזש…" autocomplete="off"><button class="ks-btn" style="width:auto;padding:0 20px">שיק</button></form>
      <a class="ks-link" id="cb">→ צוריק</a></div>`);
    scr.querySelectorAll('[data-ct]').forEach(a => a.onclick = () => chatScreen(a.dataset.ct));
    scr.querySelector('#cb').onclick = () => { stopChat(); home(ses); };
    const ak = scr.querySelector('#askacc'); if (ak) ak.onclick = askAccess;
    const load = async () => {
      try { const r = await call('chat-list', { session_id: ses.session_id, scope: tab }); const box = scr.querySelector('#msgs'); if (!box) return stopChat();
        box.innerHTML = r.messages.length ? r.messages.map(m => `<div class="ks-msg ${m.sender === 'client' ? 'me' : 'them'}">${m.sender !== 'client' ? `<span class="ks-who">${esc(m.sender === 'office' ? 'אפיס' : m.sender_name || '')}</span>` : (tab === 'room' ? `<span class="ks-who">${esc(m.sender_name || '')}</span>` : '')}<span class="ks-mb">${m.body === null ? '<i>אויסגעמעקט</i>' : esc(m.body)}</span></div>`).join('') : '<div class="ks-sub">נאך קיין מעסעדזשעס</div>';
        box.scrollTop = box.scrollHeight;
      } catch {}
    };
    scr.querySelector('#cf').onsubmit = async e => { e.preventDefault(); const i = scr.querySelector('#ci'); const v = i.value.trim(); if (!v) return; i.value = ''; try { await call('chat-send', { session_id: ses.session_id, scope: tab, body: v }); load(); } catch (er) { toast(er.message, true); } };
    load(); chatTimer = setInterval(load, 3000);
  }
  function askAccess() {
    const ov = document.createElement('div'); ov.className = 'ks-over';
    ov.innerHTML = `<div class="ks-card ks-step ks-ask"><div class="ks-avatar">🖥</div><div class="ks-title">בעט הילף פונעם אפיס</div>
      <div class="ks-sub">דער אפיס קען אריינקומען אין דיין קאמפיוטער צו העלפן. וואס ערלויבסטו?</div>
      <div class="ks-row" style="flex-direction:column"><button class="ks-btn" data-m="view">נאר זען מיין סקרין</button><button class="ks-btn" data-m="control">זען און אויך העלפן טון</button><button class="ks-btn ghost" data-m="chat">נאר טשעטן</button></div></div>`;
    scr.appendChild(ov);
    ov.querySelectorAll('[data-m]').forEach(b => b.onclick = async () => { try { await call('support-request', { session_id: ses.session_id, mode: b.dataset.m }); ov.remove(); toast('געשיקט צום אפיס. זיי וועלן זיך פארבינדן.'); } catch (e) { toast(e.message, true); } });
  }
  // the office asked to connect – let the customer approve or deny
  function supportPrompt(d) {
    const ov = document.createElement('div'); ov.className = 'ks-over';
    const wantsControl = d.mode === 'control';
    ov.innerHTML = `<div class="ks-card ks-step ks-ask"><div class="ks-avatar">🏢</div><div class="ks-title">דער אפיס וויל זיך פארבינדן</div>
      <div class="ks-sub">דער אפיס בעט צו ${wantsControl ? 'זען און העלפן אויף' : 'זען'} דיין קאמפיוטער. ערלויבסטו?</div>
      <div class="ks-row" style="flex-direction:column"><button class="ks-btn" data-a="view">יא, נאר זען</button>${wantsControl ? '<button class="ks-btn" data-a="control">יא, זען און אויך טון</button>' : ''}<button class="ks-btn ghost" data-a="no">ניין</button></div></div>`;
    scr.appendChild(ov);
    ov.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
      const a = b.dataset.a; ov.remove();
      try { await call('support-reply', { session_id: ses?.session_id, request_id: d.id, approve: a !== 'no', mode: a }); if (a !== 'no') toast('דער אפיס איז יעצט פארבונדן.'); } catch (e) { toast(e.message, true); }
    });
  }

  return {
    lock, store: c => store(c), confirmLogout, ended, message, adminPrompt, home, chatScreen, supportPrompt,
    setSession: s => { ses = s; }, stop: () => { stop(); stopChat(); clearInterval(clock); },
    get cfg() { return cfg; },
  };
}
