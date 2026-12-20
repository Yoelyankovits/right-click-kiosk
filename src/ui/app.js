import './lang.js';
// Right Click Kiosk – admin (Yiddish, right-to-left)
// window.API(method, path, body, query, headers) -> { status, data } is supplied by the host page.

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const S = { user: null, token: null, settings: null, lk: null };
const ss = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return ss._m[k] ?? null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { ss._m[k] = v; } },
  del(k) { try { sessionStorage.removeItem(k); } catch { delete ss._m[k]; } }, _m: {},
};
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};

async function api(method, path, body = null, query = {}) {
  const r = await window.API(method, '/api/' + path, body, query, { authorization: 'Bearer ' + (S.token || '') });
  if (r.status === 401 && path !== 'login') { logoutLocal(); throw new Error(r.data?.error || 'לאג זיך אריין'); }
  if (r.status !== 200) throw new Error(r.data?.error || 'טעות');
  return r.data;
}
function toast(msg, bad = false) {
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 3200);
}
async function guard(fn) { try { return await fn(); } catch (e) { toast(e.message, true); throw e; } }

// ---------- formatting (12-hour clock, store time zone) ----------
const tz = () => S.settings?.timezone || 'America/Toronto';
function parseUTC(s) { return s ? new Date(String(s).replace(' ', 'T') + (String(s).includes('Z') ? '' : 'Z')) : null; }
function fmtDT(s) {
  const d = parseUTC(s); if (!d || isNaN(d)) return '';
  return '\u2066' + d.toLocaleString('en-US', { timeZone: tz(), month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) + '\u2069';
}
function fmtD(s) { const d = parseUTC(s); return d ? '\u2066' + d.toLocaleDateString('en-US', { timeZone: tz(), month: 'numeric', day: 'numeric', year: 'numeric' }) + '\u2069' : ''; }
function ago(s) {
  const d = parseUTC(s); if (!d) return 'קיינמאל';
  const m = Math.round((Date.now() - d) / 60000);
  if (m < 2) return 'יעצט'; if (m < 60) return `פאר ${m} מינוט`; if (m < 1440) return `פאר ${Math.round(m / 60)} שעה`; return `פאר ${Math.round(m / 1440)} טעג`;
}
const money = n => (S.settings?.currency || '$') + (+n || 0).toFixed(2);
const cr = n => (Math.round((+n || 0) * 100) / 100).toLocaleString('en-US');
function mins(m) { m = Math.round(+m || 0); const h = Math.floor(m / 60), r = m % 60; return h ? `${h}:${String(r).padStart(2, '0')} שעה` : `${r} מינ׳`; }
function hm12(hm) { if (!hm) return ''; let [h, m] = hm.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return `\u2066${h}:${String(m).padStart(2, '0')} ${ap}\u2069`; }
const TIMES = Array.from({ length: 96 }, (_, i) => { const h = Math.floor(i / 4), m = (i % 4) * 15; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; });
const DAYS = ['זונטאג', 'מאנטאג', 'דינסטאג', 'מיטוואך', 'דאנערשטאג', 'פרייטאג', 'שבת'];
const yes = v => v ? '<span class="pill ok">יא</span>' : '<span class="pill">ניין</span>';
const nameOf = (list, id) => (S.lk?.[list] || []).find(x => x.id == id)?.name || '';
// real website-style icons (no emojis)
const ICONS = {
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  support: '<path d="M4 13a8 8 0 0116 0"/><rect x="2" y="13" width="4" height="7" rx="1"/><rect x="18" y="13" width="4" height="7" rx="1"/><path d="M18 20a3 3 0 01-3 3h-2"/>',
  chat: '<path d="M21 15a2 2 0 01-2 2H8l-4 4V5a2 2 0 012-2h13a2 2 0 012 2z"/>',
  printer: '<path d="M6 9V2h12v7"/><rect x="4" y="9" width="16" height="8" rx="2"/><path d="M6 15h12v7H6z"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 7l10 7 10-7"/>',
  building: '<rect x="4" y="2" width="16" height="20" rx="1"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M2.5 20a6.5 6.5 0 0113 0"/><path d="M16 5.5a3 3 0 010 5.8M21.5 20a6.5 6.5 0 00-5-6.3"/>',
  bell: '<path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 01-3.4 0"/>',
  cash: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 10v4M18 10v4"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0114 0"/>',
  star: '<path d="M12 3l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 18.8 6.2 21.9l1.1-6.5L2.6 9.8l6.5-.9z"/>',
  flag: '<path d="M4 22V3M4 4h13l-2 4 2 4H4"/>',
};
const ic = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;

// ---------- forms ----------
function field(f, v) {
  const id = 'f_' + f.k, val = v ?? f.def ?? '';
  const help = f.help ? `<span class="h">${esc(f.help)}</span>` : '';
  if (f.type === 'bool') return `<div class="togrow"><label class="toggle"><span class="tog-l">${esc(f.l)}</span><span class="tog-box"><input type="checkbox" name="${f.k}" ${val ? 'checked' : ''}><span class="tog-state"></span><span class="tog-sw"></span></span></label>${f.help ? `<div class="tog-help">${esc(f.help)}</div>` : ''}</div>`;
  let inp;
  if (f.type === 'select') {
    const opts = typeof f.opts === 'function' ? f.opts() : f.opts;
    inp = `<select name="${f.k}" id="${id}">${f.empty !== false ? `<option value="">${esc(f.empty || '—')}</option>` : ''}${opts.map(o => `<option value="${esc(o.v)}" ${String(o.v) === String(val) ? 'selected' : ''}>${esc(o.t)}</option>`).join('')}</select>`;
  } else if (f.type === 'multi') {
    const opts = typeof f.opts === 'function' ? f.opts() : f.opts;
    let cur = val; if (typeof cur === 'string') { try { cur = JSON.parse(cur || '[]'); } catch { cur = []; } }
    cur = (cur || []).map(String);
    inp = `<div class="chips">${opts.map(o => `<label class="chk"><input type="checkbox" data-multi="${f.k}" value="${esc(o.v)}" ${cur.includes(String(o.v)) ? 'checked' : ''}> ${esc(o.t)}</label>`).join('')}</div>`;
  } else if (f.type === 'time') {
    inp = `<select name="${f.k}">${TIMES.map(t => `<option value="${t}" ${t === val ? 'selected' : ''}>${hm12(t)}</option>`).join('')}</select>`;
  } else if (f.type === 'textarea') inp = `<textarea name="${f.k}" id="${id}">${esc(val)}</textarea>`;
  else inp = `<input type="${f.type || 'text'}" name="${f.k}" id="${id}" value="${esc(val)}" ${f.type === 'number' ? 'step="any"' : ''} ${f.ltr ? 'class="ltr"' : ''}>`;
  return `<label class="f">${esc(f.l)}${inp}${help}</label>`;
}
// a green ON / red OFF toggle switch (his rule: every on/off is a toggle, not a checkbox)
function tog(name, label, checked, attrs = '') {
  return `<label class="toggle"><span class="tog-l">${esc(label)}</span><span class="tog-box"><input type="checkbox" ${name ? `name="${name}"` : ''} ${attrs} ${checked ? 'checked' : ''}><span class="tog-state"></span><span class="tog-sw"></span></span></label>`;
}
function readForm(root, fields) {
  const o = {};
  for (const f of fields) {
    if (f.type === 'multi') { o[f.k] = [...root.querySelectorAll(`[data-multi="${f.k}"]:checked`)].map(x => +x.value); continue; }
    const el = root.querySelector(`[name="${f.k}"]`); if (!el) continue;
    o[f.k] = f.type === 'bool' ? el.checked : el.value;
  }
  return o;
}
function modal(title, html, { wide = false, buttons = [] } = {}) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}"><header><h3>${esc(title)}</h3><button class="x">×</button></header><div class="body">${html}</div><footer></footer></div>`;
  const close = () => bg.remove();
  bg.querySelector('.x').onclick = close;
  bg.addEventListener('mousedown', e => { if (e.target === bg) close(); });
  const ft = bg.querySelector('footer');
  for (const b of buttons) {
    const el = document.createElement('button'); el.className = 'btn ' + (b.cls || ''); el.textContent = b.t;
    el.onclick = async () => { el.disabled = true; try { if ((await b.on(bg.querySelector('.body'), close)) !== false) close(); } catch (e) { toast(e.message, true); } finally { el.disabled = false; } };
    ft.appendChild(el);
  }
  const cancel = document.createElement('button'); cancel.className = 'btn'; cancel.textContent = 'צוריק'; cancel.onclick = close; ft.appendChild(cancel);
  document.body.appendChild(bg);
  return bg.querySelector('.body');
}
function confirmBox(msg) { return new Promise(res => { modal('ביסטו זיכער?', `<p>${esc(msg)}</p>`, { buttons: [{ t: 'יא', cls: 'p d', on: () => res(true) }] }); }); }

// ---------- generic list + edit page ----------
function crudPage(cfg) {
  return async (root) => {
    const rows = await api('GET', cfg.res);
    root.innerHTML = `<div class="row between"><div><h1>${esc(cfg.title)}</h1><p class="sub">${esc(cfg.sub || '')}</p></div><button class="btn p" id="add">+ ${esc(cfg.addText || 'צולייגן')}</button></div>
      <div class="card tablewrap">${rows.length ? `<table><thead><tr>${cfg.cols.map(c => `<th class="${c.num ? 'num' : ''}">${esc(c.l)}</th>`).join('')}<th></th></tr></thead><tbody>
      ${rows.map(r => `<tr>${cfg.cols.map(c => `<td class="${c.num ? 'num' : ''}">${c.fmt ? c.fmt(r[c.k], r) : esc(r[c.k])}</td>`).join('')}
      <td class="num"><button class="btn s" data-e="${r.id}">רעדאגירן</button> <button class="btn s d" data-d="${r.id}">אויסמעקן</button></td></tr>`).join('')}
      </tbody></table>` : `<div class="empty">נאך גארנישט דא. דריק "${esc(cfg.addText || 'צולייגן')}".</div>`}</div>${cfg.after ? await cfg.after() : ''}`;
    const edit = (row) => {
      const b = modal((row ? 'רעדאגירן: ' + (row.name || '') : cfg.addText || 'צולייגן'), `<div class="grid g2">${cfg.fields.map(f => `<div style="${f.full || f.type === 'textarea' || f.type === 'multi' ? 'grid-column:1/-1' : ''}">${field(f, row?.[f.k])}</div>`).join('')}</div>`,
        { wide: cfg.wide, buttons: [{ t: 'היט אפ', cls: 'p', on: async (b) => { const data = readForm(b, cfg.fields); if (cfg.beforeSave) cfg.beforeSave(data); if (row) await api('PUT', `${cfg.res}/${row.id}`, data); else await api('POST', cfg.res, data); toast('געהיטן'); await loadLookups(); route(); } }] });
      if (cfg.onOpen) cfg.onOpen(b, row);
    };
    root.querySelector('#add').onclick = () => edit(null);
    root.querySelectorAll('[data-e]').forEach(b => b.onclick = () => edit(rows.find(r => r.id == b.dataset.e)));
    root.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => {
      const r = rows.find(x => x.id == b.dataset.d);
      if (await confirmBox(`אויסמעקן "${r.name || r.email || r.id}"?`)) { await guard(() => api('DELETE', `${cfg.res}/${r.id}`)); toast('אויסגעמעקט'); await loadLookups(); route(); }
    });
    if (cfg.afterRender) cfg.afterRender(root, rows);
  };
}
const opt = (list, label = 'name') => () => (S.lk?.[list] || []).map(x => ({ v: x.id, t: typeof label === 'function' ? label(x) : x[label] }));

// ---------- pages ----------
const PAGES = {};

PAGES[''] = async (root) => {
  const d = await api('GET', 'dashboard');
  const change = d.prev.total ? Math.round((d.sales.total - d.prev.total) / d.prev.total * 100) : null;
  const hours = Array.from({ length: 24 }, (_, h) => { const utcH = String(h).padStart(2, '0'); return { h, n: d.byHour.find(x => x.h === utcH)?.n || 0 }; });
  // convert utc hour to local
  const offset = (() => { const n = new Date(); const l = new Date(n.toLocaleString('en-US', { timeZone: tz() })); const u = new Date(n.toLocaleString('en-US', { timeZone: 'UTC' })); return Math.round((l - u) / 3600000); })();
  const local = Array.from({ length: 24 }, (_, h) => ({ h, n: hours[(h - offset + 24) % 24].n }));
  const max = Math.max(1, ...local.map(x => x.n));
  const shown = local.filter(x => x.h >= 7);
  root.innerHTML = `<h1>דעשבאָרד</h1><p class="sub">וואס טוט זיך יעצט אין קיאסק</p>
  <div class="grid g4">
    <a class="card stat link" href="#/r-payments"><div class="l">פארקויפט דעם חודש</div><div class="n">${money(d.sales.total)}</div><div class="d ${change === null ? '' : change >= 0 ? 'up' : 'down'}">${change === null ? d.sales.n + ' צאלונגען' : (change >= 0 ? '▲ ' : '▼ ') + Math.abs(change) + '% קעגן פאריגן חודש'}</div><div class="d">צום סוף חודש בערך <b>${money(d.projected)}</b></div><span class="statbtn">זע צאלונגען ←</span></a>
    <a class="card stat link" href="#/r-sessions"><div class="l">יעצט אריינגעלאגט</div><div class="n">${d.active.length}</div><div class="d">פון ${d.kiosks.length} קאמפיוטערס</div><span class="statbtn">זע סעסיעס ←</span></a>
    <a class="card stat link" href="#/r-sessions"><div class="l">קונים דעם חודש</div><div class="n">${d.uniqueMonth}</div><div class="d">${d.uniqueLast30} אין די לעצטע 30 טעג</div><span class="statbtn">זע סעסיעס ←</span></a>
    <a class="card stat link" href="#/clients"><div class="l">קליענטן</div><div class="n">${d.clients}</div><div class="d">אלע קליענטן</div><span class="statbtn">זע קליענטן ←</span></a>
  </div>
  <div class="card"><div class="row between"><h3>פארגלייך פון איינקונפט</h3><a class="btn s" href="#/r-comparison">פולער באריכט ←</a></div>
    <table><tr><th>תקופה</th><th class="num">יעצט</th><th class="num">פריער</th><th class="num">ענדערונג</th></tr>
    ${d.comparison.map(c => { const ch = c.prev ? Math.round((c.cur - c.prev) / c.prev * 100) : null; return `<tr><td>${esc(c.label)}</td><td class="num">${money(c.cur)}</td><td class="num">${money(c.prev)}</td><td class="num ${ch === null ? '' : ch >= 0 ? 'up' : 'down'}">${ch === null ? '—' : (ch >= 0 ? '▲ ' : '▼ ') + Math.abs(ch) + '%'}</td></tr>`; }).join('')}</table></div>
  <div class="grid g2">
    <div class="card"><div class="row between"><h3>געלט דעם חודש – לויט וויאזוי געצאלט</h3><a class="btn s" href="#/r-payments">פולער באריכט ←</a></div>${d.money.byMethod.length ? `<table><tr><th>וויאזוי</th><th class="num">צאלונגען</th><th class="num">פארקויף</th><th class="num">טעקס</th><th class="num">סך הכל</th></tr>${d.money.byMethod.map(m => `<tr><td>${payName(m.method)}</td><td class="num">${m.n}</td><td class="num">${money(m.subtotal)}</td><td class="num">${money(m.tax)}</td><td class="num">${money(m.total)}</td></tr>`).join('')}</table>` : '<div class="empty">נאך קיין צאלונגען דעם חודש</div>'}
      <div class="kv" style="margin-top:12px"><div>פארקויף (אן טעקס)</div><div><b>${money(d.money.subtotal)}</b></div><div>טעקס (נישט דיינס)</div><div>${money(d.money.tax)}</div><div>קארטל פירמע נעמט</div><div class="down">− ${money(d.money.cardFees)} <span class="sub" style="font-size:12px">(${d.money.feePct}% + ${money(d.money.feeFixed)} א צאלונג)</span></div><div>פּראָפיט</div><div><b class="up" style="font-size:18px">${money(d.money.profit)}</b></div></div></div>
    <div class="card"><div class="row between"><h3>שעות דעם חודש – געקויפט קעגן מתנה</h3><a class="btn s" href="#/r-credits">פולער באריכט ←</a></div>${(() => { const h = x => mins(x / d.hours.ppm); return `<div class="grid g2"><div class="stat"><div class="l">געקויפט</div><div class="n">${h(d.hours.bought)}</div><div class="d">${cr(d.hours.bought)} קרעדיט</div></div><div class="stat"><div class="l">מתנה</div><div class="n">${h(d.hours.gift)}</div><div class="d">${cr(d.hours.gift)} קרעדיט</div></div><div class="stat"><div class="l">פארגיטיגונג</div><div class="n">${h(d.hours.comp)}</div><div class="d">${cr(d.hours.comp)} קרעדיט</div></div><div class="stat"><div class="l">תיקונים</div><div class="n">${h(d.hours.adjust)}</div><div class="d">${cr(d.hours.adjust)} קרעדיט</div></div></div><p class="section-note" style="margin-top:12px">מתנות און פארגיטיגונגען ווערן נישט גערעכנט אלס איינקונפט.</p>`; })()}</div>
  </div>
  <div class="grid g2">
    <div class="card"><h3>ווער איז יעצט אריינגעלאגט</h3>${d.active.length ? `<table><tr><th>קונה</th><th>קאמפיוטער</th><th>אנגעהויבן</th><th class="num">צייט</th><th></th></tr>
      ${d.active.map(a => `<tr><td><a href="#/clients/${a.client_id}">${esc(a.fname + ' ' + a.lname)}</a></td><td>${esc(a.kiosk_name)}</td><td>${fmtDT(a.started_at)}</td><td class="num">${mins(a.minutes)}</td><td class="num"><button class="btn s d" data-end="${a.id}">ארויסלאגן</button></td></tr>`).join('')}</table>` : '<div class="empty">קיינער איז נישט אריינגעלאגט</div>'}</div>
    <div class="card"><div class="row between"><h3>קאמפיוטערס</h3><a class="btn s" href="#/kiosks">פירן ←</a></div><div class="kgrid" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">${d.kiosks.map(k => { const online = k.last_seen && (Date.now() - parseUTC(k.last_seen)) < 3 * 60000; const old = k.app_version && k.app_version !== d.app_version; return `<a class="kcard link" href="#/k-report/${k.id}"><div class="row" style="gap:6px"><span class="dot ${k.in_use_by ? 'busy' : online ? 'on' : ''}"></span><span class="nm">${esc(k.name)}</span></div><div class="sub" style="margin:4px 0 0;font-size:12px">${k.in_use_by ? esc(k.in_use_by) : online ? 'פריי' : 'נישט פארבונדן'}${old ? ' · <span class="down">אפדעיט נויטיג</span>' : ''}</div></a>`; }).join('')}</div></div>
  </div>
  <div class="card"><h3>ווען קומען מענטשן (לעצטע 30 טעג)</h3><div class="bars">${shown.map(x => `<div style="height:${Math.round(x.n / max * 100)}%" title="${x.n} מינוט"><span>${hm12(String(x.h).padStart(2, '0') + ':00').replace(':00', '')}</span></div>`).join('')}</div><div style="height:20px"></div></div>
  <div class="grid g3">
    ${[['מערסטע געצאלט (30 טעג)', d.topSpenders, x => money(x.total)], ['מערסטע צייט (30 טעג)', d.topUsers, x => mins(x.minutes)]].map(([t, rows, f]) => `<div class="card"><h3>${t}</h3>${rows.length ? `<table>${rows.map(x => `<tr><td><a href="#/clients/${x.id}">${esc(x.fname + ' ' + x.lname)}</a></td><td class="num">${f(x)}</td></tr>`).join('')}</table>` : '<div class="empty">—</div>'}</div>`).join('')}
    <div class="card"><h3>מערסטע גענוצטע קאמפיוטערס</h3>${d.topKiosks.length ? `<table>${d.topKiosks.map(x => `<tr><td><a href="#/k-report/${x.id}">${esc(x.name)}</a></td><td class="num">${mins(x.minutes)}</td></tr>`).join('')}</table>` : '<div class="empty">—</div>'}</div>
  </div>`;
  root.querySelectorAll('[data-end]').forEach(b => b.onclick = async () => { if (await confirmBox('ארויסלאגן דעם קונה?')) { await guard(() => api('POST', `sessions/${b.dataset.end}/end`)); toast('ארויסגעלאגט'); route(); } });
};

// ----- clients -----
PAGES['clients'] = async (root, id) => {
  if (id === 'new') return clientForm(root, null);
  if (id) return clientPage(root, +id);
  const q = JSON.parse(ss.get('cq') || '{}');
  root.innerHTML = `<div class="row between"><div><h1>קליענטן</h1><p class="sub">זוכן, צולייגן און פירן קליענטן</p></div><a class="btn p" href="#/clients/new">+ נייער קליענט</a></div>
  <div class="card"><form id="flt" class="filters">
    ${[['q', 'זוכן (נאמען, טעל., אימעיל)'], ['id', 'ID'], ['email', 'אימעיל'], ['fname', 'ערשטער נאמען'], ['lname', 'לעצטער נאמען'], ['phone', 'טעלעפאן'], ['address', 'אדרעס'], ['city', 'שטאט'], ['zip', 'פּאָסט־קאָד']].map(([k, l]) => `<label class="f">${l}<input type="text" name="${k}" value="${esc(q[k] || '')}"></label>`).join('')}
    ${[['tax_exempt', 'פטור פון טעקס', [['1', 'יא'], ['0', 'ניין']]], ['active', 'אקטיוו', [['1', 'יא'], ['0', 'ניין']]], ['has_sub', 'האט סובסקריפּשאן', [['1', 'יא'], ['0', 'ניין']]], ['favorite', 'פייווארעט', [['1', 'פייווארעט'], ['0', 'רעגולער']]], ['flagged', 'מארקירט', [['1', 'מארקירט'], ['0', 'רעגולער']]]].map(([k, l, o]) => `<label class="f">${l}<select name="${k}"><option value="">אלע</option>${o.map(([v, t]) => `<option value="${v}" ${q[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}
    <label class="f">צוגעלייגט דורך<select name="added_by"><option value="">אלע</option>${(S.lk.users || []).map(u => `<option value="${u.id}" ${q.added_by == u.id ? 'selected' : ''}>${esc(u.fname + ' ' + u.lname)}</option>`).join('')}</select></label>
    <div class="row"><button class="btn p">זוכן</button><button class="btn" type="button" id="clr">ליידיג</button></div>
  </form></div><div class="card tablewrap" id="res"></div>`;
  const PAGE = 100; let offset = 0, total = 0, loading = false, done = false;
  const rowHtml = c => `<tr style="cursor:pointer" onclick="location.hash='#/clients/${c.id}'"><td>${c.id}</td><td>${c.favorite ? ic('star', 'fill gold') + ' ' : ''}${c.flagged ? ic('flag', 'fill red') + ' ' : ''}<a href="#/clients/${c.id}">${esc(c.fname + ' ' + c.lname)}</a></td><td class="ltr">${esc(c.phone)}</td><td class="ltr">${esc(c.email)}</td><td>${esc(c.city)}</td><td class="num">${cr(c.credits)}</td><td>${c.active ? '<span class="pill ok">אקטיוו</span>' : '<span class="pill bad">אפגעשטעלט</span>'}${c.tax_exempt ? ' <span class="pill b">פטור</span>' : ''}</td><td>${fmtD(c.created_at)}</td></tr>`;
  const filters = () => Object.fromEntries(new FormData(root.querySelector('#flt')));
  const more = async () => {
    if (loading || done) return; loading = true;
    const f = filters();
    const r = await api('GET', 'clients', null, { ...f, limit: PAGE, offset }).catch(() => null);
    loading = false; if (!r) return;
    total = r.total; offset += r.rows.length;
    if (offset === 0 && !r.rows.length) { root.querySelector('#res').innerHTML = '<div class="empty">נישט געפונען</div>'; done = true; return; }
    const tb = root.querySelector('#ctb');
    tb.insertAdjacentHTML('beforeend', r.rows.map(rowHtml).join(''));
    root.querySelector('#ccount').textContent = `${total} קליענטן`;
    if (offset >= total || !r.rows.length) done = true;
  };
  const reload = async () => {
    offset = 0; done = false;
    ss.set('cq', JSON.stringify(filters()));
    root.querySelector('#res').innerHTML = `<div class="row between" style="margin-bottom:8px"><div class="sub" id="ccount"></div></div><div class="tablewrap"><table><thead><tr><th>ID</th><th>נאמען</th><th>טעלעפאן</th><th>אימעיל</th><th>שטאט</th><th class="num">${esc(S.settings.credit_name)}</th><th>סטאטוס</th><th>זינט</th></tr></thead><tbody id="ctb"></tbody></table></div><div id="csent" style="height:1px"></div>`;
    await more();
    const sent = root.querySelector('#csent');
    if (clientsIO) clientsIO.disconnect();
    clientsIO = new IntersectionObserver(es => { if (es[0].isIntersecting) more(); }, { rootMargin: '400px' });
    if (sent) clientsIO.observe(sent);
  };
  root.querySelector('#flt').onsubmit = e => { e.preventDefault(); guard(reload); };
  root.querySelector('#clr').onclick = () => { ss.del('cq'); route(); };
  await reload();
};
let clientsIO = null;

const CLIENT_FIELDS = [
  { k: 'fname', l: 'ערשטער נאמען' }, { k: 'lname', l: 'לעצטער נאמען' },
  { k: 'phone', l: 'טעלעפאן', ltr: 1 }, { k: 'email', l: 'אימעיל', type: 'email', ltr: 1 },
  { k: 'address', l: 'אדרעס' }, { k: 'address2', l: 'אדרעס 2' },
  { k: 'city', l: 'שטאט' }, { k: 'state', l: 'פראווינץ', type: 'select', opts: ['Quebec', 'Ontario', 'Alberta', 'British Columbia', 'Manitoba', 'New Brunswick', 'Newfoundland and Labrador', 'Nova Scotia', 'Prince Edward Island', 'Saskatchewan', 'New York', 'New Jersey'].map(x => ({ v: x, t: x })) },
  { k: 'zip', l: 'פּאָסט־קאָד', ltr: 1 }, { k: 'country', l: 'לאנד', def: 'Canada' },
  { k: 'password', l: 'פּאַסוואָרט פאר׳ן קיאסק', type: 'password', help: 'לאז ליידיג כדי נישט צו טוישן' },
  { k: 'filter_level_id', l: 'אייגענער פילטער־לעוועל', type: 'select', opts: opt('filter_levels'), empty: 'ווי דער קאמפיוטער', help: 'אויב געשטעלט, גייט דאס פאר יעדן קאמפיוטער' },
  { k: 'unlimited', l: 'אנלימיטעד – שעה פריי (ווי אן ארבעטער)', type: 'bool', help: 'קען אריינלאגן אן באצאלן; די צייט ווערט נישט גערעכנט' },
  { k: 'unlimited_prints', l: 'אנלימיטעד – אויך פּרינטס פריי', type: 'bool', help: 'נאר ווען אנלימיטעד איז אנגעשאלטן' },
  { k: 'card_last4', l: 'קארטל – לעצטע 4 ציפערן', ltr: 1, help: 'פאר פארגעסן־פּאַסוואָרט און קארטל אויף פייל' },
  { k: 'card_brand', l: 'קארטל סארט (Visa, MC…)', ltr: 1 },
  { k: 'active', l: 'אקטיוו', type: 'bool', def: 1 }, { k: 'kiosk_access', l: 'מעג נוצן קאמפיוטערס', type: 'bool', def: 1 },
  { k: 'phone_verified', l: 'טעלעפאן באשטעטיגט', type: 'bool' }, { k: 'tax_exempt', l: 'פטור פון טעקס', type: 'bool' },
  { k: 'favorite', l: 'פייווארעט', type: 'bool' }, { k: 'flagged', l: 'מארקירט', type: 'bool' },
];
function clientForm(root, c) {
  root.innerHTML = `<h1>${c ? 'רעדאגירן קליענט' : 'נייער קליענט'}</h1><p class="sub">${c ? esc(c.fname + ' ' + c.lname) : 'שרייב אריין די פרטים'}</p>
  <div class="card"><div class="grid g3" id="cf">${CLIENT_FIELDS.map(f => `<div>${field(f, c?.[f.k])}</div>`).join('')}</div>
  <div class="row" style="margin-top:16px"><button class="btn p" id="save">היט אפ</button><a class="btn" href="#/clients${c ? '/' + c.id : ''}">צוריק</a></div></div>`;
  root.querySelector('#save').onclick = () => guard(async () => {
    const data = readForm(root.querySelector('#cf'), CLIENT_FIELDS);
    const r = c ? await api('PUT', 'clients/' + c.id, data) : await api('POST', 'clients', data);
    toast('געהיטן'); location.hash = '#/clients/' + r.id;
  });
}
async function clientPage(root, id) {
  const c = await api('GET', 'clients/' + id);
  const tab = ss.get('ctab') || 'info';
  const activeSubs = c.subscriptions.filter(s => s.status === 'active' && parseUTC(s.expires_at) > new Date());
  root.innerHTML = `<div class="row between"><div><h1>${c.favorite ? ic('star','fill gold') + ' ' : ''}${c.flagged ? ic('flag','fill red') + ' ' : ''}${esc(c.fname + ' ' + c.lname)} <span class="pill">#${c.id}</span>${c.unlimited ? ' <span class="pill b">∞ אנלימיטעד' + (c.unlimited_prints ? ' + פּרינטס' : '') + '</span>' : ''}</h1>
    <p class="sub"><span class="ltr">${esc(c.phone)}</span> ${c.email ? '· <span class="ltr">' + esc(c.email) + '</span>' : ''} · קליענט זינט ${fmtD(c.created_at)}</p></div>
    <div class="row"><button class="btn p" id="buy">+ קויפן ${esc(S.settings.credit_name)}</button><button class="btn" id="subb">+ סובסקריפּשאן</button><button class="btn" id="adj">צולייגן/אראפנעמען</button><a class="btn" id="edit">רעדאגירן</a></div></div>
  <div class="grid g4">
    <div class="card stat"><div class="l">${esc(S.settings.credit_name)}</div><div class="n">${cr(c.credits)}</div></div>
    <div class="card stat"><div class="l">סובסקריפּשאן</div><div class="n" style="font-size:16px">${activeSubs.length ? esc(activeSubs[0].name) : '—'}</div><div class="d">${activeSubs.length ? (activeSubs[0].minutes_left === null ? 'אן שיעור' : mins(activeSubs[0].minutes_left) + ' איבער') + ' · ביז ' + fmtD(activeSubs[0].expires_at) : ''}</div></div>
    <div class="card stat"><div class="l">געצאלט בסך הכל</div><div class="n">${money(c.total_paid)}</div></div>
    <div class="card stat"><div class="l">סטאטוס</div><div class="n" style="font-size:16px">${c.active ? '<span class="pill ok">אקטיוו</span>' : '<span class="pill bad">אפגעשטעלט</span>'} ${c.tax_exempt ? '<span class="pill b">פטור פון טעקס</span>' : ''}</div></div>
  </div>
  <div class="tabs">${[['info', 'פרטים'], ['subs', 'סובסקריפּשאנס'], ['ledger', 'קרעדיט היסטאריע'], ['sessions', 'באנוץ'], ['payments', 'צאלונגען'], ['notes', 'נאטיצן און טעלעפאנען']].map(([k, l]) => `<a data-t="${k}" class="${tab === k ? 'on' : ''}">${l}</a>`).join('')}</div>
  <div id="tc"></div>`;
  const tc = root.querySelector('#tc');
  const T = {
    info: () => `<div class="card"><div class="kv">${[['טעלעפאן', `<span class="ltr">${esc(c.phone)}</span>`], ['אימעיל', `<span class="ltr">${esc(c.email)}</span>`], ['אדרעס', esc([c.address, c.address2, c.city, c.state, c.zip, c.country].filter(Boolean).join(', '))], ['פילטער', esc(nameOf('filter_levels', c.filter_level_id) || 'ווי דער קאמפיוטער')], ['מעג נוצן קאמפיוטערס', yes(c.kiosk_access)], ['טעלעפאן באשטעטיגט', yes(c.phone_verified)]].map(([a, b]) => `<div>${a}</div><div>${b}</div>`).join('')}</div></div>`,
    subs: () => `<div class="card tablewrap">${c.subscriptions.length ? `<table><tr><th>פעקעדזש</th><th>מינוטן איבער</th><th>ש/װ פּרינטס</th><th>קאליר</th><th>ביז</th><th>אויטא־באנייען</th><th>סטאטוס</th><th></th></tr>${c.subscriptions.map(s => `<tr><td>${esc(s.name)}</td><td>${s.minutes_left === null ? 'אן שיעור' : mins(s.minutes_left)}</td><td>${s.bw_left}</td><td>${s.color_left}</td><td>${fmtDT(s.expires_at)}</td><td>${yes(s.auto_renew)}</td><td>${s.status === 'active' && parseUTC(s.expires_at) > new Date() ? '<span class="pill ok">אקטיוו</span>' : '<span class="pill">' + (s.status === 'canceled' ? 'אפגעשטעלט' : 'אויסגעלאפן') + '</span>'}</td><td><button class="btn s" data-sub="${s.id}">טוישן</button></td></tr>`).join('')}</table>` : '<div class="empty">קיין סובסקריפּשאנס</div>'}</div>`,
    ledger: () => `<div class="card tablewrap">${c.ledger.length ? `<table><tr><th>ווען</th><th>וואס</th><th class="num">ענדערונג</th><th class="num">באלאנס</th><th>צאלונג</th><th>נאטיץ</th><th>דורך</th></tr>${c.ledger.map(l => `<tr><td>${fmtDT(l.created_at)}</td><td>${{ purchase: 'געקויפט', usage: 'גענוצט', adjust: 'תיקון', refund: 'צוריקגעגעבן', bonus: 'מתנה', compensation: 'פארגיטיגונג' }[l.kind] || l.kind}</td><td class="num ${l.delta >= 0 ? 'up' : 'down'}">${l.delta >= 0 ? '+' : ''}${cr(l.delta)}</td><td class="num">${cr(l.balance_after)}</td><td>${esc(payName(l.payment_type))}${l.amount_paid ? ' · ' + money(l.amount_paid) : ''}</td><td>${esc(l.notes)}</td><td>${esc(l.user_name || (l.kind === 'usage' ? 'קיאסק' : ''))}</td></tr>`).join('')}</table>` : '<div class="empty">—</div>'}</div>`,
    sessions: () => `<div class="card tablewrap">${c.sessions.length ? `<table><tr><th>קאמפיוטער</th><th>אריין</th><th>ארויס</th><th class="num">צייט</th><th class="num">${esc(S.settings.credit_name)}</th><th>פארוואס ארויס</th></tr>${c.sessions.map(s => `<tr><td>${esc(s.kiosk_name)}</td><td>${fmtDT(s.started_at)}</td><td>${s.ended_at ? fmtDT(s.ended_at) : '<span class="pill b">יעצט אריינגעלאגט</span>'}</td><td class="num">${mins(s.minutes)}</td><td class="num">${cr(s.credits_used)}</td><td>${esc(endName(s.end_reason))}</td></tr>`).join('')}</table>` : '<div class="empty">—</div>'}</div>`,
    payments: () => `<div class="card tablewrap">${c.payments.length ? `<table><tr><th>#</th><th>ווען</th><th>וואס</th><th>וויאזוי</th><th class="num">סכום</th><th class="num">טעקס</th><th class="num">סך הכל</th><th></th></tr>${c.payments.map(p => `<tr><td>${p.id}</td><td>${fmtDT(p.created_at)}</td><td>${esc(p.item)}</td><td>${esc(payName(p.method))}</td><td class="num">${money(p.subtotal)}</td><td class="num">${money(p.tax)}</td><td class="num">${money(p.total)}</td><td><a class="btn s" href="#/receipt/${p.id}">קבלה</a></td></tr>`).join('')}</table>` : '<div class="empty">—</div>'}</div>`,
    notes: () => `<div class="grid g2"><div class="card"><h3>נאטיצן</h3><div class="grid"><input type="text" id="nt" placeholder="קעפל"><textarea id="nb" placeholder="נאטיץ..."></textarea><div><button class="btn p" id="addn">צולייגן נאטיץ</button></div></div>${c.notes.map(n => `<div style="border-top:1px solid var(--line);padding-top:10px;margin-top:10px"><b>${esc(n.title)}</b> <span class="sub" style="font-size:12px">${fmtDT(n.created_at)} · ${esc(n.user_name || '')}</span><div style="white-space:pre-wrap">${esc(n.body)}</div></div>`).join('')}</div>
      <div class="card"><h3>נאך טעלעפאנען</h3><div class="row"><input type="text" id="np" placeholder="טעלעפאן" style="flex:1"><input type="text" id="nl" placeholder="ווער (למשל: ווייב)" style="flex:1"><button class="btn" id="addp">צולייגן</button></div><table style="margin-top:10px">${c.phones.map(p => `<tr><td class="ltr">${esc(p.phone)}</td><td>${esc(p.label)}</td></tr>`).join('')}</table></div></div>`,
  };
  const show = (t) => {
    ss.set('ctab', t); root.querySelectorAll('.tabs a').forEach(a => a.classList.toggle('on', a.dataset.t === t)); tc.innerHTML = T[t]();
    tc.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => editSub(c, c.subscriptions.find(s => s.id == b.dataset.sub)));
    const an = tc.querySelector('#addn'); if (an) an.onclick = () => guard(async () => { await api('POST', `clients/${id}/notes`, { title: tc.querySelector('#nt').value, body: tc.querySelector('#nb').value }); route(); });
    const ap = tc.querySelector('#addp'); if (ap) ap.onclick = () => guard(async () => { await api('POST', `clients/${id}/phones`, { phone: tc.querySelector('#np').value, label: tc.querySelector('#nl').value }); route(); });
  };
  root.querySelectorAll('.tabs a').forEach(a => a.onclick = () => show(a.dataset.t));
  show(T[tab] ? tab : 'info');
  root.querySelector('#edit').onclick = () => clientForm(root, c);
  root.querySelector('#buy').onclick = () => {
    const pk = S.lk.credit_packages.filter(p => p.active);
    modal('קויפן ' + S.settings.credit_name, `<label class="f">פעקעדזש<select name="package_id">${pk.map(p => `<option value="${p.id}">${esc(p.name)} – ${cr(p.credits)} ${esc(S.settings.credit_name)} – ${money(p.price)}${p.cash_price && p.cash_price != p.price ? ' (קעש ' + money(p.cash_price) + ')' : ''}</option>`).join('')}</select></label>
      ${payField()}<p class="section-note">${c.tax_exempt ? 'דער קליענט איז פטור פון טעקס.' : `מען לייגט צו טעקס (${S.settings.tax_percent}%).`}</p>`,
      { buttons: [{ t: 'קויפן', cls: 'p', on: async b => { const r = await api('POST', `clients/${id}/credits`, { package_id: b.querySelector('[name=package_id]').value, method: b.querySelector('[name=method]').value }); toast(`געקויפט. סך הכל ${money(r.payment.total)}`); route(); } }] });
  };
  root.querySelector('#adj').onclick = () => modal('צולייגן / אראפנעמען ' + S.settings.credit_name, `<div class="grid g2"><label class="f">וואס<select name="action"><option value="add">צולייגן</option><option value="subtract">אראפנעמען</option></select></label><label class="f">וויפיל ${esc(S.settings.credit_name)}<input type="number" name="credits"></label>
    <label class="f">פארוואס צולייגן<select name="reason"><option value="bonus">מתנה</option><option value="compensation">פארגיטיגונג (עפעס איז נישט געגאנגען גוט)</option><option value="adjust">תיקון א טעות</option><option value="purchase">ער האט געצאלט</option></select><span class="h">נאר "ער האט געצאלט" ווערט גערעכנט אלס איינקונפט</span></label>
    <label class="f">וויפיל געצאלט (נאר ביי "ער האט געצאלט")<input type="number" name="paid" placeholder="0"></label>${payField()}</div><label class="f">נאטיץ<textarea name="notes"></textarea></label>`,
    { buttons: [{ t: 'היט אפ', cls: 'p', on: async b => { const f = Object.fromEntries([...b.querySelectorAll('[name]')].map(e => [e.name, e.value])); await api('POST', `clients/${id}/credits`, f); toast('געטוישט'); route(); } }] });
  root.querySelector('#subb').onclick = () => {
    const sp = S.lk.subscription_packages.filter(p => p.active);
    modal('נייע סובסקריפּשאן', `<label class="f">פעקעדזש<select name="package_id">${sp.map(p => `<option value="${p.id}">${esc(p.name)} – ${money(p.price)}</option>`).join('')}</select></label>${payField()}${tog('auto_renew','באנייען אויטאמאטיש יעדן חודש',false)}`,
      { buttons: [{ t: 'צולייגן', cls: 'p', on: async b => { await api('POST', `clients/${id}/subscriptions`, { package_id: b.querySelector('[name=package_id]').value, method: b.querySelector('[name=method]').value, auto_renew: b.querySelector('[name=auto_renew]').checked }); toast('צוגעלייגט'); route(); } }] });
  };
}
function editSub(c, s) {
  modal('טוישן סובסקריפּשאן: ' + s.name, `<div class="grid g3"><label class="f">מינוטן (+/−)<input type="number" name="minutes" value="0"></label><label class="f">ש/װ פּרינטס (+/−)<input type="number" name="bw" value="0"></label><label class="f">קאליר פּרינטס (+/−)<input type="number" name="color" value="0"></label></div>
    <div class="grid g2"><label class="f">סטאטוס<select name="status"><option value="active" ${s.status === 'active' ? 'selected' : ''}>אקטיוו</option><option value="canceled" ${s.status === 'canceled' ? 'selected' : ''}>אפגעשטעלט</option></select></label>${tog('auto_renew','אויטא־באנייען',s.auto_renew)}</div>`,
    { buttons: [{ t: 'היט אפ', cls: 'p', on: async b => { const g = n => b.querySelector(`[name=${n}]`); await api('PUT', `clients/${c.id}/subscriptions`, { sub_id: s.id, minutes: g('minutes').value, bw: g('bw').value, color: g('color').value, status: g('status').value, auto_renew: g('auto_renew').checked }); toast('געהיטן'); route(); } }] });
}
const payName = m => ({ cash: 'קעש', card: 'קרעדיט קארטל', giftcard: 'וואוטשער / גיפט־קארד', other: 'אנדערש', manual: 'מאנועל' })[m] || m || '';
const endName = r => ({ user: 'אליין ארויס', admin: 'פון אפיס', no_credit: 'קרעדיט אויס', time_limit: 'צייט־שיעור', idle: 'נישט גענוצט', closed: 'צו געמאכט' })[r] || r || '';
const payField = () => `<label class="f">וויאזוי באצאלט<select name="method">${(S.settings.payment_methods || ['cash', 'card', 'other']).map(m => `<option value="${m}">${payName(m)}</option>`).join('')}</select></label>`;

// ----- computers -----
const KIOSK_FIELDS = [
  { k: 'name', l: 'נאמען (למשל RC-1)' },
  { k: 'type_id', l: 'סארט', type: 'select', opts: opt('kiosk_types'), empty: false },
  { k: 'location_id', l: 'לאקאציע', type: 'select', opts: opt('locations') },
  { k: 'room_id', l: 'צימער', type: 'select', opts: opt('rooms') },
  { k: 'mode', l: 'סארט קאמפיוטער', type: 'select', empty: false, opts: [{ v: 'full', t: 'רעגולער (קען נוצן אלעס)' }, { v: 'cash', t: 'קעש מאשין (נאר קויפן)' }], help: 'קעש מאשין = נאר קויפן שעות/סובסקריפּשאנס/פּרינטס, קיין סעסיע' },
  { k: 'filter_level_id', l: 'פילטער־לעוועל', type: 'select', opts: opt('filter_levels'), empty: 'דער דיפאלט' },
  { k: 'schedule_id', l: 'אפן שעה', type: 'select', opts: opt('schedules'), empty: 'אלעמאל אפן' },
  { k: 'auto_logout_min', l: 'מאקסימום מינוטן א מאל', type: 'number', def: 0, help: '0 = קיין שיעור' },
  { k: 'idle_logout_min', l: 'ארויסלאגן נאך אזויפיל מינוט נישט גענוצט', type: 'number', def: 15 },
  { k: 'restart_mode', l: 'ריסטארט', type: 'select', empty: false, opts: [{ v: 'off', t: 'קיינמאל' }, { v: 'daily', t: 'יעדן טאג' }, { v: 'weekly', t: 'איינמאל א וואך' }] },
  { k: 'restart_day', l: 'טאג (פאר וועכנטליך)', type: 'select', empty: false, opts: DAYS.map((d, i) => ({ v: i, t: d })) },
  { k: 'restart_time', l: 'ריסטארט צייט', type: 'time', def: '03:00' },
  { k: 'allow_register', l: 'מען קען זיך דא רעדזשיסטרירן', type: 'bool', def: 1 },
  { k: 'cleanup_on_logout', l: 'ריינמאכן אלעס נאך יעדן ארויסלאגן', type: 'bool', def: 1 },
  { k: 'active', l: 'אקטיוו', type: 'bool', def: 1 },
  { k: 'luxafor_id', l: 'Luxafor ליכט ID (Webhook ID)', ltr: 1, help: 'רויט ווען אריינגעלאגט, גרין ווען פריי' },
  { k: 'shelly_ip', l: 'Shelly IP (אויב דא)', ltr: 1, help: 'אן ווען אריינגעלאגט, אויס ווען פריי' },
  { k: 'notes', l: 'נאטיצן', type: 'textarea' },
];
// silent live view (kashrus) – needs the משגיח code, then shows the screen refreshing every ~2s
function liveView(id, name) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal wide"><header><h3>${ic('eye')} לעבעדיג זען – ${esc(name)}</h3><button class="x">×</button></header><div class="body" id="lvbody">
    <div class="section-note">שרייב אריין דעם משגיח־קאָד. דער קונה זעט נישט אז מען קוקט.</div>
    <form id="lvf"><label class="f">משגיח־קאָד<input type="password" id="mc" inputmode="numeric" autocomplete="off"></label><div id="mcerr"></div><button class="btn p">זען ←</button></form></div></div>`;
  const stopWatch = async () => { try { await api('POST', `kiosks/${id}/watch`, { stop: true }); } catch {} };
  bg.querySelector('.x').onclick = () => { stopWatch(); bg.remove(); };
  bg.addEventListener('mousedown', e => { if (e.target === bg) { stopWatch(); bg.remove(); } });
  document.body.appendChild(bg);
  const mc = bg.querySelector('#mc'); mc.focus();
  bg.querySelector('#lvf').onsubmit = async e => {
    e.preventDefault();
    let r; try { r = await api('POST', `kiosks/${id}/watch`, { code: mc.value }); } catch (er) { bg.querySelector('#mcerr').innerHTML = `<div class="pill bad">${esc(er.message)}</div>`; return; }
    runLiveView(bg, id, name, r.watch_token, false, stopWatch);
  };
}
// shared frame loop; control=true lets the office click/type on the screen (needs the customer's OK)
function runLiveView(bg, id, name, wt, control, onStop) {
  let alive = true;
  const stop = async () => { if (!alive) return; alive = false; try { if (onStop) await onStop(); } catch {} bg.remove(); };
  bg.querySelector('.x').onclick = stop;
  bg.querySelector('#lvbody').innerHTML = `<div class="row between" style="margin-bottom:8px"><span class="pill ok" id="lvst">לעבעדיג</span>${control ? '<span class="pill b">אויך טון (קאנטראל)</span>' : '<span class="pill">נאר זען</span>'}</div>
    <div class="liveframe ${control ? 'ctl' : ''}"><img id="lvimg" alt=""><div class="livewait" id="lvwait">ווארט אויפן בילד… (עס קען נעמען א פאר סעקונדעס)</div></div>
    <div class="section-note">${control ? 'דריק אויפן בילד צו קליקן דארט; שרייב מיט דער קלאוויאטור. (עס נעמט א פאר סעקונדעס.)' : 'נאר צו זען – מען קען דא גארנישט טון. דערפרישט זיך יעדע 2 סעקונדעס.'}</div>`;
  const img = bg.querySelector('#lvimg');
  const sendInput = async ev => { try { await api('POST', `kiosks/${id}/input`, { events: [ev] }, { wt }); } catch {} };
  if (control) {
    img.style.cursor = 'crosshair';
    const rel = e => { const r = img.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
    img.onclick = e => { const p = rel(e); sendInput({ type: 'click', x: p.x, y: p.y }); };
    img.ondblclick = e => { const p = rel(e); sendInput({ type: 'dblclick', x: p.x, y: p.y }); };
    img.oncontextmenu = e => { e.preventDefault(); const p = rel(e); sendInput({ type: 'rclick', x: p.x, y: p.y }); };
    bg._keyh = e => { if (!document.body.contains(bg)) { document.removeEventListener('keydown', bg._keyh); return; } if (e.key.length === 1) { sendInput({ type: 'text', text: e.key }); e.preventDefault(); } else if (['Enter', 'Backspace', 'Tab', 'Escape'].includes(e.key)) { sendInput({ type: 'key', key: e.key }); e.preventDefault(); } };
    document.addEventListener('keydown', bg._keyh);
  }
  const poll = async () => {
    if (!alive || !document.body.contains(bg)) { alive = false; return; }
    try {
      const f = await api('GET', `kiosks/${id}/frame`, null, { wt });
      const st = bg.querySelector('#lvst');
      if (f.frame) { img.src = 'data:image/jpeg;base64,' + f.frame; const w = bg.querySelector('#lvwait'); if (w) w.remove(); if (st) st.textContent = 'לעבעדיג · ' + ago(f.at); }
    } catch (er) { const st = bg.querySelector('#lvst'); if (st) { st.className = 'pill bad'; st.textContent = 'געשטאפט'; } alive = false; return; }
    if (alive) setTimeout(poll, 2000);
  };
  poll();
}
function supportAccessModal(id, name) {
  const body = modal('סופּאָרט עקסעס – ' + name, `<div class="section-note">ביים קונים אויפן סקרין קומט אן א פראגע צי ער ערלויבט. וואס ווילסטו בעטן?</div>`,
    { buttons: [
      { t: 'נאר זען', cls: 'p', on: () => { requestSupportAccess(id, name, 'view'); } },
      { t: 'זען און טון', cls: 'p', on: () => { requestSupportAccess(id, name, 'control'); } },
    ] });
}
// office asks a logged-in customer for permission to connect, then opens the view when approved
async function requestSupportAccess(id, name, mode) {
  let rq; try { rq = await api('POST', `kiosks/${id}/support-request`, { mode }); } catch (e) { return toast(e.message, true); }
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal wide"><header><h3>סופּאָרט עקסעס – ${esc(name)}</h3><button class="x">×</button></header><div class="body" id="lvbody"><div class="empty">ווארט אז דער קונה זאל ערלויבן… (ביי אים אויפן סקרין קומט אן א פראגע)</div></div></div>`;
  let done = false;
  const cleanup = () => { done = true; };
  bg.querySelector('.x').onclick = () => { cleanup(); bg.remove(); };
  document.body.appendChild(bg);
  const poll = async () => {
    if (done || !document.body.contains(bg)) return;
    let st; try { st = await api('GET', `kiosks/${id}/support-status`, null, { request_id: rq.request_id }); } catch { return setTimeout(poll, 1500); }
    if (st.status === 'approved' && st.watch_token) { runLiveView(bg, id, name, st.watch_token, !!st.control, () => api('POST', `kiosks/${id}/watch`, { stop: true })); return; }
    if (st.status === 'denied') { bg.querySelector('#lvbody').innerHTML = '<div class="empty">דער קונה האט נישט ערלויבט.</div>'; return; }
    if (st.status === 'gone' || st.status === 'ended') { bg.querySelector('#lvbody').innerHTML = '<div class="empty">די פראגע איז אויס.</div>'; return; }
    setTimeout(poll, 1500);
  };
  poll();
}

PAGES['kiosks'] = async (root) => {
  const ks = await api('GET', 'kiosks');
  root.innerHTML = `<div class="row between"><div><h1>קאמפיוטערס</h1><p class="sub">צולייגן, אראפנעמען, און שטעלן יעדן קאמפיוטער באזונדער</p></div><button class="btn p" id="add">+ נייער קאמפיוטער</button></div>
  <div class="kgrid">${ks.map(k => { const online = k.last_seen && (Date.now() - parseUTC(k.last_seen)) < 3 * 60000; return `<div class="kcard">
    <div class="row between"><div class="row" style="gap:7px"><span class="dot ${k.in_use_by ? 'busy' : online ? 'on' : ''}"></span><span class="nm">${esc(k.name)}</span></div>${k.mode === 'cash' ? `<span class="pill b">${ic('cash')} קעש מאשין</span>` : ''}${k.active ? '' : '<span class="pill bad">אפגעשטעלט</span>'}${k.disabled ? '<span class="pill warn">אפגעשאלטן</span>' : ''}${k.app_version && !k.up_to_date ? '<span class="pill warn">אפדעיט נויטיג</span>' : k.app_version ? '<span class="pill ok">אפּ־טו־דעיט</span>' : ''}</div>
    <div class="sub" style="margin:6px 0 8px;font-size:12.5px">${esc(k.type_name || '')}${k.room_name ? ' · ' + esc(k.room_name) : ''}<br>${k.in_use_by ? ic('user') + ' ' + esc(k.in_use_by) : online ? 'פריי' : 'לעצט געזען: ' + ago(k.last_seen)}<br>פילטער: ${esc(k.filter_name || 'דיפאלט')} · ${esc(k.schedule_name || 'אלעמאל אפן')}${k.app_version ? '<br>פראגראם: ' + esc(k.app_version) : ''}</div>
    <div class="row" style="gap:6px"><a class="btn s p" href="#/k-report/${k.id}">באריכט</a><button class="btn s" data-w="${k.id}">${ic('eye')} לעבעדיג זען</button>${k.in_use_by ? `<button class="btn s" data-sup="${k.id}">${ic('support')} סופּאָרט</button>` : ''}<button class="btn s" data-e="${k.id}">סעטינגס</button><button class="btn s" data-c="${k.id}">באפעלן</button><button class="btn s d" data-d="${k.id}">אראפנעמען</button></div></div>`; }).join('') || '<div class="empty">נאך קיין קאמפיוטערס</div>'}</div>`;
  root.querySelectorAll('[data-w]').forEach(b => b.onclick = () => liveView(+b.dataset.w, ks.find(k => k.id == b.dataset.w)?.name || ''));
  root.querySelectorAll('[data-sup]').forEach(b => b.onclick = () => { const k = ks.find(x => x.id == b.dataset.sup); supportAccessModal(k.id, k.name); });
  const edit = (k) => {
    const b = modal(k ? 'סעטינגס: ' + k.name : 'נייער קאמפיוטער', `<div class="grid g2">${KIOSK_FIELDS.map(f => `<div style="${f.type === 'textarea' ? 'grid-column:1/-1' : ''}">${field(f, k?.[f.k])}</div>`).join('')}</div>
      <div><b>IP אדרעסן פאר פילטער־לעוועלס</b><div class="section-note" style="margin:4px 0 8px">פון Meshimer. ליידיג = דער קאמפיוטער טוישט נישט זיין IP.</div><div class="grid g3">${(() => { let ips = {}; try { ips = JSON.parse(k?.filter_ips || '{}'); } catch {} return [...S.lk.filter_levels.map(f => [String(f.id), f.name]), ['default', 'לאגין סקרין (דיפאלט)'], ['admin', 'אדמין']].map(([id, n]) => `<label class="f">${esc(n)}<input type="text" class="ltr" data-ip="${id}" value="${esc(ips[id] || '')}" placeholder="192.168.1.x"></label>`).join(''); })()}</div></div>
      <div><b>פּרינטערס וואס דער קאמפיוטער קען נוצן</b><div class="chips" style="margin-top:8px">${S.lk.printers.map(p => `<label class="chk"><input type="checkbox" data-pr value="${p.id}" ${k ? (k.printer_ids.includes(p.id) ? 'checked' : '') : 'checked'}> ${esc(p.name)}</label>`).join('')}</div></div>
      ${k ? `<div class="soon"><b>שליסל פאר׳ן פראגראם אויף דעם קאמפיוטער</b><div class="section-note" style="margin:4px 0 8px">דאס שרייבט מען אריין ביים אינסטאלירן דעם פראגראם.</div><code class="ltr" style="display:block;background:#f2f4f8;padding:8px;border-radius:6px;word-break:break-all">${esc(k.device_key)}</code><button class="btn s" id="nk" style="margin-top:8px">מאך א נייעם שליסל</button></div>` : ''}`,
      { wide: true, buttons: [{ t: 'היט אפ', cls: 'p', on: async b => { const data = readForm(b, KIOSK_FIELDS); const ips = {}; b.querySelectorAll('[data-ip]').forEach(i => { if (i.value.trim()) ips[i.dataset.ip] = i.value.trim(); }); data.filter_ips = JSON.stringify(ips); const r = k ? await api('PUT', 'kiosks/' + k.id, data) : await api('POST', 'kiosks', data); await api('PUT', `kiosks/${r.id}/printers`, { printer_ids: [...b.querySelectorAll('[data-pr]:checked')].map(x => +x.value) }); toast('געהיטן'); route(); } }] });
    const nk = b.querySelector('#nk'); if (nk) nk.onclick = async () => { if (await confirmBox('דער אלטער שליסל וועט מער נישט ארבעטן. ווייטער?')) { const r = await guard(() => api('POST', `kiosks/${k.id}/new-key`)); b.querySelector('code').textContent = r.device_key; } };
  };
  root.querySelector('#add').onclick = () => edit(null);
  root.querySelectorAll('[data-e]').forEach(b => b.onclick = () => edit(ks.find(k => k.id == b.dataset.e)));
  root.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => { const k = ks.find(x => x.id == b.dataset.d); if (await confirmBox(`אראפנעמען "${k.name}"? (די היסטאריע בלייבט)`)) { await guard(() => api('DELETE', 'kiosks/' + k.id)); toast('אראפגענומען'); route(); } });
  root.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { const k = ks.find(x => x.id == b.dataset.c);
    modal('שיקן א באפעל צו ' + k.name, `<label class="f">וואס<select name="cmd"><option value="logout">ארויסלאגן דעם קונה</option><option value="restart">ריסטארטן דעם קאמפיוטער</option><option value="updates">אפדעיטס יעצט (און ריסטארט)</option><option value="message">ווייזן א מעסעדזש</option><option value="unlock">אויפשליסן פאר אדמין (ביז ריסטארט)</option><option value="disable">אפשאלטן – א געווענליכער קאמפיוטער (בלייבט אינסטאלירט)</option><option value="enable">אנשאלטן צוריק</option><option value="reinstall">נאכאמאל אינסטאלירן (פריש)</option><option value="uninstall">אראפנעמען די סיסטעם אינגאנצן</option></select></label><label class="f">מעסעדזש (אויב "ווייזן א מעסעדזש")<input type="text" name="msg"></label>`,
      { buttons: [{ t: 'שיקן', cls: 'p', on: async b => { const c = b.querySelector('[name=cmd]').value; await api('POST', `kiosks/${k.id}/command`, { command: c === 'message' ? 'message:' + b.querySelector('[name=msg]').value : c }); toast('געשיקט. דער קאמפיוטער וועט עס טון אין א מינוט.'); } }] }); });
};

PAGES['printers'] = crudPage({
  title: 'פּרינטערס', sub: 'צולייגן און אראפנעמען פּרינטערס. דער פּרייז דא איז דער דיפאלט; מען קען שטעלן אנדערש לויט סארט קאמפיוטער.', res: 'printers', addText: 'נייער פּרינטער',
  cols: [{ k: 'name', l: 'נאמען' }, { k: 'windows_name', l: 'נאמען אין Windows', fmt: v => `<span class="ltr">${esc(v)}</span>` }, { k: 'location_id', l: 'לאקאציע', fmt: v => esc(nameOf('locations', v)) }, { k: 'has_color', l: 'קאליר', fmt: yes }, { k: 'bw_credits', l: 'ש/װ בלאט', num: 1, fmt: cr }, { k: 'color_credits', l: 'קאליר בלאט', num: 1, fmt: (v, r) => r.has_color ? cr(v) : '—' }, { k: 'active', l: 'אקטיוו', fmt: yes }],
  fields: [{ k: 'name', l: 'נאמען (וואס דער קונה זעט)' }, { k: 'windows_name', l: 'נאמען אין Windows', ltr: 1, help: 'פונקט ווי עס הייסט אויפן קאמפיוטער' }, { k: 'location_id', l: 'לאקאציע', type: 'select', opts: opt('locations') }, { k: 'sort', l: 'סדר', type: 'number', def: 0 }, { k: 'bw_credits', l: 'קרעדיט פאר א שווארץ־ווייס בלאט', type: 'number', def: 0.25 }, { k: 'color_credits', l: 'קרעדיט פאר א קאליר בלאט', type: 'number', def: 1 }, { k: 'has_color', l: 'קען דרוקן קאליר', type: 'bool' }, { k: 'active', l: 'אקטיוו', type: 'bool', def: 1 }],
});

PAGES['types'] = async (root) => {
  await crudPage({
    title: 'סארטן קאמפיוטערס און פּרייזן', sub: 'יעדער סארט האט אן אייגענעם פּרייז פאר א מינוט', res: 'kiosk_types', addText: 'נייער סארט',
    cols: [{ k: 'name', l: 'נאמען' }, { k: 'device_kind', l: 'מאשין', fmt: v => v === 'android' ? 'Android' : 'Windows' }, { k: 'price_per_min', l: 'קרעדיט א מינוט', num: 1, fmt: cr }, { k: 'min_charge_min', l: 'מינימום מינוטן', num: 1 }, { k: 'active', l: 'אקטיוו', fmt: yes }],
    fields: [{ k: 'name', l: 'נאמען' }, { k: 'device_kind', l: 'מאשין', type: 'select', empty: false, opts: [{ v: 'windows', t: 'Windows קאמפיוטער' }, { v: 'android', t: 'Android טאבלעט' }] }, { k: 'price_per_min', l: 'קרעדיט פאר א מינוט', type: 'number', def: 1 }, { k: 'min_charge_min', l: 'מינימום מינוטן צו טשארדזשן', type: 'number', def: 0 }, { k: 'sort', l: 'סדר', type: 'number', def: 0 }, { k: 'active', l: 'אקטיוו', type: 'bool', def: 1 }],
    after: async () => {
      const grid = await api('GET', 'pricing');
      const g = (t, p, k) => grid.find(x => x.type_id === t && x.printer_id === p)?.[k] ?? '';
      return `<div class="card"><h3>פּרינט־פּרייזן לויט סארט קאמפיוטער</h3><p class="section-note">לאז ליידיג כדי צו נוצן דעם פּרינטער׳ס דיפאלט פּרייז.</p><div class="tablewrap"><table id="pg"><tr><th>סארט</th>${S.lk.printers.map(p => `<th>${esc(p.name)}<br><span style="font-weight:400">ש/װ · קאליר</span></th>`).join('')}</tr>
      ${S.lk.kiosk_types.map(t => `<tr><td>${esc(t.name)}</td>${S.lk.printers.map(p => `<td><div class="row" style="gap:4px;flex-wrap:nowrap"><input type="number" step="any" style="width:80px" data-t="${t.id}" data-p="${p.id}" data-k="bw_credits" placeholder="${cr(p.bw_credits)}" value="${g(t.id, p.id, 'bw_credits')}">${p.has_color ? `<input type="number" step="any" style="width:80px" data-t="${t.id}" data-p="${p.id}" data-k="color_credits" placeholder="${cr(p.color_credits)}" value="${g(t.id, p.id, 'color_credits')}">` : ''}</div></td>`).join('')}</tr>`).join('')}</table></div><button class="btn p" id="savep" style="margin-top:12px">היט אפ פּרייזן</button></div>`;
    },
    afterRender: (root) => { const b = root.querySelector('#savep'); if (b) b.onclick = () => guard(async () => {
      const m = {}; root.querySelectorAll('#pg input').forEach(i => { const key = i.dataset.t + '_' + i.dataset.p; m[key] = m[key] || { type_id: i.dataset.t, printer_id: i.dataset.p, bw_credits: '', color_credits: '' }; m[key][i.dataset.k] = i.value; });
      await api('PUT', 'pricing', { rows: Object.values(m) }); toast('געהיטן'); }); },
  })(root);
};

PAGES['filters'] = crudPage({
  title: 'פילטער־לעוועלס', sub: 'וועלכע פילטערס עס זענען דא; מען שטעלט זיי ביי יעדן קאמפיוטער אדער ביי א קליענט', res: 'filter_levels', addText: 'נייער לעוועל',
  cols: [{ k: 'name', l: 'נאמען' }, { k: 'provider', l: 'פילטער פירמע' }, { k: 'description', l: 'באשרייבונג' }, { k: 'is_default', l: 'דיפאלט', fmt: yes }, { k: 'visible', l: 'זעבאר', fmt: yes }],
  fields: [{ k: 'name', l: 'נאמען' }, { k: 'provider', l: 'פילטער פירמע', type: 'select', opts: ['Netfree', 'Techloq', 'Geder', 'Meshimer', 'אנדערע'].map(x => ({ v: x, t: x })) }, { k: 'description', l: 'באשרייבונג', full: 1 }, { k: 'config', l: 'סעטינגס פאר דער פילטער (פראפיל / קאָד)', type: 'textarea' }, { k: 'sort', l: 'סדר', type: 'number', def: 0 }, { k: 'is_default', l: 'דיפאלט', type: 'bool' }, { k: 'visible', l: 'זעבאר', type: 'bool', def: 1 }],
});

PAGES['schedules'] = async (root) => {
  await crudPage({
    title: 'אפן שעה', sub: 'פראפילן פון ווען די קאמפיוטערס (אדער סובסקריפּשאנס) זענען אפן', res: 'schedules', addText: 'נייער פראפיל',
    cols: [{ k: 'name', l: 'נאמען' }, { k: 'hours', l: 'שעה', fmt: v => { let h = {}; try { h = JSON.parse(v || '{}'); } catch {} return DAYS.map((d, i) => `<span style="white-space:nowrap">${d.slice(0, 3)}: ${(h[i] || []).length ? h[i].map(([a, b]) => hm12(a) + '–' + hm12(b)).join(', ') : 'צו'}</span>`).join(' · '); } }],
    fields: [{ k: 'name', l: 'נאמען', full: 1 }, { k: 'hours', l: '', type: 'hidden' }],
    wide: true,
    onOpen: (b, row) => {
      let h = {}; try { h = JSON.parse(row?.hours || '{}'); } catch {}
      const wrap = b.querySelector('[name=hours]').closest('div'); wrap.style.gridColumn = '1/-1';
      const sel = (v, n) => `<select data-h="${n}">${TIMES.map(t => `<option value="${t}" ${t === v ? 'selected' : ''}>${hm12(t)}</option>`).join('')}</select>`;
      wrap.insertAdjacentHTML('beforeend', `<table class="hours-tbl">${DAYS.map((d, i) => { const r = (h[i] || [])[0]; return `<tr><td>${d}</td><td>${tog('','אפן',!!r,`data-open="${i}"`)}</td><td>${sel(r?.[0] || '09:00', 'a' + i)}</td><td>ביז</td><td>${sel(r?.[1] || '22:00', 'b' + i)}</td></tr>`; }).join('')}</table>`);
    },
    beforeSave: (data) => {
      const b = document.querySelector('.modal .body'); const h = {};
      DAYS.forEach((_, i) => { h[i] = b.querySelector(`[data-open="${i}"]`).checked ? [[b.querySelector(`[data-h="a${i}"]`).value, b.querySelector(`[data-h="b${i}"]`).value]] : []; });
      data.hours = JSON.stringify(h);
    },
  })(root);
};

PAGES['locations'] = async (root) => {
  await crudPage({
    title: 'לאקאציעס', sub: 'דיינע פלעצער און צימערן', res: 'locations', addText: 'נייע לאקאציע',
    cols: [{ k: 'name', l: 'נאמען' }, { k: 'address', l: 'אדרעס' }, { k: 'city', l: 'שטאט' }, { k: 'tax_rate', l: 'טעקס %', num: 1 }],
    fields: [{ k: 'name', l: 'נאמען' }, { k: 'address', l: 'אדרעס' }, { k: 'city', l: 'שטאט' }, { k: 'tax_rate', l: 'טעקס %', type: 'number', def: 14.975 }, { k: 'subnet_mask', l: 'Subnet Mask (פאר פילטער)', ltr: 1 }, { k: 'gateway', l: 'Default Gateway', ltr: 1 }, { k: 'dns1', l: 'Preferred DNS', ltr: 1 }, { k: 'dns2', l: 'Alternate DNS', ltr: 1 }],
  })(root);
  const div = document.createElement('div'); root.appendChild(div);
  await crudPage({
    title: 'צימערן', res: 'rooms', addText: 'נייער צימער',
    cols: [{ k: 'name', l: 'נאמען' }, { k: 'location_id', l: 'לאקאציע', fmt: v => esc(nameOf('locations', v)) }],
    fields: [{ k: 'name', l: 'נאמען' }, { k: 'location_id', l: 'לאקאציע', type: 'select', opts: opt('locations') }, { k: 'sort', l: 'סדר', type: 'number', def: 0 }],
  })(div);
};

PAGES['packages'] = crudPage({
  title: 'קרעדיט־פעקעדזשעס', sub: 'וואס קונים קענען קויפן', res: 'credit_packages', addText: 'נייער פעקעדזש',
  cols: [{ k: 'name', l: 'נאמען' }, { k: 'credits', l: 'קרעדיט', num: 1, fmt: cr }, { k: 'price', l: 'פּרייז', num: 1, fmt: money }, { k: 'cash_price', l: 'קעש פּרייז', num: 1, fmt: v => v ? money(v) : '—' }, { k: 'featured', l: 'הערויסגעהויבן', fmt: (v, r) => v ? `<span class="pill warn">${esc(r.featured_text || 'יא')}</span>` : '' }, { k: 'is_default', l: 'דיפאלט', fmt: yes }, { k: 'active', l: 'אקטיוו', fmt: yes }],
  fields: [{ k: 'name', l: 'נאמען' }, { k: 'credits', l: 'וויפיל קרעדיט', type: 'number' }, { k: 'price', l: 'פּרייז ($)', type: 'number' }, { k: 'cash_price', l: 'פּרייז פאר קעש ($)', type: 'number', help: 'ליידיג = די זעלבע' }, { k: 'description', l: 'באשרייבונג', type: 'textarea' }, { k: 'featured_text', l: 'הערויסהייבן טעקסט (למשל "מערסטע פּאָפּולער")' }, { k: 'sort', l: 'סדר', type: 'number', def: 0 }, { k: 'featured', l: 'הערויסהייבן', type: 'bool' }, { k: 'is_default', l: 'דיפאלט', type: 'bool' }, { k: 'active', l: 'אקטיוו', type: 'bool', def: 1 }],
});

PAGES['subscriptions'] = crudPage({
  title: 'סובסקריפּשאן־פעקעדזשעס', sub: 'חודש׳ליכע אדער טעגליכע פעקעדזשעס מיט מינוטן און פּרינטס', res: 'subscription_packages', addText: 'נייער פעקעדזש', wide: true,
  cols: [{ k: 'name', l: 'נאמען' }, { k: 'minutes', l: 'מינוטן', fmt: v => v === null ? 'אן שיעור' : mins(v) }, { k: 'daily_limit_min', l: 'א טאג', fmt: v => v ? mins(v) : '—' }, { k: 'bw_prints', l: 'ש/װ', num: 1 }, { k: 'color_prints', l: 'קאליר', num: 1 }, { k: 'price', l: 'פּרייז', num: 1, fmt: money }, { k: 'duration', l: 'לענג', fmt: (v, r) => `${v} ${r.duration_type === 'day' ? 'טעג' : 'חודש'}` }, { k: 'active', l: 'אקטיוו', fmt: yes }],
  fields: [{ k: 'name', l: 'נאמען' }, { k: 'minutes', l: 'מינוטן (ליידיג = אן שיעור)', type: 'number' }, { k: 'daily_limit_min', l: 'מאקסימום מינוטן א טאג', type: 'number', help: 'ליידיג = קיין שיעור' }, { k: 'bw_prints', l: 'שווארץ־ווייסע פּרינטס', type: 'number', def: 0 }, { k: 'color_prints', l: 'קאליר פּרינטס', type: 'number', def: 0 }, { k: 'price', l: 'פּרייז ($)', type: 'number' }, { k: 'auto_renew_price', l: 'פּרייז מיט אויטא־באנייען ($)', type: 'number' }, { k: 'cash_price', l: 'קעש פּרייז ($)', type: 'number' }, { k: 'duration', l: 'לענג', type: 'number', def: 1 }, { k: 'duration_type', l: 'אין', type: 'select', empty: false, opts: [{ v: 'month', t: 'חדשים' }, { v: 'day', t: 'טעג' }] }, { k: 'schedule_id', l: 'נאר אין די שעה', type: 'select', opts: opt('schedules'), empty: 'אלעמאל' }, { k: 'sort', l: 'סדר', type: 'number', def: 0 }, { k: 'kiosk_type_ids', l: 'גילטיג אויף (ליידיג = אלע סארטן)', type: 'multi', opts: opt('kiosk_types') }, { k: 'description', l: 'באשרייבונג', type: 'textarea' }, { k: 'featured', l: 'הערויסהייבן', type: 'bool' }, { k: 'active', l: 'אקטיוו', type: 'bool', def: 1 }],
});

// ----- reports -----
function reportShell(root, title, sub, extra, run) {
  const q = JSON.parse(ss.get('rq_' + title) || '{}');
  const today = new Date().toISOString().slice(0, 10), monthAgo = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  root.innerHTML = `<h1>${esc(title)}</h1><p class="sub">${esc(sub)}</p><div class="card"><form class="filters" id="rf"><label class="f">פון<input type="date" name="from" value="${q.from || monthAgo}"></label><label class="f">ביז<input type="date" name="to" value="${q.to || today}"></label>${extra(q)}<div class="row"><button class="btn p">ווייזן</button>${window.DEMO_NOTE ? '' : '<button class="btn" type="button" id="csv">אראפלאדן (CSV)</button>'}</div></form></div><div id="out"></div>`;
  let last = [];
  const go = async () => { const f = Object.fromEntries(new FormData(root.querySelector('#rf'))); ss.set('rq_' + title, JSON.stringify(f)); last = await run(f, root.querySelector('#out')) || []; };
  root.querySelector('#rf').onsubmit = e => { e.preventDefault(); guard(go); };
  if (root.querySelector('#csv')) root.querySelector('#csv').onclick = () => { if (!last.length) return toast('נישטא וואס אראפצולאדן', true); const keys = Object.keys(last[0]); const csv = '﻿' + [keys.join(','), ...last.map(r => keys.map(k => `"${String(r[k] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = title + '.csv'; a.click(); };
  return guard(go);
}
PAGES['r-payments'] = root => reportShell(root, 'צאלונגען ריפּאָרט', 'אלע צאלונגען, טעקס און סך הכל', q => `<label class="f">וויאזוי<select name="method"><option value="">אלע</option>${['cash', 'card', 'giftcard', 'other'].map(m => `<option value="${m}" ${q.method === m ? 'selected' : ''}>${payName(m)}</option>`).join('')}</select></label><label class="f">נאר פטור פון טעקס<select name="tax_exempt"><option value="">ניין</option><option value="1" ${q.tax_exempt === '1' ? 'selected' : ''}>יא</option></select></label>`, async (f, out) => {
  const r = await api('GET', 'reports/payments', null, f);
  out.innerHTML = `<div class="grid g4"><div class="card stat"><div class="l">סכום</div><div class="n">${money(r.totals.subtotal)}</div></div><div class="card stat"><div class="l">טעקס</div><div class="n">${money(r.totals.tax)}</div></div><div class="card stat"><div class="l">סך הכל</div><div class="n">${money(r.totals.total)}</div></div><div class="card stat"><div class="l">לויט וויאזוי</div><div class="d">${r.byMethod.map(m => `${payName(m.method)}: ${money(m.total)} (${m.n})`).join('<br>')}</div></div></div>
  <div class="card tablewrap">${r.rows.length ? `<table><tr><th>#</th><th>ווען</th><th>קליענט</th><th>וואס</th><th>וויאזוי</th><th class="num">סכום</th><th class="num">טעקס</th><th class="num">סך הכל</th><th>דורך</th></tr>${r.rows.map(p => `<tr><td>${p.id}</td><td>${fmtDT(p.created_at)}</td><td><a href="#/clients/${p.client_id}">${esc((p.fname || '') + ' ' + (p.lname || ''))}</a></td><td>${esc(p.item)}</td><td>${payName(p.method)}</td><td class="num">${money(p.subtotal)}</td><td class="num">${money(p.tax)}</td><td class="num">${money(p.total)}</td><td>${esc(p.user_name)}</td><td><a class="btn s" href="#/receipt/${p.id}">קבלה</a></td></tr>`).join('')}</table>` : '<div class="empty">—</div>'}</div>`;
  return r.rows;
});
PAGES['r-usage'] = root => reportShell(root, 'באנוץ ריפּאָרט', 'יעדע מינוט און יעדער פּרינט', q => `<label class="f">סארט<select name="kind"><option value="">אלע</option>${[['minute', 'מינוטן'], ['bw_print', 'ש/װ פּרינטס'], ['color_print', 'קאליר פּרינטס']].map(([v, t]) => `<option value="${v}" ${q.kind === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label class="f">קליענט<input type="text" name="client" value="${esc(q.client || '')}"></label><label class="f">קאמפיוטער<select name="kiosk_id"><option value="">אלע</option>${(S.kiosks || []).map(k => `<option value="${k.id}" ${q.kiosk_id == k.id ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select></label>`, async (f, out) => {
  const rows = await api('GET', 'reports/usage', null, f);
  out.innerHTML = `<div class="card tablewrap">${rows.length ? `<table><tr><th>ווען</th><th>קליענט</th><th>קאמפיוטער</th><th>וואס</th><th class="num">וויפיל</th><th class="num">קרעדיט</th><th>פון סובסקריפּשאן</th></tr>${rows.map(u => `<tr><td>${fmtDT(u.created_at)}</td><td><a href="#/clients/${u.client_id}">${esc((u.fname || '') + ' ' + (u.lname || ''))}</a></td><td>${esc(u.kiosk_name)}</td><td>${{ minute: 'מינוטן', bw_print: 'ש/װ פּרינט', color_print: 'קאליר פּרינט' }[u.kind]}${u.printer_name ? ' · ' + esc(u.printer_name) : ''}</td><td class="num">${u.qty}</td><td class="num">${cr(u.credits)}</td><td>${u.from_subscription ? yes(1) : ''}</td></tr>`).join('')}</table>` : '<div class="empty">—</div>'}</div>`;
  return rows;
});
PAGES['r-sessions'] = root => reportShell(root, 'סעסיעס', 'ווער איז געזעסן, ווען און ווי לאנג', q => `<label class="f">קליענט<input type="text" name="client" value="${esc(q.client || '')}"></label><label class="f">קאמפיוטער<select name="kiosk_id"><option value="">אלע</option>${(S.kiosks || []).map(k => `<option value="${k.id}" ${q.kiosk_id == k.id ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select></label><label class="f">מינימום מינוטן<input type="number" name="min_minutes" value="${esc(q.min_minutes || '')}"></label>`, async (f, out) => {
  const rows = await api('GET', 'reports/sessions', null, f);
  out.innerHTML = `<div class="card tablewrap">${rows.length ? `<table><tr><th>קליענט</th><th>קאמפיוטער</th><th>אריין</th><th>ארויס</th><th class="num">צייט</th><th class="num">קרעדיט</th><th>פארוואס ארויס</th></tr>${rows.map(s => `<tr><td><a href="#/clients/${s.client_id}">${esc((s.fname || '') + ' ' + (s.lname || ''))}</a></td><td>${esc(s.kiosk_name)}</td><td>${fmtDT(s.started_at)}</td><td>${s.ended_at ? fmtDT(s.ended_at) : '<span class="pill b">יעצט</span>'}</td><td class="num">${mins(s.minutes)}</td><td class="num">${cr(s.credits_used)}</td><td>${endName(s.end_reason)}</td></tr>`).join('')}</table>` : '<div class="empty">—</div>'}</div>`;
  return rows;
});
PAGES['r-credits'] = root => reportShell(root, 'קרעדיט היסטאריע', 'יעדע ענדערונג אין קרעדיט ביי אלע קליענטן', q => `<label class="f">סארט<select name="kind"><option value="">אלע</option>${[['purchase', 'געקויפט'], ['usage', 'גענוצט'], ['adjust', 'תיקון'], ['refund', 'צוריקגעגעבן'], ['bonus', 'מתנה'], ['compensation', 'פארגיטיגונג']].map(([v, t]) => `<option value="${v}" ${q.kind === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label class="f">קליענט<input type="text" name="client" value="${esc(q.client || '')}"></label>`, async (f, out) => {
  const rows = await api('GET', 'reports/credits', null, f);
  out.innerHTML = `<div class="card tablewrap">${rows.length ? `<table><tr><th>ווען</th><th>קליענט</th><th>וואס</th><th class="num">ענדערונג</th><th class="num">באלאנס</th><th>נאטיץ</th><th>דורך</th></tr>${rows.map(l => `<tr><td>${fmtDT(l.created_at)}</td><td><a href="#/clients/${l.client_id}">${esc((l.fname || '') + ' ' + (l.lname || ''))}</a></td><td>${{ purchase: 'געקויפט', usage: 'גענוצט', adjust: 'תיקון', refund: 'צוריקגעגעבן', bonus: 'מתנה', compensation: 'פארגיטיגונג' }[l.kind] || l.kind}</td><td class="num ${l.delta >= 0 ? 'up' : 'down'}">${l.delta >= 0 ? '+' : ''}${cr(l.delta)}</td><td class="num">${cr(l.balance_after)}</td><td>${esc(l.notes)}</td><td>${esc(l.user_name)}</td></tr>`).join('')}</table>` : '<div class="empty">—</div>'}</div>`;
  return rows;
});
PAGES['r-renew'] = async root => {
  const rows = await api('GET', 'reports/auto-renew');
  root.innerHTML = `<h1>אויטא־באנייען ליסטע</h1><p class="sub">סובסקריפּשאנס וואס באנייען זיך אויטאמאטיש</p><div class="card tablewrap">${rows.length ? `<table><tr><th>קליענט</th><th>פעקעדזש</th><th>לויפט אויס</th></tr>${rows.map(r => `<tr><td><a href="#/clients/${r.client_id}">${esc(r.fname + ' ' + r.lname)}</a></td><td>${esc(r.name)}</td><td>${fmtDT(r.expires_at)}</td></tr>`).join('')}</table>` : '<div class="empty">—</div>'}</div>`;
};
PAGES['r-activity'] = root => reportShell(root, 'ארבעטער אקטיוויטעט', 'וואס יעדער ארבעטער האט געטון', q => `<label class="f">ארבעטער<select name="user_id"><option value="">אלע</option>${(S.lk.users || []).map(u => `<option value="${u.id}" ${q.user_id == u.id ? 'selected' : ''}>${esc(u.fname + ' ' + u.lname)}</option>`).join('')}</select></label>`, async (f, out) => {
  const rows = await api('GET', 'reports/activity', null, f);
  out.innerHTML = `<div class="card tablewrap">${rows.length ? `<table><tr><th>ווען</th><th>ארבעטער</th><th>וואס</th><th>פרטים</th><th>קליענט</th></tr>${rows.map(a => `<tr><td>${fmtDT(a.created_at)}</td><td>${esc(a.user_name)}</td><td>${esc(a.action)}</td><td>${esc(a.details)}</td><td>${a.client_id ? `<a href="#/clients/${a.client_id}">${esc((a.cfname || '') + ' ' + (a.clname || ''))}</a>` : ''}</td></tr>`).join('')}</table>` : '<div class="empty">—</div>'}</div>`;
  return rows;
});

PAGES['r-levels'] = root => reportShell(root, 'איבערבליק לויט פילטער־לעוועל', 'וויפיל צייט אויף יעדן פילטער־לעוועל', () => '', async (f, out) => {
  const r = await api('GET', 'reports/by-level', null, f);
  out.innerHTML = `<div class="grid g3"><div class="card stat"><div class="l">אקאונטס</div><div class="n">${r.tot.accounts}</div></div><div class="card stat"><div class="l">סעסיעס</div><div class="n">${r.tot.sessions}</div></div><div class="card stat"><div class="l">צייט</div><div class="n">${mins(r.tot.minutes)}</div></div></div>
  <div class="card tablewrap">${r.rows.length ? `<table><tr><th>פילטער־לעוועל</th><th class="num">אקאונטס</th><th class="num">סעסיעס</th><th class="num">צייט</th><th class="num">פון דער צייט</th></tr>${r.rows.map(x => `<tr><td>${esc(x.level)}</td><td class="num">${x.accounts}</td><td class="num">${x.sessions}</td><td class="num">${mins(x.minutes)}</td><td class="num">${r.tot.minutes ? Math.round(x.minutes / r.tot.minutes * 100) : 0}%</td></tr>`).join('')}</table>` : '<div class="empty">נאך קיין דאטא. עס הייבט זיך אן ווען די קיאסקן נוצן די נייע פראגראם.</div>'}</div>`;
  return r.rows;
});
PAGES['r-kiosks'] = root => reportShell(root, 'באריכט לויט קיאסק', 'באנוץ פון יעדן קיאסק', () => '', async (f, out) => {
  const r = await api('GET', 'reports/by-kiosk', null, f);
  out.innerHTML = `<div class="card tablewrap">${r.rows.length ? `<table><tr><th>קיאסק</th><th>נומער</th><th class="num">אקאונטס</th><th class="num">סעסיעס</th><th class="num">צייט</th><th>ערשטע מאל</th><th>לעצטע מאל</th></tr>${r.rows.map(x => `<tr><td>${esc(x.kiosk)}</td><td class="ltr" style="text-align:right">${esc(x.device_key || '')}</td><td class="num">${x.accounts}</td><td class="num">${x.sessions}</td><td class="num">${mins(x.minutes)}</td><td>${x.first_at ? fmtDT(x.first_at) : '—'}</td><td>${x.last_at ? fmtDT(x.last_at) : '—'}</td></tr>`).join('')}</table>` : '<div class="empty">נאך קיין דאטא. עס הייבט זיך אן ווען די קיאסקן נוצן די נייע פראגראם.</div>'}</div>`;
  return r.rows;
});
PAGES['r-users'] = root => reportShell(root, 'באריכט לויט אקאונט', 'באנוץ פון יעדן קונה', q => `<label class="f">קליענט<input type="text" name="client" value="${esc(q.client || '')}"></label>`, async (f, out) => {
  const r = await api('GET', 'reports/by-user', null, f);
  let rows = r.rows; if (f.client) { const t = f.client.toLowerCase(); rows = rows.filter(x => ((x.fname || '') + ' ' + (x.lname || '')).toLowerCase().includes(t)); }
  out.innerHTML = `<div class="card tablewrap">${rows.length ? `<table><tr><th>קונה</th><th>לעוועל</th><th class="num">קיאסקן</th><th class="num">סעסיעס</th><th class="num">צייט</th><th>ערשטע מאל</th><th>לעצטע מאל</th></tr>${rows.map(x => `<tr><td><a href="#/clients/${x.id}">${esc((x.fname || '') + ' ' + (x.lname || ''))}</a></td><td>${esc(x.level)}</td><td class="num">${x.kiosks}</td><td class="num">${x.sessions}</td><td class="num">${mins(x.minutes)}</td><td>${x.first_at ? fmtDT(x.first_at) : '—'}</td><td>${x.last_at ? fmtDT(x.last_at) : '—'}</td></tr>`).join('')}</table>` : '<div class="empty">נאך קיין דאטא. עס הייבט זיך אן ווען די קיאסקן נוצן די נייע פראגראם.</div>'}</div>`;
  return rows;
});
PAGES['r-months'] = root => reportShell(root, 'באנוץ לויטן חודש', 'וויפיל מען האט גענוצט יעדן חודש', () => '', async (f, out) => {
  const r = await api('GET', 'reports/by-month', null, f);
  out.innerHTML = `<div class="card tablewrap">${r.rows.length ? `<table><tr><th>חודש</th><th class="num">אקאונטס</th><th class="num">קיאסקן</th><th class="num">סעסיעס</th><th class="num">צייט</th></tr>${r.rows.map(x => `<tr><td>${esc(x.month)}</td><td class="num">${x.accounts}</td><td class="num">${x.kiosks}</td><td class="num">${x.sessions}</td><td class="num">${mins(x.minutes)}</td></tr>`).join('')}</table>` : '<div class="empty">נאך קיין דאטא. עס הייבט זיך אן ווען די קיאסקן נוצן די נייע פראגראם.</div>'}</div>`;
  return r.rows;
});

// ----- per-computer report -----
PAGES['k-report'] = async (root, id) => {
  const today = new Date().toISOString().slice(0, 10), monthAgo = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const q = JSON.parse(ss.get('kr_' + id) || '{}');
  const load = async () => {
    const f = { from: root.querySelector('[name=from]')?.value || q.from || monthAgo, to: root.querySelector('[name=to]')?.value || q.to || today };
    ss.set('kr_' + id, JSON.stringify(f));
    const d = await api('GET', `kiosks/${id}/report`, null, f);
    const k = d.kiosk, st = d.stats;
    const ver = k.up_to_date ? '<span class="pill ok">אפּ־טו־דעיט</span>' : `<span class="pill warn">אפדעיט נויטיג (${esc(k.app_version || '?')} → ${esc(k.latest_version)})</span>`;
    const status = k.in_use_by ? `<span class="pill b">${ic('user')} ${esc(k.in_use_by)}</span>` : k.online ? '<span class="pill ok">פריי און פארבונדן</span>' : `<span class="pill bad">נישט פארבונדן</span>`;
    root.innerHTML = `<div class="row between"><div><h1>${esc(k.name)}</h1><p class="sub">${esc(k.type_name || '')}${k.room_name ? ' · ' + esc(k.room_name) : ''}${k.location_name ? ' · ' + esc(k.location_name) : ''}</p></div><div class="row"><button class="btn" id="wbtn">${ic('eye')} לעבעדיג זען</button><a class="btn" href="#/kiosks">צוריק</a></div></div>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px">${status} ${ver} <span class="pill">פילטער: ${esc(k.filter_name || 'דיפאלט')}</span> <span class="pill">לעצט געזען: ${k.last_seen ? ago(k.last_seen) : '—'}</span></div>
    <div class="card"><form class="filters" id="kf"><label class="f">פון<input type="date" name="from" value="${f.from}"></label><label class="f">ביז<input type="date" name="to" value="${f.to}"></label><div class="row"><button class="btn p">ווייזן</button></div></form></div>
    <div class="grid g4">
      <div class="card stat"><div class="l">שעות גענוצט</div><div class="n">${mins(st.minutes)}</div><div class="d">${st.sessions} סעסיעס</div></div>
      <div class="card stat"><div class="l">באזונדערע אקאונטס</div><div class="n">${st.accounts}</div><div class="d">וואס האבן זיך אריינגעלאגט</div></div>
      <div class="card stat"><div class="l">געדרוקט</div><div class="n">${st.bw + st.color}</div><div class="d">${st.bw} ש/װ · ${st.color} קאליר</div></div>
      <div class="card stat"><div class="l">קרעדיט גענוצט</div><div class="n">${cr(st.used)}</div><div class="d">אויף דעם קאמפיוטער</div></div>
    </div>
    <div class="row" style="gap:8px;margin:4px 0 14px"><a class="btn s" href="#/r-usage">באנוץ ריפּאָרט ←</a><a class="btn s" href="#/r-logs">כשרות לאג ←</a></div>
    <div class="grid g2">
      <div class="card"><h3>מערסטע קונים דא</h3>${d.topCustomers.length ? `<table><tr><th>קונה</th><th class="num">סעסיעס</th><th class="num">צייט</th></tr>${d.topCustomers.map(c => `<tr><td><a href="#/clients/${c.id}">${esc(c.fname + ' ' + c.lname)}</a></td><td class="num">${c.sessions}</td><td class="num">${mins(c.minutes)}</td></tr>`).join('')}</table>` : '<div class="empty">—</div>'}</div>
      <div class="card tablewrap"><h3>לעצטע סעסיעס</h3>${d.recentSessions.length ? `<table><tr><th>קונה</th><th>אריין</th><th class="num">צייט</th><th>ארויס</th></tr>${d.recentSessions.map(s => `<tr><td><a href="#/clients/${s.client_id}">${esc((s.fname || '') + ' ' + (s.lname || ''))}</a></td><td>${fmtDT(s.started_at)}</td><td class="num">${mins(s.minutes)}</td><td>${s.ended_at ? endName(s.end_reason) : '<span class="pill b">יעצט</span>'}</td></tr>`).join('')}</table>` : '<div class="empty">—</div>'}</div>
    </div>`;
    root.querySelector('#kf').onsubmit = e => { e.preventDefault(); guard(load); };
    const wb = root.querySelector('#wbtn'); if (wb) wb.onclick = () => liveView(k.id, k.name);
  };
  await load();
};

PAGES['r-comparison'] = root => reportShell(root, 'פארגלייך באריכט', 'די תקופה קעגן די זעלבע לענג תקופה פריער', () => '', async (f, out) => {
  const r = await api('GET', 'reports/comparison', null, f);
  const fmt = (row) => row.money ? money(row.cur) : row.cur, fmtp = (row) => row.money ? money(row.prev) : row.prev;
  out.innerHTML = `<div class="card tablewrap"><p class="section-note">יעצט: ${esc(f.from)} ביז ${esc(f.to)} · פריער: ${esc(r.period.prevFrom.slice(0, 10))} ביז ${esc(r.period.prevTo.slice(0, 10))}</p>
  <table><tr><th>קאטעגאריע</th><th class="num">יעצט</th><th class="num">פריער</th><th class="num">ענדערונג</th></tr>${r.rows.map(row => { const ch = row.prev ? Math.round((row.cur - row.prev) / row.prev * 100) : null; return `<tr><td>${esc(row.cat)}</td><td class="num">${fmt(row)}</td><td class="num">${fmtp(row)}</td><td class="num ${ch === null ? '' : ch >= 0 ? 'up' : 'down'}">${ch === null ? '—' : (ch >= 0 ? '▲ ' : '▼ ') + Math.abs(ch) + '%'}</td></tr>`; }).join('')}</table></div>`;
  return r.rows;
});

PAGES['r-logs'] = root => reportShell(root, 'כשרות לאג', 'וואס איז געווען אפן אויף יעדן קאמפיוטער (ווי דער בית הוראה פארלאנגט)', q => `<label class="f">קאמפיוטער<select name="kiosk_id"><option value="">אלע</option>${(S.kiosks || []).map(k => `<option value="${k.id}" ${q.kiosk_id == k.id ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select></label><label class="f">קליענט<input type="text" name="client" value="${esc(q.client || '')}"></label><label class="f">זוכן אין טעקסט<input type="text" name="q" value="${esc(q.q || '')}"></label>`, async (f, out) => {
  const rows = await api('GET', 'reports/logs', null, f);
  out.innerHTML = `<div class="card tablewrap">${rows.length ? `<table><tr><th>ווען</th><th>קאמפיוטער</th><th>קונה</th><th>פראגראם</th><th>טיטל / וועבזייטל</th></tr>${rows.map(l => `<tr><td>${fmtDT(l.at)}</td><td>${esc(l.kiosk_name || '')}</td><td>${l.client_id ? `<a href="#/clients/${l.client_id}">${esc((l.fname || '') + ' ' + (l.lname || ''))}</a>` : '<span class="sub">—</span>'}</td><td>${esc(l.app || '')}</td><td class="ltr" style="text-align:right">${esc(l.url || l.title || '')}</td></tr>`).join('')}</table>` : '<div class="empty">נאך קיין לאג. דער לאג הייבט זיך אן ווען די קאמפיוטערס נוצן די נייע פראגראם.</div>'}</div>`;
  return rows;
});

// ----- printable receipt -----
PAGES['receipt'] = async (root, id) => {
  const r = await api('GET', `payments/${id}/receipt`);
  const cur = r.currency || '$', m = v => cur + Number(v).toFixed(2);
  root.innerHTML = `<div class="row no-print" style="gap:8px;margin-bottom:12px"><button class="btn p" id="rp">${ic('printer')} דרוק</button>${r.client?.email ? `<button class="btn" id="re">${ic('mail')} שיק צו ${esc(r.client.email)}</button>` : ''}<button class="btn" onclick="history.back()">צוריק</button><span id="rmsg"></span></div>
  <div class="receipt" id="rc">
    <div class="r-head"><div class="r-biz">${esc(r.biz.name)}</div>${r.biz.address ? `<div>${esc(r.biz.address)}</div>` : ''}${r.biz.phone ? `<div class="ltr">${esc(r.biz.phone)}</div>` : ''}${r.biz.email ? `<div class="ltr">${esc(r.biz.email)}</div>` : ''}${r.biz.tax_numbers ? `<div class="r-tax">${esc(r.biz.tax_numbers)}</div>` : ''}</div>
    <div class="r-title">קבלה</div>
    <div class="r-meta"><div><span>קבלה נומער</span><b class="ltr">${esc(r.number)}</b></div><div><span>דאטום</span><b>${fmtDT(r.date)}</b></div>${r.client ? `<div><span>קונה</span><b>${esc(r.client.name)}</b></div>` : ''}<div><span>באצאלט מיט</span><b>${esc(r.method)}</b></div></div>
    <table class="r-lines"><tr><th>פריט</th><th class="num">סכום</th></tr><tr><td>${esc(r.item || 'קויף')}</td><td class="num">${m(r.subtotal)}</td></tr></table>
    <div class="r-tot"><div><span>סוב־טאטאל</span><b>${m(r.subtotal)}</b></div>${r.tax ? `<div><span>טעקס${r.tax_percent ? ` (${r.tax_percent}%)` : ''}</span><b>${m(r.tax)}</b></div>` : ''}<div class="r-grand"><span>סך הכל</span><b>${m(r.total)}</b></div></div>
    ${r.biz.tax_numbers ? '' : ''}<div class="r-foot">${esc(S.settings.receipt_footer || '')}</div>
  </div>`;
  root.querySelector('#rp').onclick = () => window.print();
  const re = root.querySelector('#re'); if (re) re.onclick = () => guard(async () => { const x = await api('POST', `payments/${id}/email-receipt`); root.querySelector('#rmsg').innerHTML = x.sent ? '<span class="pill ok">געשיקט</span>' : '<span class="pill warn">אימעיל־שיקן איז נאך נישט אויפגעשטעלט</span>'; });
};

// ----- chat / support inbox -----
PAGES['support'] = async (root) => {
  const view = ss.get('sup_tab') || 'inbox';
  let openClient = null, pollT = null;
  const stop = () => { clearInterval(pollT); pollT = null; };
  window.addEventListener('hashchange', stop, { once: true });
  root.innerHTML = `<h1>${ic('chat')} טשעט / סופּאָרט</h1><p class="sub">רעד מיט קונים, ענטפער אויף הילף, און פיר דעם טשעט־צימער</p>
    <div class="tabs" style="margin-bottom:12px"><a data-sv="inbox" class="${view === 'inbox' ? 'on' : ''}">${ic('building')} אפיס־אינבאקס</a><a data-sv="room" class="${view === 'room' ? 'on' : ''}">${ic('users')} טשעט־צימער</a></div>
    <div id="supbody"></div>`;
  root.querySelectorAll('[data-sv]').forEach(a => a.onclick = () => { ss.set('sup_tab', a.dataset.sv); stop(); route(); });
  const body = root.querySelector('#supbody');
  const convo = (msgs, who) => `<div class="chatbox" id="cbox">${msgs.length ? msgs.slice().reverse().map(m => `<div class="cmsg ${m.sender === 'office' ? 'me' : 'them'}"><span class="cwho">${esc(m.sender === 'office' ? 'אפיס' : (m.sender_name || (m.fname ? m.fname + ' ' + (m.lname || '') : 'קונה')))}${m.scope === 'room' ? ` <button class="cdel" data-del="${m.id}">מעק אויס</button>` : ''}</span><span class="cb">${m.deleted ? '<i>אויסגעמעקט</i>' : esc(m.body)}</span><span class="ct">${fmtDT(m.created_at)}</span></div>`).join('') : '<div class="empty">נאך קיין מעסעדזשעס</div>'}</div>`;

  if (view === 'room') {
    const load = async () => {
      const r = await api('GET', 'messages', null, { scope: 'room' });
      body.innerHTML = `<div class="card">${convo(r.messages)}<form id="rf" class="row" style="gap:8px;margin-top:10px"><input class="inp" id="ri" placeholder="שרייב אין צימער…" style="flex:1"><button class="btn p">שיק</button></form></div>`;
      body.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { await guard(() => api('DELETE', 'messages/' + b.dataset.del)); load(); });
      body.querySelector('#rf').onsubmit = async e => { e.preventDefault(); const i = body.querySelector('#ri'); if (!i.value.trim()) return; await api('POST', 'messages', { scope: 'room', body: i.value.trim() }); i.value = ''; load(); };
      const cb = body.querySelector('#cbox'); if (cb) cb.scrollTop = cb.scrollHeight;
    };
    await load(); pollT = setInterval(load, 4000);
    return;
  }
  // inbox
  const loadThread = async (cid) => {
    openClient = cid;
    const r = await api('GET', 'messages', null, { scope: 'support', client_id: cid });
    const right = root.querySelector('#thread');
    if (right) { right.innerHTML = `${convo(r.messages)}<form id="tf" class="row" style="gap:8px;margin-top:10px"><input class="inp" id="ti" placeholder="ענטפער דעם קונה…" style="flex:1"><button class="btn p">שיק</button></form>`;
      right.querySelector('#tf').onsubmit = async e => { e.preventDefault(); const i = right.querySelector('#ti'); if (!i.value.trim()) return; await api('POST', 'messages', { scope: 'support', client_id: cid, body: i.value.trim() }); i.value = ''; loadThread(cid); };
      const cb = right.querySelector('#cbox'); if (cb) cb.scrollTop = cb.scrollHeight; }
  };
  const load = async () => {
    const r = await api('GET', 'messages/threads');
    const pend = r.pending.length ? `<div class="card" style="border-color:#fc7400"><h3>${ic('bell')} בקשות פאר הילף</h3>${r.pending.map(p => `<div class="row between" style="padding:6px 0;border-bottom:1px solid #eee"><div><b>${esc((p.fname || '') + ' ' + (p.lname || ''))}</b> · ${esc(p.kiosk_name || '')} · בעט: ${{ view: 'נאר זען', control: 'זען און טון', chat: 'טשעט' }[p.mode] || p.mode}</div><div class="row">${p.mode !== 'chat' ? `<button class="btn s p" data-con="${p.kiosk_id}" data-cn="${esc(p.kiosk_name || '')}" data-cm="${p.mode}">פארבינד</button>` : ''}<button class="btn s" data-oth="${p.client_id}">עפֿן טשעט</button></div></div>`).join('')}</div>` : '';
    body.innerHTML = pend + `<div class="supgrid"><div class="card threads"><h3>שמועסן</h3>${r.threads.length ? r.threads.map(t => `<button class="threadrow ${openClient == t.client_id ? 'on' : ''}" data-t="${t.client_id}"><div class="row between"><b>${esc((t.fname || '') + ' ' + (t.lname || ''))}</b>${t.unread ? `<span class="pill b">${t.unread}</span>` : ''}</div><div class="sub" style="font-size:12px">${esc((t.last_body || '').slice(0, 40))}</div></button>`).join('') : '<div class="empty">נאך קיין שמועסן</div>'}</div><div class="card" id="thread"><div class="empty">קלייב א שמועס</div></div></div>`;
    body.querySelectorAll('[data-t]').forEach(b => b.onclick = () => loadThread(+b.dataset.t));
    body.querySelectorAll('[data-oth]').forEach(b => b.onclick = () => loadThread(+b.dataset.oth));
    body.querySelectorAll('[data-con]').forEach(b => b.onclick = () => requestSupportAccess(+b.dataset.con, b.dataset.cn, b.dataset.cm));
    if (openClient) loadThread(openClient);
  };
  await load(); pollT = setInterval(load, 4000);
};

// ----- staff -----
PAGES['users'] = crudPage({
  title: 'ארבעטער', sub: 'ווער קען אריינגיין אין דעם עדמין', res: 'users', addText: 'נייער ארבעטער',
  cols: [{ k: 'fname', l: 'נאמען', fmt: (v, r) => esc(r.fname + ' ' + r.lname) }, { k: 'email', l: 'אימעיל', fmt: v => `<span class="ltr">${esc(v)}</span>` }, { k: 'role', l: 'ראלע', fmt: v => v === 'admin' ? '<span class="pill b">אדמין</span>' : 'ארבעטער' }, { k: 'location_id', l: 'לאקאציע', fmt: v => esc(nameOf('locations', v)) }, { k: 'active', l: 'אקטיוו', fmt: yes }],
  fields: [{ k: 'fname', l: 'ערשטער נאמען' }, { k: 'lname', l: 'לעצטער נאמען' }, { k: 'email', l: 'אימעיל', type: 'email', ltr: 1 }, { k: 'password', l: 'פּאַסוואָרט', type: 'password', help: 'ביי רעדאגירן: לאז ליידיג כדי נישט צו טוישן' }, { k: 'role', l: 'ראלע', type: 'select', empty: false, opts: [{ v: 'staff', t: 'ארבעטער' }, { v: 'admin', t: 'אדמין (אלעס)' }] }, { k: 'location_id', l: 'לאקאציע', type: 'select', opts: opt('locations') }, { k: 'active', l: 'אקטיוו', type: 'bool', def: 1 }],
});

// ---- settings navigation: main sidebar stays, a second panel (flyout) shows settings pages (BB-Labels style) ----
const CATS = [
  ['business', 'געשעפט און געלט', ['biz', 'pay', 'receipts', 'office']],
  ['customers', 'קונים', ['login', 'cleanup', 'selfedit', 'forgot', 'nopass']],
  ['kiosks', 'קיאסק קאמפיוטערס', ['filter', 'cash', 'emergency', 'kscreen']],
  ['kashrus', 'כשרות און אויפזיכט', ['kashrus']],
  ['comm', 'קאמוניקאציע', ['chat', 'voip']],
  ['admin', 'אדמין און זיכערהייט', ['adminlogin']],
];
const SEC_LABELS = {
  biz: 'געשעפט', pay: 'צאלונגען', receipts: 'קבלות', office: 'אפיס קאנטאקט',
  login: 'לאגן זיך אריין', cleanup: 'ארויסלאגן און ריינמאכן', selfedit: 'קונה טוישט פרטים', forgot: 'פארגעסן פּאַסוואָרט', nopass: 'קונים אן פּאַסוואָרט',
  filter: 'פילטער לויט IP', cash: 'קעש מאשין', emergency: 'עמערדזשענסי קאָד', kscreen: 'קיאסק סקרין',
  kashrus: 'כשרות און אויפזיכט', chat: 'טשעט און סופּאָרט', voip: 'voip.ms', adminlogin: 'אריינגיין אין עדמין',
};
// main sidebar = a short list of MAIN categories; clicking one drills into it (second panel)
function catOf(p) { return ROUTE2CAT[p || ''] !== undefined ? ROUTE2CAT[p || ''] : ''; }
function renderSide(p) {
  const side = document.getElementById('side'); if (!side) return;
  if (!side.dataset.built) {
    side.dataset.built = '1';
    const link = m => { const t = m.children ? m.children[0][0] : (m.route || ''); return `<a href="#/${t}" data-cat="${m.id}"><span class="i">${sic(MENU_IC[m.id] || 'home')}</span>${m.label}</a>`; };
    side.innerHTML = `<div class="brand"><img src="${window.LOGO_DARK || ''}" alt="Right Click Kiosk"></div><div class="snav">` +
      MENU_GROUPS.map(([g, ids]) => `<div class="ngrp">${g ? `<span>${g}</span>` : ''}${ids.map(id => MENU.find(m => m.id === id)).filter(Boolean).map(link).join('')}</div>`).join('') +
      `</div><div class="sfoot"><div>${esc(S.user ? S.user.fname + ' ' + S.user.lname : '')}</div><button type="button" class="langb" data-notr onclick="pfSetLang(window.pfLang==='en'?'yi':'en')">${window.pfLang === 'en' ? 'אידיש' : 'English'}</button></div>`;
  }
  const cat = catOf(p);
  side.querySelectorAll('[data-cat]').forEach(a => a.classList.toggle('on', a.dataset.cat === cat));
  const m = MENU.find(x => x.id === cat), r = location.hash.replace(/^#\/?/, '');
  const child = m && m.children ? (m.children.find(([cr]) => cr === r) || m.children.find(([cr]) => cr.split('/')[0] === (p || ''))) : null;
  const t = document.getElementById('ttl'); if (t) t.textContent = child ? child[1] : (m ? m.label : '');
}
// second panel (flyout) next to the main sidebar — shows the chosen category's items
function renderSide2(p) {
  const el = document.getElementById('side2'); if (!el) return;
  const m = MENU.find(x => x.id === catOf(p));
  if (!m || !m.children) { el.className = 'side2'; el.innerHTML = ''; return; }
  const route = location.hash.replace(/^#\/?/, '');
  let activeR = route; if (route === m.id) activeR = m.children[0][0];
  el.className = 'side2 show';
  el.innerHTML = `<div class="s2head">${m.label}</div>` +
    (m.children.length > 7 ? `<div class="s2search"><input id="s2q" placeholder="זוכן..."></div>` : '') +
    `<div class="s2list">${m.children.map(([r, l]) => `<a href="#/${r}" class="s2item${r === activeR ? ' on' : ''}" data-terms="${l.replace(/"/g, '')}"><span class="s2t">${l}</span></a>`).join('')}</div>`;
  const q = el.querySelector('#s2q');
  if (q) q.oninput = () => { const v = q.value.trim().toLowerCase(); el.querySelectorAll('.s2item').forEach(a => { a.style.display = (!v || a.dataset.terms.toLowerCase().includes(v)) ? '' : 'none'; }); };
}
PAGES['settings'] = async (root, sub) => {
  const s = await api('GET', 'settings');
  const __ac = CATS.some(c => c[0] === sub) ? sub : CATS[0][0];
  const catLabel = (CATS.find(c => c[0] === __ac) || CATS[0])[1];
  const sec = (key, cat, t, note, html) => `<div class="set-sec${__ac === cat ? ' show' : ''}" data-cat="${cat}" id="set-${key}"><div class="card"><h3>${t}</h3>${note ? `<p class="section-note">${note}</p>` : ''}${html}</div></div>`;
  const F = (k, l, type, extra = {}) => field({ k, l, type, ...extra }, s[k]);
  const regFields = [['fname', 'ערשטער נאמען'], ['lname', 'לעצטער נאמען'], ['phone', 'טעלעפאן'], ['email', 'אימעיל'], ['address', 'אדרעס'], ['city', 'שטאט']];
  root.innerHTML = `<h1>סעטינגס — ${catLabel}</h1><p class="sub">קלייב א קאטעגאריע אין דער זייט</p><div id="sf">
  ${sec('biz','business','געשעפט', '', `<div class="grid g3">${F('store_name', 'נאמען פון געשעפט')}${F('store_email', 'אימעיל', 'email', { ltr: 1 })}${F('tax_percent', 'טעקס %', 'number')}${F('currency', 'געלט צייכן')}${F('credit_name', 'וויאזוי רופט מען "קרעדיט"')}${F('timezone', 'צייט זאנע', 'select', { empty: false, opts: ['America/Toronto', 'America/New_York', 'Europe/London', 'Asia/Jerusalem'].map(x => ({ v: x, t: x })) })}</div>`)}
  ${sec('adminlogin','admin','אריינגיין אין עדמין', 'ווען דאס איז אויסגעשאלטן, קען יעדער וואס האט דעם לינק אריינגיין אן א פּאַסוואָרט. קודם לייג צו א ארבעטער מיט א פּאַסוואָרט, דערנאך שאלט עס אן.', `${F('require_login', 'פארלאנג אימעיל און פּאַסוואָרט צו אריינגיין', 'bool')}`)}
  ${sec('login','customers','קונים – לאגן זיך אריין', 'וויאזוי קונים לאגן זיך אריין אויף די קאמפיוטערס', `<div class="grid g3">${F('login_with', 'לאגן מיט', 'select', { empty: false, opts: [{ v: 'phone_or_email', t: 'טעלעפאן אדער אימעיל' }, { v: 'phone', t: 'נאר טעלעפאן' }, { v: 'email', t: 'נאר אימעיל' }] })}<div>${F('allow_self_register', 'מען קען זיך אליין רעדזשיסטרירן ביים קאמפיוטער', 'bool')}</div><div>${F('allow_unverified_login', 'מען קען לאגן אן באשטעטיגן דעם טעלעפאן', 'bool')}</div><div>${F('multi_login', 'איין אקאונט קען זיין אריינגעלאגט אויף עטלעכע קאמפיוטערס אויף איין מאל (יעדער קאמפיוטער רעכנט באזונדער)', 'bool')}</div><div>${F('reset_password_by_email', 'מען קען טוישן פּאַסוואָרט דורך אימעיל', 'bool')}</div></div>
    <div class="grid g2" style="margin-top:12px"><div><b>וואס מוז מען אריינשרייבן ביים רעדזשיסטרירן</b><div class="chips" style="margin-top:6px">${regFields.map(([k, l]) => `<label class="chk"><input type="checkbox" data-req value="${k}" ${(s.register_required || []).includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>
    <div><b>וואס ווייזט מען ביים רעדזשיסטרירן</b><div class="chips" style="margin-top:6px">${regFields.map(([k, l]) => `<label class="chk"><input type="checkbox" data-show value="${k}" ${(s.register_shown || []).includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div></div></div>`)}
  ${sec('cleanup','customers','ארויסלאגן און ריינמאכן', 'וואס פאסירט ווען א קונה לאגט זיך ארויס, כדי דער נעקסטער זאל גארנישט זען', `<div class="grid g2">${F('logout_mode', 'ארויסלאגן', 'select', { empty: false, opts: [{ v: 'warn', t: 'ווייזן די ווארענונג (איין מאל)' }, { v: 'none', t: 'גלייך ארויס, אן פרעגן' }] })}${F('low_credit_warning_min', 'ווארענען ווען ס׳בלייבט אזויפיל מינוט', 'number')}</div>
    ${F('logout_warning_text', 'ווארענונג טעקסט', 'textarea')}
    <div class="grid g2" style="margin-top:10px"><div>${F('cleanup_files', 'אויסמעקן אלע פיילס (Downloads, Desktop, Documents, סקענס)', 'bool')}</div><div>${F('cleanup_browsers', 'אויסמעקן בראוזערס (היסטאריע, לאגינס, Gmail, פּאַסוואָרטן)', 'bool')}</div><div>${F('cleanup_clipboard', 'אויסמעקן וואס איז קאפּירט (Copy)', 'bool')}</div><div>${F('cleanup_print_queue', 'אויסמעקן פּרינטס וואס ווארטן', 'bool')}</div></div>`)}
  ${sec('pay','business','צאלונגען', 'וועלכע פירמע נעמט קרעדיט קארטלעך. מען קען עס שפעטער טוישן.', `<div class="grid g3">${F('payment_provider', 'קארטל פירמע', 'select', { empty: false, opts: [{ v: 'none', t: 'נאך נישט אויסגעקליבן' }, ...(window.DEMO_NOTE ? [{ v: 'demo', t: 'פארויסקוק (נישט אמת׳דיג)' }] : []), { v: 'stripe', t: 'Stripe' }, { v: 'helcim', t: 'Helcim' }, { v: 'square', t: 'Square' }, { v: 'cardknox', t: 'Cardknox' }, { v: 'usaepay', t: 'USAePay' }] })}${F('processor_fee_percent', 'וויפיל % די קארטל פירמע נעמט', 'number')}${F('processor_fee_fixed', 'און וויפיל $ א צאלונג', 'number')}</div>
    <div style="margin-top:10px">${F('kiosk_store', 'קונים קענען קויפן פעקעדזשעס אליין אויפ׳ן קאמפיוטער', 'bool')}</div>
    <div style="margin-top:10px"><b>וועלכע וועגן צו צאלן ווייזט מען</b><div class="chips" style="margin-top:6px">${['cash', 'card', 'giftcard', 'other'].map(m => `<label class="chk"><input type="checkbox" data-pm value="${m}" ${(s.payment_methods || []).includes(m) ? 'checked' : ''}> ${payName(m)}</label>`).join('')}</div></div>`)}
  ${sec('filter','kiosks','פילטער לויט IP אדרעס', 'יעדער פילטער־לעוועל האט אן אייגענעם IP אדרעס ביי יעדן קאמפיוטער (פון Meshimer). ווען א קונה לאגט זיך אריין, טוישט דער קאמפיוטער זיין IP צו דעם לעוועל פון יענעם קונה. די IP אדרעסן שטעלט מען ביי יעדן קאמפיוטער, און די נעץ־פרטים ביי דער לאקאציע.', `<div class="grid g2"><div>${F('filter_levels_enabled', 'פילטער־לעוועלס זענען אנגעשאלטן', 'bool')}</div>${F('filter_change_mode', 'ווער קען טוישן דעם פילטער', 'select', { empty: false, opts: [{ v: 'once', t: 'דער קונה קלייבט איין מאל (ביים עפענען), דערנאך נאר דורך׳ן אפיס' }, { v: 'anytime', t: 'דער קונה קען אלעמאל אליין טוישן' }, { v: 'office', t: 'נאר דורך׳ן אפיס' }] })}</div>`)}
  ${sec('selfedit','customers','קונה טוישט אליין זיינע פרטים', 'ווען א קונה איז אריינגעלאגט, קען ער אליין טוישן זיין נאמען, אימעיל, טעלעפאן, אדרעס און קארטל.', `${F('self_edit_profile', 'לאזן א קונה טוישן זיינע אייגענע פרטים ביים קאמפיוטער', 'bool')}`)}
  ${sec('forgot','customers','פארגעסן פּאַסוואָרט', 'וויאזוי א קונה קען איבערמאכן זיין פּאַסוואָרט ביים קאמפיוטער. (אימעיל/טעקסט שיקן דארף א שיק־פירמע וואס איז נאך נישט אויסגעקליבן.)', `<div class="grid g3"><div>${F('reset_by_email', 'דורך א קאָד אין אימעיל', 'bool')}</div><div>${F('reset_by_sms', 'דורך א קאָד אין טעקסט (SMS)', 'bool')}</div><div>${F('reset_by_card', 'דורך די לעצטע 4 ציפערן פון קארטל', 'bool')}</div></div>`)}
  ${sec('cash','kiosks','קעש מאשין', 'דער טעקסט וואס ווייזט זיך ביי א רעגולערן קאמפיוטער ווען א קונה האט נישט קיין קרעדיט – וואו צו צאלן קעש.', `${F('cash_hint', 'טעקסט פאר קעש־צאלן')}`)}
  ${sec('emergency','kiosks','עמערדזשענסי קאָד', 'מיט דעם קאָד קען מען אויפשליסן א קאמפיוטער, ריסטארטן, אדער אראפנעמען די סיסטעם – אויך אן אינטערנעט. אויפ׳ן לאגין סקרין דריק Ctrl + Shift + Alt + A.', `<div class="grid g2"><label class="f">נייער קאָד (4–10 ציפערן)<input type="password" name="emergency_code" inputmode="numeric" placeholder="${s.has_emergency_code ? '•••• (שוין געשטעלט – לאז ליידיג)' : 'נאך נישט געשטעלט'}"></label><div>${F('offline_login', 'אן אינטערנעט: לאזן אריין קונים וואס זענען שוין געווען אויף דעם קאמפיוטער', 'bool')}</div></div>`)}
  ${sec('nopass','customers','קונים אן פּאַסוואָרט', 'קונים וואס זענען געקומען פון דער אלטער סיסטעם האבן נאך נישט קיין פּאַסוואָרט. דו קענסט עס מאכן ביים קליענט ← רעדאגירן.', `${F('first_password_self', 'לאזן א קונה אן פּאַסוואָרט אליין מאכן איינעם ביים קאמפיוטער (ווארענונג: ווער עס ווייסט זיין טעלעפאן קען דאס טון)', 'bool')}`)}
  ${sec('kashrus','kashrus','כשרות און אויפזיכט', 'דער קאמפיוטער פארשרייבט וואס עס איז געווען אפן (ווי דער בית הוראה פארלאנגט). די לאג זעט מען אונטער ריפּאָרטן ← כשרות לאג.', `<div class="grid g2"><div>${F('kashrus_log', 'פארשרייבן א כשרות לאג אויף יעדן קאמפיוטער', 'bool')}</div><div>${F('monitor_notice_on', 'ווייזן א מעלדונג אויפן סקרין אז דער קאמפיוטער ווערט אויפגעהיט', 'bool')}</div></div>${F('monitor_notice', 'דער טעקסט פון דער מעלדונג')}
    <div class="grid g2" style="margin-top:10px"><label class="f">משגיח־קאָד פאר שטיל־צוקוקן (4–10 ציפערן)<input type="password" name="monitor_code" inputmode="numeric" placeholder="${s.has_monitor_code ? '•••• (שוין געשטעלט – לאז ליידיג)' : 'נאך נישט געשטעלט'}"></label><div class="section-note" style="align-self:center">מיט דעם קאָד קען דער משגיח זען א קאמפיוטער לעבעדיג, שטיל און נאר־זען. (דרוק "לעבעדיג זען" ביי א קאמפיוטער.)</div></div>`)}
  ${sec('office','business','אפיס קאנטאקט', 'דער טעלעפאן און אימעיל פונעם אפיס. דאס ווייזט זיך אויפן לאגין סקרין פאר א קונה וואס דארף הילף, און ווערט גענוצט פאר סופּאָרט.', `<div class="grid g2"><label class="f">אפיס טעלעפאן<input type="text" name="store_phone" class="ltr" value="${esc(s.store_phone || '')}" placeholder="450-555-0100"></label><label class="f">סופּאָרט אימעיל<input type="email" name="support_email" class="ltr" value="${esc(s.support_email || '')}"></label></div>`)}
  ${sec('receipts','business','קבלות', 'די פרטים וואס ווייזן זיך אויף א קבלה. יעדע קויף באקומט א קבלה־נומער, און מען קען זי דרוקן אדער שיקן.', `<div class="grid g2"><label class="f">געשעפט נאמען (אויף דער קבלה)<input type="text" name="biz_name" value="${esc(s.biz_name || '')}" placeholder="${esc(s.kiosk_title || 'Right Click')}"></label><label class="f">אדרעס<input type="text" name="biz_address" value="${esc(s.biz_address || '')}"></label><label class="f">טעקס נומערן (TPS/TVQ)<input type="text" name="biz_tax_numbers" class="ltr" value="${esc(s.biz_tax_numbers || '')}"></label><label class="f">קבלה־נומער פּרעפיקס<input type="text" name="receipt_prefix" class="ltr" value="${esc(s.receipt_prefix || '')}" placeholder="למשל RC-"></label></div><label class="f">אונטערשטע שורה (דאנק)<input type="text" name="receipt_footer" value="${esc(s.receipt_footer || '')}"></label><div>${F('receipt_auto_email', 'שיק אויטאמאטיש א קבלה אויפן אימעיל ביים קויפן (דארף אן אימעיל־שיק־פירמע)', 'bool')}</div>`)}
  ${sec('chat','comm','טשעט און סופּאָרט', 'קונים קענען טשעטן און בעטן הילף פונעם אפיס.', `<div class="grid g3"><div>${F('chat_enabled', 'טשעט איז אנגעשאלטן', 'bool')}</div><div>${F('chat_room_enabled', 'טשעט־צימער פאר אלע קונים', 'bool')}</div><div>${F('support_access_enabled', 'קונים קענען בעטן סופּאָרט־עקסעס', 'bool')}</div></div>`)}
  ${sec('voip','comm','voip.ms (טעקסט און פאון)', 'צו שיקן טעקסט (פאר פארגעסן־פּאַסוואָרט) און פאר דער פאון־סיסטעם. שרייב אריין דיינע voip.ms פרטים.', `<div class="grid g2"><label class="f">voip.ms API יוזער (אימעיל)<input type="text" name="voipms_user" class="ltr" value="${esc(s.voipms_user || '')}"></label><label class="f">voip.ms API פּאַסוואָרט<input type="password" name="voipms_pass" class="ltr" placeholder="${s.voipms_pass ? '•••• (שוין געשטעלט)' : ''}"></label><label class="f">דיין voip.ms נומער (DID)<input type="text" name="voipms_did" class="ltr" value="${esc(s.voipms_did || '')}" placeholder="4385550000"></label>${F('sms_provider', 'שיק טעקסט דורך', 'select', { empty: false, opts: [{ v: 'none', t: 'נישט אנגעשאלטן' }, { v: 'voipms', t: 'voip.ms' }] })}</div><label class="f">IVR קוד פאר דער פאון־סיסטעם<input type="text" name="ivr_key" class="ltr" value="${esc(s.ivr_key || '')}" placeholder="א סוד־ווארט"></label><div class="section-note">די פאון־סיסטעם ליינט: וויפיל שעות (<span class="ltr">/api/ivr/balance?key=...&phone=...</span>) און וועלכע קיוביקל איז פריי (<span class="ltr">/api/ivr/availability?key=...</span>).</div>`)}
  ${sec('kscreen','kiosks','קיאסק סקרין', 'וואס דער קונה זעט אויפן קאמפיוטער', `<div class="grid g2">${F('kiosk_title', 'קעפל אויפן לאגין סקרין')}${F('inactive_message', 'מעסעדזש ווען צו')}</div>${F('terms_text', 'כללים (וואס דער קונה מוז מסכים זיין)', 'textarea')}${F('daily_summary_email', 'שיקן א טעגליכן סך־הכל אימעיל', 'bool')}`)}
  </div><button class="btn p" id="saves">היט אפ סעטינגס</button>`;
  root.querySelector('#saves').onclick = () => guard(async () => {
    const b = root.querySelector('#sf'); const out = {};
    b.querySelectorAll('[name]').forEach(e => { out[e.name] = e.type === 'checkbox' ? e.checked : (e.type === 'number' ? +e.value : e.value); });
    if (!out.emergency_code) delete out.emergency_code;
    if (!out.monitor_code) delete out.monitor_code;
    if (!out.voipms_pass) delete out.voipms_pass;
    out.register_required = [...b.querySelectorAll('[data-req]:checked')].map(x => x.value);
    out.register_shown = [...b.querySelectorAll('[data-show]:checked')].map(x => x.value);
    out.payment_methods = [...b.querySelectorAll('[data-pm]:checked')].map(x => x.value);
    S.settings = await api('PUT', 'settings', out); toast('געהיטן');
  });
};

// ----- customer home screen apps -----
const APP_ICONS = ['gmail', 'outlook', 'mail', 'google', 'chrome', 'word', 'excel', 'powerpoint', 'pdf', 'docs', 'drive', 'zoom', 'scan', 'folder', 'usb', 'print', 'web', 'bank', 'gov', 'shop', 'app'];
PAGES['apps'] = async (root) => {
  await crudPage({
    title: 'אפּס אויף דעם קונה׳ס היים־סקרין', sub: 'וואס דער קונה זעט ווען ער לאגט זיך אריין. א קליק עפנט די אמת׳ע פראגראם אדער וועבזייטל.', res: 'shortcuts', addText: 'נייע אפּ',
    cols: [{ k: 'name', l: 'נאמען' }, { k: 'tab_id', l: 'גרופע', fmt: v => esc((S.lk.shortcut_tabs || []).find(t => t.id == v)?.name || '') }, { k: 'kind', l: 'סארט', fmt: v => v === 'app' ? 'פראגראם' : 'וועבזייטל' }, { k: 'target', l: 'וואו', fmt: v => `<span class="ltr">${esc(v)}</span>` }, { k: 'active', l: 'אקטיוו', fmt: yes }],
    fields: [{ k: 'name', l: 'נאמען' }, { k: 'tab_id', l: 'גרופע', type: 'select', opts: opt('shortcut_tabs') }, { k: 'kind', l: 'סארט', type: 'select', empty: false, opts: [{ v: 'url', t: 'וועבזייטל' }, { v: 'app', t: 'פראגראם אויפ׳ן קאמפיוטער' }] }, { k: 'target', l: 'אדרעס / פראגראם', ltr: 1, help: 'למשל https://mail.google.com אדער winword.exe' }, { k: 'icon', l: 'בילדל', type: 'select', empty: false, opts: APP_ICONS.map(x => ({ v: x, t: x })) }, { k: 'sort', l: 'סדר', type: 'number', def: 0 }, { k: 'active', l: 'אקטיוו', type: 'bool', def: 1 }],
  })(root);
  const div = document.createElement('div'); root.appendChild(div);
  await crudPage({ title: 'גרופעס', res: 'shortcut_tabs', addText: 'נייע גרופע', cols: [{ k: 'name', l: 'נאמען' }, { k: 'sort', l: 'סדר', num: 1 }], fields: [{ k: 'name', l: 'נאמען' }, { k: 'sort', l: 'סדר', type: 'number', def: 0 }] })(div);
};

PAGES['program'] = async (root) => {
  const app = await api('GET', 'app');
  const base = window.DEMO_NOTE ? 'https://right-click-kiosk.9680762.workers.dev' : location.origin;
  root.innerHTML = `<h1>דער פראגראם אויף די קאמפיוטערס</h1><p class="sub">ווערסיע ${esc(app.version)} · די קאמפיוטערס אפדעיטן זיך אליין יעדע נאכט</p>
  <div class="card"><h3>אינסטאלירן אויף א נייעם קאמפיוטער</h3><ol style="line-height:1.9;margin:0;padding-inline-start:20px">
    <li>אין <a href="#/kiosks">קאמפיוטערס</a>, לייג צו דעם קאמפיוטער און קאפּיר זיין <b>שליסל</b>.</li>
    <li>אויף יענעם קאמפיוטער, לאג זיך אריין אלס <b>אדמין</b> פון Windows.</li>
    <li>דריק רעכטן קליק אויפ׳ן Start קנעפּל ← <b>Terminal (Admin)</b> אדער <b>PowerShell (Admin)</b>.</li>
    <li>קאפּיר דאס אריין און דריק Enter:<pre class="ltr" style="background:#f2f4f8;padding:10px;border-radius:8px;white-space:pre-wrap;user-select:all">irm ${esc(base)}/install.ps1 | iex</pre></li>
    <li>ער פרעגט פאר׳ן שליסל און פאר אן עמערדזשענסי קאָד. נאכדעם שטעלט ער אלעס אויף און ריסטארט.</li></ol></div>
  <div class="card"><h3>אראפנעמען די סיסטעם</h3><ul style="line-height:1.9;margin:0;padding-inline-start:20px">
    <li><b>פון דא:</b> <a href="#/kiosks">קאמפיוטערס</a> ← באפעלן ← "אראפנעמען די סיסטעם".</li>
    <li><b>ביים קאמפיוטער:</b> אויפ׳ן לאגין סקרין דריק <b>Ctrl + Shift + Alt + A</b>, שרייב דעם עמערדזשענסי קאָד ← "אראפנעמען די סיסטעם". דאס ארבעט אויך אן אינטערנעט.</li>
    <li>נאר אויפשליסן פאר אביסל ארבעט (ביז דער נעקסטער ריסטארט): דער זעלבער וועג ← "אויפשליסן".</li></ul></div>
  <div class="card"><h3>וואס דער פראגראם טוט</h3><ul style="line-height:1.9;margin:0;padding-inline-start:20px">
    <li>שטארט מיט Windows, אליין, אויך נאך אויסלעשן דעם קאמפיוטער. אויב איינער פארמאכט אים, קומט ער צוריק אין 2 סעקונדעס.</li>
    <li>פארשליסט: קיין Task Manager, PowerShell, cmd, רעגיסטרי, Windows קנעפּל, Alt+Tab, אדער טוישן יוזער.</li>
    <li>יעדער פּרינט ווערט געציילט (בלעטער, קאפּיעס, קאליר) איידער ער גייט ארויס. אן גענוג קרעדיט ווערט ער נישט געדרוקט.</li>
    <li>טוישט דעם IP אדרעס לויט דעם קונה׳ס פילטער־לעוועל.</li>
    <li>נאך יעדן קונה: מעקט אויס פיילס, בראוזערס, לאגינס, Office אקאונטס, וואס איז קאפּירט, און פּרינטס.</li>
    <li>אן אינטערנעט: ארבעט ווייטער, ציילט אליין, און שיקט אלעס ווען דער אינטערנעט קומט צוריק.</li>
    <li>יעדע נאכט (אין דער צייט וואס דו שטעלסט ביים קאמפיוטער): Windows אפדעיטס, אפדעיט פון דעם פראגראם, ריסטארט.</li></ul></div>`;
};

// ----- coming next -----
const SOON = [
  ['נאך פאר די קאמפיוטערס', ['Remote Windows Apps', 'App Log Viewer', 'Android פראגראם + Android Apps (שפעטער)']],
  ['צאלונגען', ['פארבינדן מיט דער קארטל פירמע וואס דו קלייבסט (די קראָם אויפ׳ן קאמפיוטער איז שוין גרייט)', 'אויטא־באנייען פון סובסקריפּשאנס', 'קרעדיט קארטלעך פון קליענטן (Search Cards)']],
  ['גיפט־קארדס און קופּאָנס', ['Gift Cards, Printing, History', 'Coupons, Coupon Subscribers']],
  ['קאסע (POS)', ['Invoices, Orders', 'Products, Categories, Brands, Products Report', 'Cafeteria Products', 'Cash Register Users / Report', 'POS Settings', 'Tax / Tax Exempt / Simplified / Comparison Reports']],
  ['רעקלאמעס', ['Screen Ads, Advertisements, Ad Categories, Ad Comments', 'Login Popups, Login Ads, Login Ads Placement']],
  ['טירן', ['2N טירן: Profiles, 24 Hours Access Keys, Access Logs']],
  ['בוקינגס', ['Kiosk Bookings מיט טיר־PIN', 'Kiosk Rooms מאפּע']],
  ['נאך', ['Kiosk Rewards (באלוינונגען)', 'Support Messages + Support Types', 'Tasks', 'Newsletter + Templates + Subscriptions', 'Clients CSV', 'Companies, Free Accounts', 'User Responsibilities + Logs', 'FAQs', 'Backups', 'Covid Forms / Cleaning Logs', 'My Sites']],
];
PAGES['soon'] = async (root) => {
  root.innerHTML = `<h1>קומט אין די נעקסטע שטאפלען</h1><p class="sub">אלעס פון דיין ליסטע וואס איז נאך נישט געבויט אין דעם ערשטן ווערסיע</p><div class="grid g2">${SOON.map(([t, items]) => `<div class="soon"><b>${t}</b><ul style="margin:8px 0 0;padding-inline-start:18px">${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('')}</div>`;
};

// ---------- shell ----------
// BB Labels look: icons and group headers for the main sidebar
const SIDE_IC = {
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6"/><path d="M12 17h.01"/>',
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.6c2.4.3 4.2 2 4.8 5"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
  chat: '<path d="M4 5h16v11H8l-4 4z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  out: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1h5"/>',
  screen: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 20h10"/>',
};
const sic = (n, sz = 18) => `<svg class="svgi" viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SIDE_IC[n] || ''}</svg>`;
const MENU_GROUPS = [['', ['']], ['קליענטן', ['clients']], ['קיאסק', ['kiosk']], ['', ['reports', 'support']], ['', ['settings']]];
const MENU_IC = { '': 'home', clients: 'users', kiosk: 'monitor', reports: 'chart', support: 'chat', settings: 'gear' };
const MENU = [
  { id: '', label: 'דעשבאָרד', route: '' },
  { id: 'clients', label: 'קליענטן', children: [['clients', 'קליענטן־ליסטע'], ['packages', 'קרעדיט־פּעקעדזשעס'], ['subscriptions', 'סובסקריפּשאנס']] },
  { id: 'kiosk', label: 'קיאסק', children: [['kiosks', 'קאמפיוטערס'], ['printers', 'פּרינטערס'], ['types', 'סארטן און פּרייזן'], ['apps', 'אפּס אויפ׳ן היים־סקרין'], ['filters', 'פילטער־לעוועלס'], ['schedules', 'אפן שעה'], ['locations', 'לאקאציעס און צימערן'], ['program', 'פּראגראם און אינסטאלירן'], ['screen', 'קונה׳ס סקרין (פארויסקוק)']] },
  { id: 'reports', label: 'ריפּאָרטן', children: [['r-payments', 'צאלונגען'], ['r-levels', 'איבערבליק לויט לעוועל'], ['r-kiosks', 'לויט קיאסק'], ['r-users', 'לויט אקאונט'], ['r-months', 'לויטן חודש'], ['r-sessions', 'סעסיעס'], ['r-usage', 'באנוץ (מינוט/פּרינט)'], ['r-comparison', 'פארגלייך'], ['r-credits', 'קרעדיט־היסטאריע'], ['r-renew', 'אויטא־באנייען'], ['r-activity', 'ארבעטער־אקטיוויטעט'], ['r-logs', 'כשרות־לאג']] },
  { id: 'support', label: 'טשעט / סופּאָרט', route: 'support' },
  { id: 'settings', label: 'סעטינגס', children: [...CATS.map(c => ['settings/' + c[0], c[1]]), ['users', 'ארבעטער'], ['soon', 'קומט באלד']] },
];
const ROUTE2CAT = {};
MENU.forEach(m => { if (m.children) m.children.forEach(([r]) => { ROUTE2CAT[r.split('/')[0]] = m.id; }); else ROUTE2CAT[m.route || ''] = m.id; });
async function loadLookups() { S.lk = await api('GET', 'lookups'); }
function logoutLocal() { S.token = null; S.user = null; store.set('rck_token', null); renderLogin(); }

async function renderSetup(msg) {
  document.getElementById('root').innerHTML = `<div class="login-wrap"><form class="login" id="sf"><img src="${window.LOGO_DARK || ''}" alt="Right Click Kiosk" style="width:200px;margin:0 auto">
    <div style="font-weight:700;text-align:center">ערשטע מאל – שטעל אויף דיין עדמין</div><div class="sub" style="margin:0;text-align:center">קלייב אויס דיין אימעיל און פּאַסוואָרט. נאר דו וועסט עס וויסן.</div>
    <label class="f">נאמען<input type="text" name="fname"></label><label class="f">אימעיל<input type="email" name="email" class="ltr"></label><label class="f">פּאַסוואָרט (כאטש 8 אותיות)<input type="password" name="password"></label><label class="f">נאכאמאל דער פּאַסוואָרט<input type="password" name="password2"></label>
    ${msg ? `<div class="pill bad">${esc(msg)}</div>` : ''}<button class="btn p">שטעל אויף</button></form></div>`;
  $('#sf').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    if (f.password !== f.password2) return renderSetup('די צוויי פּאַסוואָרטן זענען נישט די זעלבע');
    const r = await window.API('POST', '/api/setup', f, {}, {});
    if (r.status !== 200) return renderSetup(r.data.error);
    renderLogin();
  };
}
function renderLogin(msg) {
  document.getElementById('root').innerHTML = `${window.DEMO_NOTE || ''}<div class="login-wrap"><form class="login" id="lf"><img src="${window.LOGO_DARK || ''}" alt="Right Click Kiosk" style="width:200px;margin:0 auto"><div class="sub" style="margin:0;text-align:center">לאג זיך אריין אין עדמין</div>
    <label class="f">אימעיל<input type="email" name="email" class="ltr" value="${esc(window.DEMO_LOGIN?.email || '')}"></label><label class="f">פּאַסוואָרט<input type="password" name="password" value="${esc(window.DEMO_LOGIN?.password || '')}"></label>
    ${msg ? `<div class="pill bad">${esc(msg)}</div>` : ''}<button class="btn p">אריין</button></form></div>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const r = await window.API('POST', '/api/login', f, {}, {});
    if (r.status !== 200) return renderLogin(r.data.error);
    S.token = r.data.token; S.user = r.data.user; store.set('rck_token', S.token); start();
  };
}
async function start() {
  try { const me = await api('GET', 'me'); S.user = me.user; } catch { return renderLogin(); }
  S.settings = await api('GET', 'settings'); await loadLookups();
  document.getElementById('root').innerHTML = `${window.DEMO_NOTE || ''}<div class="app"><nav class="side" id="side"></nav><div class="side2" id="side2"></div>
    <div class="main"><header class="top"><div class="tz1"><h1 id="ttl"></h1><button class="tb tbh" id="helpBtn" type="button" title="שטיצע" aria-label="שטיצע" hidden>${sic('help', 18)}</button></div>
    <div class="tz2"><div class="gsw">${sic('search', 16)}<input id="gs" placeholder="זוך א קליענט: נאמען, טעלעפאן, אימעיל" autocomplete="off" dir="auto"></div></div>
    <div class="tz3"><a class="tb tbn" href="#/clients/new">${sic('plus', 17)}<span>נייער קליענט</span></a><a class="tb" href="#/screen">${sic('screen', 17)}<span>קונה׳ס סקרין</span></a><button class="tb" id="lo" type="button">${sic('out', 16)}<span>ארויסלאגן</span></button></div></header>
    ${S.settings.require_login ? '' : '<div class="warnbar">טעסט: דער עדמין איז אפן אן פּאַסוואָרט. לייג נישט אריין קיין אמת׳ע קליענטן ביז מען שטעלט א פּאַסוואָרט (סעטינגס ← אריינגיין אין עדמין).</div>'}
    <div class="page" id="page"></div></div></div>`;
  $('#lo').onclick = async () => { if (!S.settings.require_login) { toast('דער עדמין האט נאך נישט קיין פּאַסוואָרט, דערפאר קען מען זיך נישט ארויסלאגן.'); return; } try { await api('POST', 'logout'); } catch {} logoutLocal(); };
  $('#gs').onkeydown = e => { if (e.key !== 'Enter') return; ss.set('cq', JSON.stringify({ q: e.target.value.trim() })); if (location.hash === '#/clients') route(); else location.hash = '#/clients'; e.target.value = ''; };
  wireHelp();
  route();
}
// The "?" support box (web-office) shows its own floating button in a corner, which covers things.
// Like BB Labels: hide that one and open the box from a "?" in the top bar, next to the title.
function helpHost() { const h = document.querySelector('[data-office-help]'); return h && h.shadowRoot ? h : null; }
function helpFix() {
  const h = helpHost(); if (!h) return false;
  const sr = h.shadowRoot;
  if (!sr.querySelector('style[data-rck]')) { const st = document.createElement('style'); st.dataset.rck = '1'; st.textContent = '.fab{display:none!important}.panel{top:62px!important;bottom:auto!important}'; sr.appendChild(st); }
  const b = $('#helpBtn'); if (b) b.hidden = false; return true;
}
function wireHelp() {
  const b = $('#helpBtn'); if (!b) return;
  b.onclick = () => {
    const h = helpHost(); const f = h && h.shadowRoot.querySelector('.fab'); if (!f) return; f.click();
    setTimeout(() => { const p = h.shadowRoot.querySelector('.panel'), r = b.getBoundingClientRect(); if (!p) return;
      const en = document.documentElement.dir === 'ltr';
      p.style.left = Math.max(8, Math.min(innerWidth - p.offsetWidth - 8, en ? r.left : r.right - p.offsetWidth)) + 'px'; }, 0);
  };
  if (!helpFix()) { let n = 0; const t = setInterval(() => { if (helpFix() || ++n > 40) clearInterval(t); }, 500); }
}
async function route() {
  const [p, id] = (location.hash.replace(/^#\/?/, '') || '').split('/');
  renderSide(p);
  renderSide2(p);
  const root = $('#page'); if (!root) return;
  if (p === 'r-usage' || p === 'r-sessions' || p === 'r-logs') S.kiosks = await api('GET', 'kiosks').catch(() => []);
  if (p !== 'clients' || !id) ss.del('ctab');
  const fn = PAGES[p || ''] || PAGES[''];
  root.innerHTML = '<div class="empty">לאדט...</div>';
  try { await fn(root, id); } catch (e) { root.innerHTML = `<div class="card"><b>טעות:</b> ${esc(e.message)}</div>`; }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
window.startAdmin = async () => {
  const st = await window.API('GET', '/api/setup', null, {}, {}).catch(() => null);
  if (st?.data?.needed) return renderSetup();
  S.token = store.get('rck_token');
  if (st?.data?.open || S.token) start(); else renderLogin();
};

// ----- customer screen preview (what a customer sees on a computer) -----
import { mountKioskScreen } from './kiosk-screen.js';
PAGES['screen'] = async (root) => {
  const ks = await api('GET', 'kiosks');
  root.innerHTML = `<h1>קונה׳ס סקרין – פארויסקוק</h1><p class="sub">אזוי וועט אויסזען דער סקרין אויף א קאמפיוטער. באוועג די מאוס. אין דעם פארויסקוק גייט א "מינוט" יעדע 5 סעקונדעס.</p>
    <div class="row" style="margin-bottom:12px"><label class="f" style="width:240px">קאמפיוטער<select id="pick">${ks.filter(k => k.active).map(k => `<option value="${k.id}">${esc(k.name)} (${esc(k.type_name || '')})</option>`).join('')}</select></label></div>
    <div class="ks-frame"><div id="scr"></div></div>
    <p class="section-note" style="margin-top:10px">בייש־פּיל קונים: טעלעפאן 450-555-0101 ביז 450-555-0108, פּאַסוואָרט 1234. 450-555-0104 האט נישט קיין קרעדיט – דאן עפנט זיך די קראָם. אדמין: Ctrl+Shift+Alt+A.</p>`;
  let K = ks.find(k => k.active), screen = null;
  const call = async (a, body = {}) => {
    if (a === 'admin') throw new Error('אין פארויסקוק ארבעט דאס נישט – נאר אויף א קאמפיוטער');
    const r = await window.API('POST', '/api/kiosk/' + a, body, {}, { 'x-device-key': K.device_key });
    if (r.status !== 200) throw new Error(r.data.error); return r.data;
  };
  const mount = () => {
    if (screen) screen.stop();
    const old = root.querySelector('#scr'); const scr = old.cloneNode(false); old.replaceWith(scr);
    screen = mountKioskScreen(scr, { call, platform: 'preview', toast, logo: window.LOGO_WHITE || '', tz: tz(),
      onPrint: (ses, done) => modal('דרוקן (פארויסקוק)', `<label class="f">פּרינטער<select name="p">${screen.cfg.printers.map(p => `<option value="${p.id}">${esc(p.name)} – ש/װ ${cr(p.bw_price)}${p.has_color ? ', קאליר ' + cr(p.color_price) : ''}</option>`).join('')}</select></label><label class="f">וויפיל בלעטער<input type="number" name="n" value="1"></label><label class="chk"><input type="checkbox" name="c"> קאליר</label>`,
        { buttons: [{ t: 'דרוקן', cls: 'p', on: async b => { const r = await call('print', { session_id: ses.session_id, printer_id: b.querySelector('[name=p]').value, pages: b.querySelector('[name=n]').value, color: b.querySelector('[name=c]').checked }); done(r); toast(r.from_subscription ? `געדרוקט – ${r.from_subscription} פון סובסקריפּשאן, ${cr(r.cost)} קרעדיט` : `געדרוקט – ${cr(r.cost)} קרעדיט`); } }] }) });
    screen.lock();
  };
  window.addEventListener('hashchange', () => screen && screen.stop(), { once: true });
  root.querySelector('#pick').onchange = e => { K = ks.find(k => k.id == e.target.value); mount(); };
  if (K) mount();
};
