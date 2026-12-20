// Right Click Kiosk – all business logic.
// Runs the same on Cloudflare Workers (D1) and in the browser preview (sql.js).
// db adapter: { all(sql, params) -> rows[], run(sql, params) -> { lastId, changes } }

const enc = new TextEncoder();

export const DEFAULT_SETTINGS = {
  store_name: 'Right Click Kiosk',
  store_email: '',
  timezone: 'America/Toronto',
  currency: '$',
  tax_percent: 14.975,
  credit_name: 'קרעדיט',
  // customer login rules
  login_with: 'phone_or_email',         // phone / email / phone_or_email
  allow_self_register: true,
  register_required: ['fname', 'lname', 'phone'],
  register_shown: ['fname', 'lname', 'phone', 'email', 'address', 'city'],
  allow_unverified_login: true,
  multi_login: true,
  reset_password_by_email: true,
  // logout & cleanup
  logout_mode: 'warn',                  // warn = one warning before logout / none = straight out
  logout_warning_text: 'אלע דיינע פיילס וועלן אויסגעמעקט ווערן, און דו וועסט ווערן ארויסגעלאגט פון אלע דיינע אקאונטס (Gmail, וועבזייטלעך א.א.וו.). האסטו געהאלטן וואס דו דארפסט?',
  kiosk_store: true,                    // customers can buy packages by themselves on the computer
  cleanup_files: true,
  cleanup_browsers: true,
  cleanup_clipboard: true,
  cleanup_print_queue: true,
  low_credit_warning_min: 5,
  inactive_message: 'דער קאמפיוטער איז יעצט נישט אפן.',
  // payments
  payment_provider: 'none',             // none / demo / stripe / cardknox / usaepay / square / helcim
  payment_methods: ['cash', 'card', 'other'],
  card_fee_percent: 0,
  processor_fee_percent: 2.9,           // what the card company takes, for the profit report
  processor_fee_fixed: 0.30,
  // kiosk screen
  kiosk_title: 'ברוכים הבאים צו Right Click',
  terms_text: '',
  daily_summary_email: false,
  require_login: false,                 // false = admin opens without a password (for now)
  // filter by IP address (Meshimer style network box)
  filter_levels_enabled: false,
  customer_choose_filter_once: true,
  filter_change_mode: 'once',            // once = choose at first login then locked / anytime = customer can change / office = only the office
  self_edit_profile: true,               // a logged-in customer can edit their own name, email, phone, address, card
  reset_by_email: true,                  // forgot password: send a code by email
  reset_by_sms: false,                   // forgot password: send a code by text (needs an SMS provider)
  reset_by_card: true,                   // forgot password: verify with the last 4 digits of the card on file
  sms_provider: 'none', email_provider: 'none',
  voipms_user: '', voipms_pass: '', voipms_did: '',   // voip.ms API for sending texts
  ivr_key: '',                           // a secret key the phone system uses to read hours/availability
  biz_name: '', biz_address: '', biz_tax_numbers: '',   // for receipts
  receipt_prefix: '', receipt_footer: 'א הארציגן דאנק פאר אייער געשעפט!',
  receipt_auto_email: false,             // email a receipt automatically when a customer buys (needs an email provider)
  chat_enabled: true,                    // customers can chat with each other and with the office
  chat_room_enabled: true,               // the shared customer chat room
  support_access_enabled: true,          // customers can ask the office to connect to their computer
  cash_hint: 'צו צאלן קעש, גיי צו דער קעש־מאשין אדער צום אפיס.',
  // emergency exit code typed on a computer (stored hashed)
  emergency_code_hash: '',
  monitor_code_hash: '',                 // the kashrus watcher's (משגיח) code, for silent live view
  store_phone: '',                       // shown before login and used for support
  support_email: '',
  // offline: let customers who logged in on that computer before log in while the internet is down
  offline_login: true,
  first_password_self: false,           // a customer with no password yet (brought from the old system) may set one at the computer
  kashrus_log: true,                     // keep an activity log on every computer (required by the Beis Horaah)
  monitor_notice_on: true,               // show the "this computer is monitored" notice on the screen
  monitor_notice: 'דער קאמפיוטער ווערט אויפגעהיט פאר כשרות. אלע באנוץ ווערט פארשריבן.',
};
export const APP_VERSION = '1.0.0';

// ---------- helpers ----------
const now = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const toBool = v => (v === true || v === 1 || v === '1' || v === 'on' || v === 'true') ? 1 : 0;
const num = (v, d = 0) => (v === '' || v === null || v === undefined || isNaN(+v)) ? d : +v;
const round2 = n => Math.round(n * 100) / 100;

function b64(buf) {
  let s = ''; const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}
function randomToken(n = 24) {
  const a = new Uint8Array(n); crypto.getRandomValues(a);
  return Array.from(a, x => x.toString(16).padStart(2, '0')).join('');
}
export async function hashPassword(pw, salt) {
  salt = salt || randomToken(8);
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations: 10000, hash: 'SHA-256' }, key, 256);
  return salt + ':' + b64(bits);
}
async function checkPassword(pw, stored) {
  if (!stored || !pw) return false;
  const [salt] = stored.split(':');
  return (await hashPassword(pw, salt)) === stored;
}

class ApiError extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}
const fail = (status, msg) => { throw new ApiError(status, msg); };

// local time in the store's time zone
function localParts(tz, date = new Date()) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, weekday: 'short', hour: '2-digit', minute: '2-digit', year: 'numeric', month: '2-digit', day: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(date).map(x => [x.type, x.value]));
  const days = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { day: days[p.weekday], hm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}`, date: `${p.year}-${p.month}-${p.day}` };
}
function isOpen(scheduleHours, tz) {
  if (!scheduleHours) return true;
  let h; try { h = JSON.parse(scheduleHours); } catch { return true; }
  const { day, hm } = localParts(tz);
  const ranges = h[String(day)] || [];
  return ranges.some(([a, b]) => b > a ? (hm >= a && hm < b) : (hm >= a || hm < b));
}
function addPeriod(start, type, n) {
  const d = new Date(start.replace(' ', 'T') + 'Z');
  if (type === 'day') d.setUTCDate(d.getUTCDate() + n); else d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

// ---------- generic CRUD definitions ----------
const CRUD = {
  locations: ['name', 'address', 'city', 'tax_rate', 'subnet_mask', 'gateway', 'dns1', 'dns2'],
  rooms: ['location_id', 'name', 'sort'],
  kiosk_types: ['name', 'device_kind', 'price_per_min', 'min_charge_min', 'sort', 'active'],
  printers: ['location_id', 'name', 'windows_name', 'has_color', 'bw_credits', 'color_credits', 'active', 'sort'],
  filter_levels: ['name', 'description', 'provider', 'config', 'is_default', 'visible', 'sort'],
  schedules: ['name', 'hours'],
  kiosks: ['name', 'location_id', 'room_id', 'type_id', 'mode', 'filter_level_id', 'schedule_id', 'auto_logout_min', 'idle_logout_min', 'restart_mode', 'restart_day', 'restart_time', 'allow_register', 'cleanup_on_logout', 'active', 'notes', 'luxafor_id', 'shelly_ip', 'filter_ips'],
  credit_packages: ['name', 'credits', 'price', 'cash_price', 'description', 'featured', 'featured_text', 'is_default', 'active', 'sort'],
  subscription_packages: ['name', 'minutes', 'daily_limit_min', 'bw_prints', 'color_prints', 'price', 'auto_renew_price', 'cash_price', 'duration_type', 'duration', 'kiosk_type_ids', 'schedule_id', 'description', 'featured', 'active', 'sort'],
  users: ['fname', 'lname', 'email', 'role', 'location_id', 'active'],
  shortcuts: ['name', 'icon', 'kind', 'target', 'tab_id', 'sort', 'active'],
  shortcut_tabs: ['name', 'sort'],
};
const BOOL_COLS = new Set(['has_color', 'active', 'is_default', 'visible', 'allow_register', 'cleanup_on_logout', 'featured']);
const NULLABLE_NUM = new Set(['minutes', 'daily_limit_min', 'location_id', 'room_id', 'type_id', 'filter_level_id', 'schedule_id']);

function cleanVal(col, v) {
  if (BOOL_COLS.has(col)) return toBool(v);
  if (NULLABLE_NUM.has(col)) return (v === '' || v === null || v === undefined) ? null : +v;
  if (Array.isArray(v)) return JSON.stringify(v);
  return v === undefined ? null : v;
}

export function createCore(db, env = {}) {
  const net = env.fetch || null;
  const later = env.waitUntil || (p => p);
  const all = (sql, p = []) => db.all(sql, p);
  const first = async (sql, p = []) => (await db.all(sql, p))[0] || null;
  const run = (sql, p = []) => db.run(sql, p);

  async function getSettings() {
    const rows = await all('SELECT key, value FROM settings');
    const s = { ...DEFAULT_SETTINGS };
    for (const r of rows) { try { s[r.key] = JSON.parse(r.value); } catch { s[r.key] = r.value; } }
    return s;
  }
  async function log(user, action, details, client_id = null) {
    await run('INSERT INTO activity (user_id, action, details, client_id) VALUES (?,?,?,?)', [user?.id || null, action, typeof details === 'string' ? details : JSON.stringify(details), client_id]);
  }

  // ---------- lights (Luxafor through its internet webhook) ----------
  async function light(kioskId, color) {
    if (!net) return;
    const k = await first('SELECT luxafor_id FROM kiosks WHERE id=?', [kioskId]);
    if (!k?.luxafor_id) return;
    const p = net('https://api.luxafor.com/webhook/v1/actions/solid_color', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: k.luxafor_id, actionFields: { color } }) }).catch(() => {});
    later(p);
  }
  function filterFor(kiosk, levelId) {
    let ips = {}; try { ips = JSON.parse(kiosk.filter_ips || '{}'); } catch {}
    return { level_id: levelId || null, ip: (levelId && ips[String(levelId)]) || ips.default || null };
  }

  async function buyToken(client_id, kiosk_id) {
    const t = randomToken(16);
    await run("INSERT INTO kiosk_tokens (token, client_id, kiosk_id, expires_at) VALUES (?,?,?,datetime('now','+20 minutes'))", [t, client_id, kiosk_id]);
    return t;
  }
  // send a password-reset code. returns true if it went out.
  async function sendCode(channel, client, code, s, env) {
    try {
      if (!env?.fetch) return false;
      const msg = `Right Click: דיין קאָד איז ${code}`;
      if (channel === 'sms' && s.sms_provider === 'voipms' && s.voipms_user && s.voipms_pass && s.voipms_did) {
        return await sendVoipSms(client.phone, msg, s, env);
      }
      // email provider (SendGrid / etc.) plugs in here once chosen
      return false;
    } catch { return false; }
  }
  // email a receipt. plugs into an email provider once one is chosen; returns true if it went out.
  async function sendReceiptEmail(r, s, env) {
    try {
      if (!env?.fetch || !s.email_provider || s.email_provider === 'none' || !r?.client?.email) return false;
      // a real email provider (SendGrid / Postmark / ...) is wired in here
      return false;
    } catch { return false; }
  }
  async function sendVoipSms(phone, message, s, env) {
    try {
      const dst = String(phone || '').replace(/\D/g, '');
      if (!dst) return false;
      const u = new URL('https://voip.ms/api/v1/rest.php');
      u.searchParams.set('api_username', s.voipms_user); u.searchParams.set('api_password', s.voipms_pass);
      u.searchParams.set('method', 'sendSMS'); u.searchParams.set('did', String(s.voipms_did).replace(/\D/g, ''));
      u.searchParams.set('dst', dst); u.searchParams.set('message', message);
      const r = await env.fetch(u.toString());
      const j = await r.json().catch(() => null);
      return !!(j && j.status === 'success');
    } catch { return false; }
  }

  // ---------- credits ----------
  async function changeCredits(client_id, delta, kind, extra = {}, user = null) {
    const c = await first('SELECT credits FROM clients WHERE id=?', [client_id]);
    if (!c) fail(404, 'קליענט נישט געפונען');
    const bal = round2((c.credits || 0) + delta);
    await run('UPDATE clients SET credits=? WHERE id=?', [bal, client_id]);
    await run('INSERT INTO credit_ledger (client_id, delta, balance_after, kind, payment_type, amount_paid, ref, notes, user_id) VALUES (?,?,?,?,?,?,?,?,?)',
      [client_id, round2(delta), bal, kind, extra.payment_type || null, extra.amount_paid ?? null, extra.ref || null, extra.notes || null, user?.id || null]);
    return bal;
  }
  async function recordPayment(client_id, subtotal, method, kind, item, user, tax_exempt) {
    const s = await getSettings();
    const tax = tax_exempt ? 0 : round2(subtotal * (num(s.tax_percent) / 100));
    const total = round2(subtotal + tax);
    const r = await run('INSERT INTO payments (client_id, subtotal, tax, total, method, provider, kind, item, user_id) VALUES (?,?,?,?,?,?,?,?,?)',
      [client_id, subtotal, tax, total, method, method === 'card' ? s.payment_provider : null, kind, item, user?.id || null]);
    return { id: r.lastId, subtotal, tax, total };
  }
  // all the info for one receipt
  async function receiptData(payment_id) {
    const p = await first('SELECT * FROM payments WHERE id=?', [payment_id]);
    if (!p) return null;
    const s = await getSettings();
    const c = p.client_id ? await first('SELECT fname, lname, email, phone FROM clients WHERE id=?', [p.client_id]) : null;
    const methodName = { cash: 'קעש', card: 'קרעדיט קארטל', voucher: 'וואוטשער', other: 'אנדערש', old_system: 'אלטע סיסטעם' }[p.method] || p.method;
    return {
      number: (s.receipt_prefix || '') + String(p.id).padStart(5, '0'),
      date: p.created_at,
      biz: { name: s.biz_name || s.kiosk_title || 'Right Click', address: s.biz_address || '', phone: s.store_phone || '', email: s.support_email || '', tax_numbers: s.biz_tax_numbers || '' },
      client: c ? { name: `${c.fname} ${c.lname}`.trim(), email: c.email || '', phone: c.phone || '' } : null,
      item: p.item || '', method: methodName,
      subtotal: round2(p.subtotal), tax: round2(p.tax), total: round2(p.total), tax_percent: num(s.tax_percent),
      currency: s.currency || '$',
    };
  }

  async function activeSubscription(client_id, kiosk) {
    const subs = await all(`SELECT cs.*, sp.kiosk_type_ids, sp.daily_limit_min, sp.schedule_id, sp.name
      FROM client_subscriptions cs JOIN subscription_packages sp ON sp.id=cs.package_id
      WHERE cs.client_id=? AND cs.status='active' AND cs.expires_at > ? ORDER BY cs.expires_at`, [client_id, now()]);
    const s = await getSettings();
    for (const sub of subs) {
      let types = []; try { types = JSON.parse(sub.kiosk_type_ids || '[]'); } catch {}
      if (kiosk && types.length && !types.map(Number).includes(kiosk.type_id)) continue;
      if (sub.schedule_id) {
        const sch = await first('SELECT hours FROM schedules WHERE id=?', [sub.schedule_id]);
        if (sch && !isOpen(sch.hours, s.timezone)) continue;
      }
      return sub;
    }
    return null;
  }
  async function minutesUsedToday(client_id, sub_only) {
    const s = await getSettings();
    const { date } = localParts(s.timezone);
    // approximate: last 24h window when timezone math is not needed precisely
    const r = await first(`SELECT COALESCE(SUM(qty),0) m FROM usage_events WHERE client_id=? AND kind='minute' ${sub_only ? 'AND from_subscription=1' : ''} AND created_at > datetime('now','-24 hours')`, [client_id]);
    return r.m || 0;
  }

  async function printPrice(kiosk, printer, color) {
    const o = await first('SELECT * FROM type_printer_prices WHERE type_id=? AND printer_id=?', [kiosk.type_id, printer.id]);
    if (color) return o?.color_credits ?? printer.color_credits;
    return o?.bw_credits ?? printer.bw_credits;
  }

  // ---------- client summary ----------
  async function clientSummary(id) {
    const c = await first('SELECT * FROM clients WHERE id=?', [id]);
    if (!c) fail(404, 'קליענט נישט געפונען');
    delete c.password_hash;
    c.phones = await all('SELECT * FROM client_phones WHERE client_id=?', [id]);
    c.notes = await all('SELECT n.*, u.fname AS user_name FROM client_notes n LEFT JOIN users u ON u.id=n.user_id WHERE client_id=? ORDER BY n.id DESC', [id]);
    c.subscriptions = await all(`SELECT cs.*, sp.name FROM client_subscriptions cs LEFT JOIN subscription_packages sp ON sp.id=cs.package_id WHERE client_id=? ORDER BY cs.id DESC`, [id]);
    c.ledger = await all('SELECT l.*, u.fname AS user_name FROM credit_ledger l LEFT JOIN users u ON u.id=l.user_id WHERE client_id=? ORDER BY l.id DESC LIMIT 100', [id]);
    c.sessions = await all('SELECT s.*, k.name AS kiosk_name FROM sessions s LEFT JOIN kiosks k ON k.id=s.kiosk_id WHERE client_id=? ORDER BY s.id DESC LIMIT 50', [id]);
    c.payments = await all('SELECT * FROM payments WHERE client_id=? ORDER BY id DESC LIMIT 50', [id]);
    const tot = await first('SELECT COALESCE(SUM(total),0) t FROM payments WHERE client_id=?', [id]);
    c.total_paid = tot.t;
    return c;
  }

  // ---------- ADMIN ROUTES ----------
  async function adminRoute(method, parts, body, query, user) {
    const [res, id, sub] = parts;

    if (res === 'me') return { user };
    if (res === 'settings') {
      if (method === 'GET') { const g = await getSettings(); g.has_emergency_code = !!g.emergency_code_hash; g.has_monitor_code = !!g.monitor_code_hash; delete g.emergency_code_hash; delete g.monitor_code_hash; return g; }
      if (method === 'PUT') {
        if (toBool(body?.require_login)) {
          const u = await first("SELECT COUNT(*) n FROM users WHERE active=1 AND password_hash IS NOT NULL");
          if (!u.n) fail(400, 'קודם לייג צו א ארבעטער מיט אן אימעיל און פּאַסוואָרט (אין "ארבעטער"), דערנאך שטעל אן דעם לאגין.');
        }
        if (body && typeof body.emergency_code === 'string' && body.emergency_code.trim()) {
          if (!/^\d{4,10}$/.test(body.emergency_code.trim())) fail(400, 'דער עמערדזשענסי קאָד מוז זיין 4 ביז 10 ציפערן');
          body.emergency_code_hash = await hashPassword(body.emergency_code.trim());
        }
        delete body?.emergency_code;
        if (body && typeof body.monitor_code === 'string' && body.monitor_code.trim()) {
          if (!/^\d{4,10}$/.test(body.monitor_code.trim())) fail(400, 'דער משגיח־קאָד מוז זיין 4 ביז 10 ציפערן');
          body.monitor_code_hash = await hashPassword(body.monitor_code.trim());
        }
        delete body?.monitor_code;
        for (const [k, v] of Object.entries(body || {})) {
          if (!(k in DEFAULT_SETTINGS)) continue;
          await run('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [k, JSON.stringify(v)]);
        }
        await log(user, 'settings', 'סעטינגס געטוישט');
        const g = await getSettings(); g.has_emergency_code = !!g.emergency_code_hash; g.has_monitor_code = !!g.monitor_code_hash; delete g.emergency_code_hash; delete g.monitor_code_hash; return g;
      }
    }

    if (res === 'app') return { version: APP_VERSION };

    // ----- bring data over from the old system (safe to run again: matched by old id / name) -----
    if (res === 'import' && method === 'POST') {
      const out = { created: 0, updated: 0, skipped: 0, notes: [] };
      const byName = async (table, name) => name ? await first(`SELECT * FROM ${table} WHERE LOWER(name)=LOWER(?)`, [String(name).trim()]) : null;
      const upsertNamed = async (table, cols, row) => {
        const ex = await byName(table, row.name);
        const use = cols.filter(c => c in row);
        if (ex) { await run(`UPDATE ${table} SET ${use.map(c => c + '=?').join(',')} WHERE id=?`, [...use.map(c => cleanVal(c, row[c])), ex.id]); out.updated++; return ex.id; }
        const r = await run(`INSERT INTO ${table} (${use.join(',')}) VALUES (${use.map(() => '?').join(',')})`, use.map(c => cleanVal(c, row[c]))); out.created++; return r.lastId;
      };
      if (id === 'setup') {
        const b = body;
        if (b.location) { const l = await first('SELECT id FROM locations ORDER BY id LIMIT 1'); const cols = ['name', 'address', 'city', 'tax_rate', 'subnet_mask', 'gateway', 'dns1', 'dns2'].filter(c => c in b.location); if (l) await run(`UPDATE locations SET ${cols.map(c => c + '=?').join(',')} WHERE id=?`, [...cols.map(c => b.location[c]), l.id]); }
        for (const f of b.filter_levels || []) await upsertNamed('filter_levels', ['name', 'description', 'provider', 'is_default', 'visible', 'sort'], f);
        for (const t of b.kiosk_types || []) await upsertNamed('kiosk_types', ['name', 'device_kind', 'price_per_min', 'sort', 'active'], t);
        for (const pr of b.printers || []) await upsertNamed('printers', ['name', 'windows_name', 'has_color', 'bw_credits', 'color_credits', 'location_id', 'sort', 'active'], { location_id: 1, ...pr });
        for (const pp of b.prices || []) {
          const t = await byName('kiosk_types', pp.type), pr = await byName('printers', pp.printer);
          if (t && pr) { await run('DELETE FROM type_printer_prices WHERE type_id=? AND printer_id=?', [t.id, pr.id]); await run('INSERT INTO type_printer_prices (type_id, printer_id, bw_credits, color_credits) VALUES (?,?,?,?)', [t.id, pr.id, pp.bw ?? null, pp.color ?? null]); }
        }
        for (const p of b.credit_packages || []) await upsertNamed('credit_packages', ['name', 'credits', 'price', 'cash_price', 'description', 'featured', 'featured_text', 'is_default', 'active', 'sort'], p);
        for (const p of b.subscription_packages || []) {
          const types = []; for (const tn of p.kiosk_types || []) { const t = await byName('kiosk_types', tn); if (t) types.push(t.id); }
          await upsertNamed('subscription_packages', ['name', 'minutes', 'daily_limit_min', 'bw_prints', 'color_prints', 'price', 'auto_renew_price', 'cash_price', 'duration_type', 'duration', 'kiosk_type_ids', 'description', 'featured', 'active', 'sort'], { ...p, kiosk_type_ids: JSON.stringify(types) });
        }
        const levels = await all('SELECT id, name FROM filter_levels');
        for (const k of b.kiosks || []) {
          const t = await byName('kiosk_types', k.type);
          const ips = {}; for (const [lv, ip] of Object.entries(k.ips || {})) { if (lv === 'default' || lv === 'admin') ips[lv] = ip; else { const L = levels.find(x => x.name.toLowerCase() === lv.toLowerCase()); if (L) ips[String(L.id)] = ip; } }
          const ex = k.old_id ? await first('SELECT id FROM kiosks WHERE old_id=?', [String(k.old_id)]) : await byName('kiosks', k.name);
          const row = { name: k.name, type_id: t?.id || null, luxafor_id: k.luxafor_id || null, filter_ips: JSON.stringify(ips), location_id: 1, notes: k.notes || null };
          if (ex) { await run('UPDATE kiosks SET name=?, type_id=?, luxafor_id=?, filter_ips=?, notes=COALESCE(?, notes) WHERE id=?', [row.name, row.type_id, row.luxafor_id, row.filter_ips, row.notes, ex.id]); out.updated++; }
          else {
            const r = await run('INSERT INTO kiosks (name, type_id, luxafor_id, filter_ips, location_id, device_key, old_id, notes, schedule_id) VALUES (?,?,?,?,?,?,?,?,NULL)', [row.name, row.type_id, row.luxafor_id, row.filter_ips, 1, randomToken(16), k.old_id ? String(k.old_id) : null, row.notes]);
            for (const p of await all('SELECT id FROM printers')) await run('INSERT OR IGNORE INTO kiosk_printers (kiosk_id, printer_id) VALUES (?,?)', [r.lastId, p.id]);
            out.created++;
          }
        }
        await log(user, 'import_setup', JSON.stringify(out));
        return out;
      }
      if (id === 'payments') {
        // payment history from the old system: real income, kept with its original date and payment type (balances are not touched)
        for (const p of body.payments || []) {
          if (!p.old_id) { out.skipped++; continue; }
          if (await first('SELECT id FROM payments WHERE old_id=?', [String(p.old_id)])) { out.skipped++; continue; }
          const c = p.client_old_id ? await first('SELECT id FROM clients WHERE old_id=?', [String(p.client_old_id)]) : null;
          await run('INSERT INTO payments (client_id, subtotal, tax, total, method, provider, kind, item, user_id, location_id, created_at, old_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
            [c?.id || null, round2(num(p.subtotal)), round2(num(p.tax)), round2(num(p.total)), p.method || 'other', 'old_system', 'old_system', p.item || 'פון דער אלטער סיסטעם', null, 1, p.created_at || now(), String(p.old_id)]);
          out.created++;
        }
        return out;
      }
      if (id === 'sessions') {
        // old hours from the old system (its usage export): only for the reports. No credit is taken and nothing counts as income.
        // Each one carries its own mark (end_reason 'import:...'), so sending the same file again adds nothing twice.
        const list = (body.sessions || []).filter(x => x && x.r && String(x.r).startsWith('import:')).slice(0, 2000);
        if (!list.length) return out;
        const before = (await first("SELECT COUNT(*) n FROM sessions WHERE end_reason LIKE 'import:%'")).n;
        await run(`INSERT INTO sessions (client_id, kiosk_id, started_at, last_tick, ended_at, minutes, credits_used, end_reason)
          SELECT (SELECT id FROM clients WHERE old_id = json_extract(j.value,'$.o')), json_extract(j.value,'$.k'), json_extract(j.value,'$.s'), json_extract(j.value,'$.e'), json_extract(j.value,'$.e'), json_extract(j.value,'$.m'), 0, json_extract(j.value,'$.r')
          FROM json_each(?) j WHERE NOT EXISTS (SELECT 1 FROM sessions x WHERE x.end_reason = json_extract(j.value,'$.r'))`, [JSON.stringify(list)]);
        const after = (await first("SELECT COUNT(*) n FROM sessions WHERE end_reason LIKE 'import:%'")).n;
        out.created = after - before; out.skipped = list.length - out.created;
        return out;
      }
      if (id === 'clients') {
        const levels = await all('SELECT id, name FROM filter_levels');
        for (const c of body.clients || []) {
          if (!c.old_id) { out.skipped++; continue; }
          const lv = c.filter_level ? levels.find(x => x.name.toLowerCase() === String(c.filter_level).toLowerCase()) : null;
          let ex = await first('SELECT * FROM clients WHERE old_id=?', [String(c.old_id)]);
          const f = { fname: c.fname || '', lname: c.lname || '', email: c.email || '', phone: c.phone || '', address: c.address || '', address2: c.address2 || '', city: c.city || '', state: c.state || '', zip: c.zip || '', country: c.country || 'Canada', tax_exempt: toBool(c.tax_exempt), active: c.active === undefined ? 1 : toBool(c.active), kiosk_access: c.kiosk_access === undefined ? 1 : toBool(c.kiosk_access), phone_verified: toBool(c.phone_verified), filter_level_id: lv?.id || null, created_at: c.created_at || now() };
          let cid;
          if (ex) { await run('UPDATE clients SET fname=?, lname=?, email=?, phone=?, address=?, address2=?, city=?, state=?, zip=?, country=?, tax_exempt=?, active=?, kiosk_access=?, phone_verified=?, filter_level_id=? WHERE id=?', [f.fname, f.lname, f.email, f.phone, f.address, f.address2, f.city, f.state, f.zip, f.country, f.tax_exempt, f.active, f.kiosk_access, f.phone_verified, f.filter_level_id, ex.id]); cid = ex.id; out.updated++; }
          else { const r = await run('INSERT INTO clients (fname,lname,email,phone,address,address2,city,state,zip,country,tax_exempt,active,kiosk_access,phone_verified,filter_level_id,old_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', [f.fname, f.lname, f.email, f.phone, f.address, f.address2, f.city, f.state, f.zip, f.country, f.tax_exempt, f.active, f.kiosk_access, f.phone_verified, f.filter_level_id, String(c.old_id), f.created_at]); cid = r.lastId; out.created++; }
          // balance: set to what the old system shows (not income – marked as brought over)
          const cur = (await first('SELECT credits FROM clients WHERE id=?', [cid])).credits || 0;
          const want = num(c.credits);
          if (Math.abs(want - cur) > 0.001) await changeCredits(cid, want - cur, 'adjust', { payment_type: 'manual', notes: 'פון דער אלטער סיסטעם' }, user);
          // active subscription with what is left
          if (c.subscription && c.subscription.expires_at) {
            const pk = await byName('subscription_packages', c.subscription.name);
            const has = await first("SELECT id FROM client_subscriptions WHERE client_id=? AND status='active' AND expires_at=?", [cid, c.subscription.expires_at]);
            if (!has) await run('INSERT INTO client_subscriptions (client_id, package_id, minutes_left, bw_left, color_left, starts_at, expires_at, auto_renew) VALUES (?,?,?,?,?,?,?,?)', [cid, pk?.id || null, c.subscription.minutes_left ?? null, num(c.subscription.bw_left), num(c.subscription.color_left), now(), c.subscription.expires_at, toBool(c.subscription.auto_renew)]);
          }
          for (const ph of c.phones || []) if (ph && !(await first('SELECT id FROM client_phones WHERE client_id=? AND phone=?', [cid, ph]))) await run('INSERT INTO client_phones (client_id, phone, label) VALUES (?,?,?)', [cid, ph, '']);
          for (const n of c.notes || []) if (n && n.body && !(await first('SELECT id FROM client_notes WHERE client_id=? AND body=?', [cid, n.body]))) await run('INSERT INTO client_notes (client_id, title, body, user_id) VALUES (?,?,?,?)', [cid, n.title || 'פון דער אלטער סיסטעם', n.body, user?.id || null]);
        }
        return out;
      }
    }

    if (res === 'lookups') {
      return {
        locations: await all('SELECT * FROM locations ORDER BY name'),
        rooms: await all('SELECT * FROM rooms ORDER BY sort, name'),
        kiosk_types: await all('SELECT * FROM kiosk_types ORDER BY sort, name'),
        printers: await all('SELECT * FROM printers ORDER BY sort, name'),
        filter_levels: await all('SELECT * FROM filter_levels ORDER BY sort, name'),
        schedules: await all('SELECT * FROM schedules ORDER BY name'),
        credit_packages: await all('SELECT * FROM credit_packages ORDER BY sort, credits'),
        subscription_packages: await all('SELECT * FROM subscription_packages ORDER BY sort, price'),
        users: await all('SELECT id, fname, lname FROM users ORDER BY fname'),
        shortcut_tabs: await all('SELECT * FROM shortcut_tabs ORDER BY sort, id'),
      };
    }

    if (res === 'dashboard') {
      const s = await getSettings();
      const monthStart = localParts(s.timezone).date.slice(0, 8) + '01';
      const sales = await first(`SELECT COALESCE(SUM(total),0) total, COUNT(*) n FROM payments WHERE created_at >= ?`, [monthStart]);
      const prev = await first(`SELECT COALESCE(SUM(total),0) total FROM payments WHERE created_at >= date(?, '-1 month') AND created_at < ?`, [monthStart, monthStart]);
      const active = await all(`SELECT s.id, s.started_at, s.minutes, s.credits_used, c.fname, c.lname, c.id AS client_id, k.name AS kiosk_name, k.id AS kiosk_id
        FROM sessions s JOIN clients c ON c.id=s.client_id JOIN kiosks k ON k.id=s.kiosk_id WHERE s.ended_at IS NULL ORDER BY s.started_at`);
      const today = await first(`SELECT COUNT(*) n, COUNT(DISTINCT client_id) u, COALESCE(SUM(minutes),0) m FROM sessions WHERE started_at >= datetime('now','-24 hours')`);
      const topSpenders = await all(`SELECT c.id, c.fname, c.lname, SUM(p.total) total FROM payments p JOIN clients c ON c.id=p.client_id WHERE p.created_at >= datetime('now','-30 days') GROUP BY c.id ORDER BY total DESC LIMIT 5`);
      const topUsers = await all(`SELECT c.id, c.fname, c.lname, SUM(s.minutes) minutes FROM sessions s JOIN clients c ON c.id=s.client_id WHERE s.started_at >= datetime('now','-30 days') GROUP BY c.id ORDER BY minutes DESC LIMIT 5`);
      const topKiosks = await all(`SELECT k.id, k.name, SUM(s.minutes) minutes FROM sessions s JOIN kiosks k ON k.id=s.kiosk_id WHERE s.started_at >= datetime('now','-30 days') GROUP BY k.id ORDER BY minutes DESC LIMIT 5`);
      const byHour = await all(`SELECT strftime('%H', created_at) h, SUM(qty) n FROM usage_events WHERE kind='minute' AND created_at >= datetime('now','-30 days') GROUP BY h`);
      const kiosks = await all(`SELECT k.id, k.name, k.last_seen, k.active, k.disabled, k.app_version, t.name AS type_name,
        (SELECT c.fname || ' ' || c.lname FROM sessions s JOIN clients c ON c.id=s.client_id WHERE s.kiosk_id=k.id AND s.ended_at IS NULL LIMIT 1) AS in_use_by
        FROM kiosks k LEFT JOIN kiosk_types t ON t.id=k.type_id ORDER BY k.name`);
      const clients = await first('SELECT COUNT(*) n FROM clients');
      // --- period comparison (like the old "Net Sales Comparison") ---
      const lp = localParts(s.timezone).date;              // YYYY-MM-DD today, local
      const dayOfMonth = +lp.slice(8, 10), yearStart = lp.slice(0, 4) + '-01-01';
      const netBetween = async (a, b) => (await first('SELECT COALESCE(SUM(total),0) t, COUNT(*) n FROM payments WHERE created_at >= ? AND created_at <= ?', [a, b]));
      const nowStr = now();
      const mTM = await netBetween(monthStart, nowStr);
      const comparison = [];
      {
        const cur = await netBetween(monthStart, nowStr);
        const prA = (await first(`SELECT date(?,'-1 month') a`, [monthStart]))?.a + ' 00:00:00';
        const prB = (await first(`SELECT date(?,'-1 month','+${dayOfMonth} days') b`, [monthStart]))?.b + ' 00:00:00';
        const pr = await netBetween(prA, prB);
        comparison.push({ label: 'דעם חודש', cur: round2(cur.t), prev: round2(pr.t) });
      }
      {
        const cur = await netBetween((await first(`SELECT datetime('now','-30 days') a`))?.a, nowStr);
        const pr = await netBetween((await first(`SELECT datetime('now','-60 days') a`))?.a, (await first(`SELECT datetime('now','-30 days') a`))?.a);
        comparison.push({ label: 'לעצטע 30 טעג', cur: round2(cur.t), prev: round2(pr.t) });
      }
      {
        const cur = await netBetween(yearStart, nowStr);
        const prA = (await first(`SELECT date(?,'-1 year') a`, [yearStart]))?.a;
        const prB = (await first(`SELECT date(?,'-1 year') b`, [lp]))?.b + ' 23:59:59';
        const pr = await netBetween(prA, prB);
        comparison.push({ label: 'פון יאר אנהייב', cur: round2(cur.t), prev: round2(pr.t) });
      }
      const daysInMonth = +(await first(`SELECT strftime('%d', date(?, '+1 month', '-1 day')) d`, [monthStart]))?.d || 30;
      const projected = round2(mTM.t / Math.max(1, dayOfMonth) * daysInMonth);
      const uniqueMonth = (await first('SELECT COUNT(DISTINCT client_id) n FROM sessions WHERE started_at >= ?', [monthStart]))?.n || 0;
      const uniqueLast30 = (await first(`SELECT COUNT(DISTINCT client_id) n FROM sessions WHERE started_at >= datetime('now','-30 days')`))?.n || 0;
      const byMethod = await all(`SELECT method, COUNT(*) n, COALESCE(SUM(subtotal),0) subtotal, COALESCE(SUM(tax),0) tax, COALESCE(SUM(total),0) total FROM payments WHERE created_at >= ? GROUP BY method ORDER BY total DESC`, [monthStart]);
      const card = byMethod.find(m => m.method === 'card');
      const cardFees = card ? round2(card.total * num(s.processor_fee_percent) / 100 + card.n * num(s.processor_fee_fixed)) : 0;
      const subtotal = byMethod.reduce((a, m) => a + m.subtotal, 0), taxTotal = byMethod.reduce((a, m) => a + m.tax, 0);
      const creditsIn = await all(`SELECT kind, COALESCE(SUM(delta),0) c FROM credit_ledger WHERE created_at >= ? AND delta > 0 GROUP BY kind`, [monthStart]);
      const ppm = (await first('SELECT price_per_min FROM kiosk_types WHERE active=1 ORDER BY sort, id LIMIT 1'))?.price_per_min || 1;
      const money = { byMethod, subtotal: round2(subtotal), tax: round2(taxTotal), cardFees, profit: round2(subtotal - cardFees), feePct: s.processor_fee_percent, feeFixed: s.processor_fee_fixed };
      const hours = { bought: creditsIn.filter(x => x.kind === 'purchase').reduce((a, x) => a + x.c, 0), gift: creditsIn.filter(x => x.kind === 'bonus').reduce((a, x) => a + x.c, 0), comp: creditsIn.filter(x => x.kind === 'compensation').reduce((a, x) => a + x.c, 0), adjust: creditsIn.filter(x => x.kind === 'adjust').reduce((a, x) => a + x.c, 0), ppm };
      return { money, hours, sales, prev, active, today, topSpenders, topUsers, topKiosks, byHour, kiosks, clients: clients.n, tz: s.timezone, comparison, projected, uniqueMonth, uniqueLast30, app_version: APP_VERSION };
    }

    // ----- clients -----
    if (res === 'clients') {
      if (method === 'GET' && !id) {
        const w = [], p = [];
        const like = (col, v) => { w.push(`${col} LIKE ?`); p.push('%' + v + '%'); };
        if (query.q) { w.push('(fname LIKE ? OR lname LIKE ? OR email LIKE ? OR phone LIKE ? OR CAST(id AS TEXT)=?)'); p.push(...Array(4).fill('%' + query.q + '%'), query.q); }
        if (query.id) { w.push('id=?'); p.push(+query.id); }
        for (const f of ['email', 'fname', 'lname', 'address', 'city', 'state', 'zip', 'country', 'phone']) if (query[f]) like(f, query[f]);
        for (const f of ['tax_exempt', 'active', 'favorite', 'flagged']) if (query[f] !== undefined && query[f] !== '') { w.push(`${f}=?`); p.push(+query[f]); }
        if (query.added_by) { w.push('added_by=?'); p.push(+query.added_by); }
        if (query.has_sub === '1') w.push(`id IN (SELECT client_id FROM client_subscriptions WHERE status='active' AND expires_at > datetime('now'))`);
        if (query.has_sub === '0') w.push(`id NOT IN (SELECT client_id FROM client_subscriptions WHERE status='active' AND expires_at > datetime('now'))`);
        const where = w.length ? 'WHERE ' + w.join(' AND ') : '';
        const limit = Math.min(num(query.limit, 50), 500), offset = num(query.offset, 0);
        const rows = await all(`SELECT id, fname, lname, email, phone, city, credits, active, favorite, flagged, tax_exempt, created_at FROM clients ${where} ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`, p);
        const count = await first(`SELECT COUNT(*) n FROM clients ${where}`, p);
        return { rows, total: count.n };
      }
      if (method === 'GET' && id && !sub) return clientSummary(+id);
      if (method === 'POST' && !id) {
        const f = body;
        if (!f.fname && !f.lname) fail(400, 'שרייב א נאמען');
        if (f.phone) { const ex = await first('SELECT id FROM clients WHERE phone=?', [f.phone]); if (ex) fail(400, 'דער טעלעפאן איז שוין ביי קליענט #' + ex.id); }
        const ph = f.password ? await hashPassword(f.password) : null;
        const r = await run(`INSERT INTO clients (fname,lname,email,phone,address,address2,city,state,zip,country,password_hash,phone_verified,tax_exempt,active,kiosk_access,favorite,flagged,filter_level_id,added_by)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [f.fname || '', f.lname || '', f.email || '', f.phone || '', f.address || '', f.address2 || '', f.city || '', f.state || '', f.zip || '', f.country || 'Canada', ph, toBool(f.phone_verified), toBool(f.tax_exempt), f.active === undefined ? 1 : toBool(f.active), f.kiosk_access === undefined ? 1 : toBool(f.kiosk_access), toBool(f.favorite), toBool(f.flagged), f.filter_level_id || null, user?.id || null]);
        await log(user, 'client_add', `${f.fname} ${f.lname}`, r.lastId);
        return clientSummary(r.lastId);
      }
      if (method === 'PUT' && id && !sub) {
        const f = body; const cols = ['fname', 'lname', 'email', 'phone', 'address', 'address2', 'city', 'state', 'zip', 'country', 'phone_verified', 'tax_exempt', 'active', 'kiosk_access', 'favorite', 'flagged', 'filter_level_id', 'unlimited', 'unlimited_prints', 'filter_locked', 'card_last4', 'card_brand'];
        const sets = [], p = [];
        for (const c of cols) if (c in f) { sets.push(`${c}=?`); p.push(['phone_verified', 'tax_exempt', 'active', 'kiosk_access', 'favorite', 'flagged', 'unlimited', 'unlimited_prints', 'filter_locked'].includes(c) ? toBool(f[c]) : (c === 'filter_level_id' ? (f[c] || null) : f[c])); }
        if (f.password) { sets.push('password_hash=?'); p.push(await hashPassword(f.password)); }
        if (sets.length) await run(`UPDATE clients SET ${sets.join(',')} WHERE id=?`, [...p, +id]);
        await log(user, 'client_edit', 'פרטים געטוישט', +id);
        return clientSummary(+id);
      }
      if (method === 'DELETE' && id && !sub) {
        const open = await first('SELECT id FROM sessions WHERE client_id=? AND ended_at IS NULL', [+id]);
        if (open) fail(400, 'דער קליענט איז יעצט אריינגעלאגט');
        await run('UPDATE clients SET active=0 WHERE id=?', [+id]);
        await log(user, 'client_disable', 'אפגעשטעלט', +id);
        return { ok: true };
      }
      // buy credit package / add-subtract credits
      if (method === 'POST' && sub === 'credits') {
        const c = await first('SELECT * FROM clients WHERE id=?', [+id]);
        if (!c) fail(404, 'קליענט נישט געפונען');
        if (body.package_id) {
          const pk = await first('SELECT * FROM credit_packages WHERE id=?', [+body.package_id]);
          if (!pk) fail(404, 'פעקעדזש נישט געפונען');
          const price = body.method === 'cash' && pk.cash_price ? pk.cash_price : pk.price;
          const pay = await recordPayment(+id, price, body.method || 'cash', 'credit_package', pk.name, user, c.tax_exempt);
          const bal = await changeCredits(+id, pk.credits, 'purchase', { payment_type: body.method, amount_paid: pay.total, ref: 'payment:' + pay.id, notes: pk.name }, user);
          await log(user, 'credits_buy', `${pk.name} – ${pay.total}`, +id);
          return { balance: bal, payment: pay };
        }
        const amt = num(body.credits);
        if (!amt) fail(400, 'שרייב וויפיל קרעדיט');
        const delta = body.action === 'subtract' ? -amt : amt;
        // reason: purchase (paid) / bonus (gift) / compensation (make-good) / adjust (correction) – only a purchase is income
        const reason = ['bonus', 'compensation', 'adjust', 'purchase'].includes(body.reason) ? body.reason : 'adjust';
        let pay = null;
        if (reason === 'purchase' && body.paid && num(body.paid) > 0) pay = await recordPayment(+id, num(body.paid), body.method || 'cash', 'manual', 'קרעדיט', user, c.tax_exempt);
        const kind = delta < 0 ? 'adjust' : (pay ? 'purchase' : reason === 'purchase' ? 'adjust' : reason);
        const bal = await changeCredits(+id, delta, kind, { payment_type: pay ? (body.method || 'cash') : 'manual', amount_paid: pay?.total ?? null, notes: body.notes }, user);
        await log(user, 'credits_adjust', `${delta}`, +id);
        return { balance: bal, payment: pay };
      }
      if (method === 'POST' && sub === 'subscriptions') {
        const c = await first('SELECT * FROM clients WHERE id=?', [+id]);
        const pk = await first('SELECT * FROM subscription_packages WHERE id=?', [+body.package_id]);
        if (!c || !pk) fail(404, 'נישט געפונען');
        const start = now();
        const price = body.method === 'cash' && pk.cash_price ? pk.cash_price : (body.auto_renew && pk.auto_renew_price ? pk.auto_renew_price : pk.price);
        const pay = await recordPayment(+id, price, body.method || 'cash', 'subscription', pk.name, user, c.tax_exempt);
        const r = await run(`INSERT INTO client_subscriptions (client_id, package_id, minutes_left, bw_left, color_left, starts_at, expires_at, auto_renew) VALUES (?,?,?,?,?,?,?,?)`,
          [+id, pk.id, pk.minutes, pk.bw_prints || 0, pk.color_prints || 0, start, addPeriod(start, pk.duration_type, pk.duration || 1), toBool(body.auto_renew)]);
        await log(user, 'subscription_add', pk.name, +id);
        return { id: r.lastId, payment: pay };
      }
      if (method === 'PUT' && sub === 'subscriptions') {
        const { sub_id, minutes, bw, color, expires_at, status, auto_renew } = body;
        const s = await first('SELECT * FROM client_subscriptions WHERE id=? AND client_id=?', [+sub_id, +id]);
        if (!s) fail(404, 'נישט געפונען');
        await run(`UPDATE client_subscriptions SET minutes_left=?, bw_left=?, color_left=?, expires_at=?, status=?, auto_renew=? WHERE id=?`,
          [s.minutes_left === null && minutes === undefined ? null : (s.minutes_left ?? 0) + num(minutes), (s.bw_left || 0) + num(bw), (s.color_left || 0) + num(color), expires_at || s.expires_at, status || s.status, auto_renew === undefined ? s.auto_renew : toBool(auto_renew), s.id]);
        await log(user, 'subscription_edit', `#${s.id}`, +id);
        return clientSummary(+id);
      }
      if (method === 'POST' && sub === 'notes') {
        await run('INSERT INTO client_notes (client_id, title, body, user_id) VALUES (?,?,?,?)', [+id, body.title || '', body.body || '', user?.id || null]);
        return clientSummary(+id);
      }
      if (method === 'POST' && sub === 'phones') {
        await run('INSERT INTO client_phones (client_id, phone, label) VALUES (?,?,?)', [+id, body.phone, body.label || '']);
        return clientSummary(+id);
      }
    }

    // ----- kiosks extra actions -----
    if (res === 'kiosks' && method === 'GET' && !id) {
      const rows = await all(`SELECT k.*, t.name AS type_name, l.name AS location_name, r.name AS room_name, f.name AS filter_name, sc.name AS schedule_name,
        (SELECT c.fname || ' ' || c.lname FROM sessions s JOIN clients c ON c.id=s.client_id WHERE s.kiosk_id=k.id AND s.ended_at IS NULL LIMIT 1) AS in_use_by
        FROM kiosks k LEFT JOIN kiosk_types t ON t.id=k.type_id LEFT JOIN locations l ON l.id=k.location_id LEFT JOIN rooms r ON r.id=k.room_id
        LEFT JOIN filter_levels f ON f.id=k.filter_level_id LEFT JOIN schedules sc ON sc.id=k.schedule_id ORDER BY k.name`);
      for (const r of rows) { r.printer_ids = (await all('SELECT printer_id FROM kiosk_printers WHERE kiosk_id=?', [r.id])).map(x => x.printer_id); r.up_to_date = r.app_version === APP_VERSION; r.latest_version = APP_VERSION; }
      return rows;
    }
    if (res === 'kiosks' && id && sub === 'report' && method === 'GET') {
      const k = await first(`SELECT k.*, t.name AS type_name, t.price_per_min, f.name AS filter_name, l.name AS location_name, r.name AS room_name
        FROM kiosks k LEFT JOIN kiosk_types t ON t.id=k.type_id LEFT JOIN filter_levels f ON f.id=k.filter_level_id LEFT JOIN locations l ON l.id=k.location_id LEFT JOIN rooms r ON r.id=k.room_id WHERE k.id=?`, [+id]);
      if (!k) fail(404, 'נישט געפונען');
      const from = query.from || '2000-01-01', to = (query.to || '2999-12-31') + ' 23:59:59';
      const sess = await first(`SELECT COUNT(*) n, COUNT(DISTINCT client_id) accounts, COALESCE(SUM(minutes),0) minutes FROM sessions WHERE kiosk_id=? AND started_at BETWEEN ? AND ?`, [+id, from, to]);
      const prints = await first(`SELECT COALESCE(SUM(CASE WHEN kind='bw_print' THEN qty ELSE 0 END),0) bw, COALESCE(SUM(CASE WHEN kind='color_print' THEN qty ELSE 0 END),0) color FROM usage_events WHERE kiosk_id=? AND created_at BETWEEN ? AND ?`, [+id, from, to]);
      const used = await first(`SELECT COALESCE(SUM(credits),0) c FROM usage_events WHERE kiosk_id=? AND created_at BETWEEN ? AND ?`, [+id, from, to]);
      const topCustomers = await all(`SELECT c.id, c.fname, c.lname, COUNT(*) sessions, COALESCE(SUM(s.minutes),0) minutes FROM sessions s JOIN clients c ON c.id=s.client_id WHERE s.kiosk_id=? AND s.started_at BETWEEN ? AND ? GROUP BY c.id ORDER BY minutes DESC LIMIT 10`, [+id, from, to]);
      const recentSessions = await all(`SELECT s.*, c.fname, c.lname FROM sessions s LEFT JOIN clients c ON c.id=s.client_id WHERE s.kiosk_id=? AND s.started_at BETWEEN ? AND ? ORDER BY s.id DESC LIMIT 50`, [+id, from, to]);
      const online = k.last_seen && (Date.now() - Date.parse(k.last_seen.replace(' ', 'T') + 'Z')) < 3 * 60000;
      return { kiosk: { ...k, online, up_to_date: k.app_version === APP_VERSION, latest_version: APP_VERSION }, stats: { sessions: sess.n, accounts: sess.accounts, minutes: sess.minutes, bw: prints.bw, color: prints.color, used: round2(used.c), ppm: k.price_per_min || 1 }, topCustomers, recentSessions };
    }
    if (res === 'kiosks' && id && sub === 'watch' && method === 'POST') {
      // start (or stop) silent live view – needs the משגיח code
      const st = await getSettings();
      if (body.stop) { await run('UPDATE kiosks SET watch_until=NULL, watch_token=NULL WHERE id=?', [+id]); return { ok: true }; }
      if (!st.monitor_code_hash) fail(400, 'קודם שטעל אן א משגיח־קאָד אין די סעטינגס.');
      if (!(await checkPassword(String(body.code || ''), st.monitor_code_hash))) fail(401, 'דער קאָד איז נישט ריכטיג');
      const token = randomToken(12);
      await run("UPDATE kiosks SET watch_until=datetime('now','+40 seconds'), watch_token=? WHERE id=?", [token, +id]);
      await log(user, 'kiosk_watch', `#${id}`);
      return { ok: true, watch_token: token };
    }
    if (res === 'kiosks' && id && sub === 'frame' && method === 'GET') {
      const k = await first('SELECT watch_token, watch_until FROM kiosks WHERE id=?', [+id]);
      if (!k || !k.watch_token || query.wt !== k.watch_token) fail(401, 'נישט ערלויבט');
      await run("UPDATE kiosks SET watch_until=datetime('now','+40 seconds') WHERE id=?", [+id]);   // keep it alive while watching
      const f = await first('SELECT frame, at FROM kiosk_frames WHERE kiosk_id=?', [+id]);
      return { frame: f?.frame || null, at: f?.at || null, waiting: !f };
    }
    if (res === 'kiosks' && id && sub === 'support-request' && method === 'POST') {
      // the office asks this computer's customer for permission to connect
      const open = await first('SELECT id FROM sessions WHERE kiosk_id=? AND ended_at IS NULL', [+id]);
      if (!open) fail(400, 'קיינער איז יעצט נישט אריינגעלאגט אויף דעם קאמפיוטער');
      const mode = ['view', 'control'].includes(body.mode) ? body.mode : 'view';
      await run("UPDATE support_requests SET status='ended' WHERE kiosk_id=? AND direction='admin_to_client' AND status='pending'", [+id]);
      const r = await run("INSERT INTO support_requests (client_id, kiosk_id, session_id, direction, mode, status, created_at, updated_at) VALUES ((SELECT client_id FROM sessions WHERE id=?),?,?,?,?,'pending',?,?)", [open.id, +id, open.id, 'admin_to_client', mode, now(), now()]);
      await log(user, 'support_request', `${mode} → #${id}`);
      return { ok: true, request_id: r.lastId };
    }
    if (res === 'kiosks' && id && sub === 'support-status' && method === 'GET') {
      const req = await first('SELECT * FROM support_requests WHERE id=?', [+query.request_id]);
      const kk = await first('SELECT watch_token, control_until FROM kiosks WHERE id=?', [+id]);
      return { status: req?.status || 'gone', mode: req?.mode, watch_token: req?.status === 'approved' ? kk?.watch_token : null, control: !!(kk?.control_until && kk.control_until > now()) };
    }
    if (res === 'kiosks' && id && sub === 'input' && method === 'POST') {
      const kk = await first('SELECT watch_token, control_until FROM kiosks WHERE id=?', [+id]);
      if (!kk || query.wt !== kk.watch_token) fail(401, 'נישט ערלויבט');
      if (!(kk.control_until && kk.control_until > now())) fail(403, 'קיין קאנטראל־ערלויבעניש');
      await run("UPDATE kiosks SET watch_until=datetime('now','+60 seconds'), control_until=datetime('now','+60 seconds') WHERE id=?", [+id]);
      for (const ev of (body.events || []).slice(0, 50)) await run('INSERT INTO kiosk_input (kiosk_id, payload, created_at) VALUES (?,?,?)', [+id, JSON.stringify(ev), now()]);
      return { ok: true };
    }
    if (res === 'messages') {
      if (method === 'GET' && (id === 'threads' || (!id && !query.scope))) {
        // support inbox: one row per customer who has a support thread
        const rows = await all(`SELECT m.client_id, c.fname, c.lname, MAX(m.id) last_id, MAX(m.created_at) last_at,
          (SELECT body FROM messages WHERE scope='support' AND client_id=m.client_id ORDER BY id DESC LIMIT 1) last_body,
          SUM(CASE WHEN m.sender='client' AND m.seen_by_office=0 THEN 1 ELSE 0 END) unread
          FROM messages m LEFT JOIN clients c ON c.id=m.client_id WHERE m.scope='support' GROUP BY m.client_id ORDER BY last_id DESC LIMIT 200`);
        const pending = await all("SELECT sr.*, c.fname, c.lname, k.name AS kiosk_name FROM support_requests sr LEFT JOIN clients c ON c.id=sr.client_id LEFT JOIN kiosks k ON k.id=sr.kiosk_id WHERE sr.direction='client_to_admin' AND sr.status='pending' ORDER BY sr.id DESC");
        return { threads: rows, pending };
      }
      if (method === 'GET' && !id) {
        const scope = query.scope === 'room' ? 'room' : 'support';
        if (scope === 'room') return { messages: await all('SELECT m.*, c.fname, c.lname FROM messages m LEFT JOIN clients c ON c.id=m.client_id WHERE m.scope=? ORDER BY m.id DESC LIMIT 200', ['room']) };
        if (query.client_id) { await run("UPDATE messages SET seen_by_office=1 WHERE scope='support' AND client_id=? AND sender='client'", [+query.client_id]); }
        return { messages: await all('SELECT * FROM messages WHERE scope=? AND client_id=? ORDER BY id DESC LIMIT 200', ['support', +query.client_id]) };
      }
      if (method === 'POST' && !id) {
        const scope = body.scope === 'room' ? 'room' : 'support';
        const txt = String(body.body || '').trim().slice(0, 1000); if (!txt) fail(400, 'ליידיג');
        const r = await run('INSERT INTO messages (scope, client_id, sender, sender_name, body, created_at, seen_by_office) VALUES (?,?,?,?,?,?,1)',
          [scope, scope === 'support' ? +body.client_id : null, 'office', 'אפיס', txt, now()]);
        return { ok: true, id: r.lastId };
      }
      if (method === 'DELETE' && id) { await run('UPDATE messages SET deleted=1 WHERE id=?', [+id]); await log(user, 'message_delete', '#' + id); return { ok: true }; }
    }
    if (res === 'payments' && id && sub === 'receipt' && method === 'GET') {
      const r = await receiptData(+id); if (!r) fail(404, 'נישט געפונען');
      return r;
    }
    if (res === 'payments' && id && sub === 'email-receipt' && method === 'POST') {
      const r = await receiptData(+id); const s2 = await getSettings();
      if (!r?.client?.email) fail(400, 'דער קונה האט נישט קיין אימעיל');
      const sent = await sendReceiptEmail(r, s2, env);
      return { sent, email: r.client.email };
    }
    if (res === 'kiosks' && id && sub === 'command' && method === 'POST') {
      if (body.command === 'disable' || body.command === 'enable') await run('UPDATE kiosks SET disabled=? WHERE id=?', [body.command === 'disable' ? 1 : 0, +id]);
      await run('UPDATE kiosks SET pending_command=? WHERE id=?', [body.command, +id]);
      await log(user, 'kiosk_command', `${body.command} → #${id}`);
      return { ok: true };
    }
    if (res === 'kiosks' && id && sub === 'new-key' && method === 'POST') {
      const key = randomToken(16);
      await run('UPDATE kiosks SET device_key=? WHERE id=?', [key, +id]);
      await log(user, 'kiosk_key', `#${id}`);
      return { device_key: key };
    }
    if (res === 'kiosks' && id && sub === 'printers' && method === 'PUT') {
      await run('DELETE FROM kiosk_printers WHERE kiosk_id=?', [+id]);
      for (const pid of body.printer_ids || []) await run('INSERT INTO kiosk_printers (kiosk_id, printer_id) VALUES (?,?)', [+id, +pid]);
      return { ok: true };
    }

    // ----- pricing grid -----
    if (res === 'pricing') {
      if (method === 'GET') return all('SELECT * FROM type_printer_prices');
      if (method === 'PUT') {
        await run('DELETE FROM type_printer_prices');
        for (const r of body.rows || []) {
          if (r.bw_credits === '' && r.color_credits === '') continue;
          await run('INSERT INTO type_printer_prices (type_id, printer_id, bw_credits, color_credits) VALUES (?,?,?,?)',
            [+r.type_id, +r.printer_id, r.bw_credits === '' ? null : +r.bw_credits, r.color_credits === '' ? null : +r.color_credits]);
        }
        await log(user, 'pricing', 'פּרייזן געטוישט');
        return all('SELECT * FROM type_printer_prices');
      }
    }

    // ----- sessions (end from admin) -----
    if (res === 'sessions' && id && sub === 'end' && method === 'POST') {
      const s = await first('SELECT * FROM sessions WHERE id=?', [+id]);
      if (!s || s.ended_at) fail(400, 'שוין פארענדיגט');
      await run('UPDATE sessions SET ended_at=?, end_reason=? WHERE id=?', [now(), 'admin', +id]);
      await run('UPDATE kiosks SET pending_command=? WHERE id=?', ['logout', s.kiosk_id]);
      await light(s.kiosk_id, 'green');
      await log(user, 'session_end', `#${id}`, s.client_id);
      return { ok: true };
    }

    // ----- reports -----
    if (res === 'reports') {
      const from = query.from || '2000-01-01', to = (query.to || '2999-12-31') + ' 23:59:59';
      if (id === 'by-level') {
        const rows = await all(`SELECT COALESCE(fl.name,'נישט אויסגעקליבן') level, COUNT(DISTINCT s.client_id) accounts, COUNT(*) sessions, COALESCE(SUM(s.minutes),0) minutes FROM sessions s LEFT JOIN clients c ON c.id=s.client_id LEFT JOIN filter_levels fl ON fl.id=c.filter_level_id WHERE s.started_at BETWEEN ? AND ? GROUP BY fl.id ORDER BY minutes DESC`, [from, to]);
        const tot = await first(`SELECT COUNT(DISTINCT client_id) accounts, COUNT(*) sessions, COALESCE(SUM(minutes),0) minutes FROM sessions WHERE started_at BETWEEN ? AND ?`, [from, to]);
        return { rows, tot };
      }
      if (id === 'by-kiosk') {
        const rows = await all(`SELECT COALESCE(k.name, 'קיאסק ' || s.kiosk_id) kiosk, k.device_key, COUNT(DISTINCT s.client_id) accounts, COUNT(*) sessions, COALESCE(SUM(s.minutes),0) minutes, MIN(s.started_at) first_at, MAX(s.started_at) last_at FROM sessions s LEFT JOIN kiosks k ON k.id=s.kiosk_id WHERE s.started_at BETWEEN ? AND ? GROUP BY s.kiosk_id ORDER BY minutes DESC`, [from, to]);
        return { rows };
      }
      if (id === 'by-user') {
        const rows = await all(`SELECT s.client_id id, c.fname, c.lname, COALESCE(fl.name,'—') level, c.active, COUNT(*) sessions, COUNT(DISTINCT s.kiosk_id) kiosks, COALESCE(SUM(s.minutes),0) minutes, MIN(s.started_at) first_at, MAX(s.started_at) last_at FROM sessions s LEFT JOIN clients c ON c.id=s.client_id LEFT JOIN filter_levels fl ON fl.id=c.filter_level_id WHERE s.started_at BETWEEN ? AND ? GROUP BY s.client_id ORDER BY minutes DESC LIMIT 1000`, [from, to]);
        return { rows };
      }
      if (id === 'by-month') {
        const rows = await all(`SELECT substr(s.started_at,1,7) month, COUNT(DISTINCT s.client_id) accounts, COUNT(DISTINCT s.kiosk_id) kiosks, COUNT(*) sessions, COALESCE(SUM(s.minutes),0) minutes FROM sessions s WHERE s.started_at BETWEEN ? AND ? GROUP BY month ORDER BY month DESC`, [from, to]);
        return { rows };
      }
      if (id === 'usage') {
        const w = ['u.created_at BETWEEN ? AND ?'], p = [from, to];
        if (query.kind) { w.push('u.kind=?'); p.push(query.kind); }
        if (query.client) { w.push("(c.fname || ' ' || c.lname) LIKE ?"); p.push('%' + query.client + '%'); }
        if (query.kiosk_id) { w.push('u.kiosk_id=?'); p.push(+query.kiosk_id); }
        return all(`SELECT u.*, c.fname, c.lname, k.name AS kiosk_name, pr.name AS printer_name FROM usage_events u LEFT JOIN clients c ON c.id=u.client_id LEFT JOIN kiosks k ON k.id=u.kiosk_id LEFT JOIN printers pr ON pr.id=u.printer_id WHERE ${w.join(' AND ')} ORDER BY u.id DESC LIMIT 1000`, p);
      }
      if (id === 'sessions') {
        const w = ['s.started_at BETWEEN ? AND ?'], p = [from, to];
        if (query.client) { w.push("(c.fname || ' ' || c.lname) LIKE ?"); p.push('%' + query.client + '%'); }
        if (query.kiosk_id) { w.push('s.kiosk_id=?'); p.push(+query.kiosk_id); }
        if (query.min_minutes) { w.push('s.minutes >= ?'); p.push(+query.min_minutes); }
        return all(`SELECT s.*, c.fname, c.lname, k.name AS kiosk_name FROM sessions s LEFT JOIN clients c ON c.id=s.client_id LEFT JOIN kiosks k ON k.id=s.kiosk_id WHERE ${w.join(' AND ')} ORDER BY s.id DESC LIMIT 1000`, p);
      }
      if (id === 'credits') {
        const w = ['l.created_at BETWEEN ? AND ?'], p = [from, to];
        if (query.kind) { w.push('l.kind=?'); p.push(query.kind); }
        if (query.client) { w.push("(c.fname || ' ' || c.lname) LIKE ?"); p.push('%' + query.client + '%'); }
        return all(`SELECT l.*, c.fname, c.lname, u.fname AS user_name FROM credit_ledger l LEFT JOIN clients c ON c.id=l.client_id LEFT JOIN users u ON u.id=l.user_id WHERE ${w.join(' AND ')} ORDER BY l.id DESC LIMIT 1000`, p);
      }
      if (id === 'payments') {
        const w = ['p.created_at BETWEEN ? AND ?'], pr = [from, to];
        if (query.method) { w.push('p.method=?'); pr.push(query.method); }
        if (query.tax_exempt === '1') w.push('p.tax=0');
        const rows = await all(`SELECT p.*, c.fname, c.lname, u.fname AS user_name FROM payments p LEFT JOIN clients c ON c.id=p.client_id LEFT JOIN users u ON u.id=p.user_id WHERE ${w.join(' AND ')} ORDER BY p.id DESC LIMIT 2000`, pr);
        const totals = await first(`SELECT COALESCE(SUM(subtotal),0) subtotal, COALESCE(SUM(tax),0) tax, COALESCE(SUM(total),0) total, COUNT(*) n FROM payments p WHERE ${w.join(' AND ')}`, pr);
        const byMethod = await all(`SELECT method, COALESCE(SUM(total),0) total, COUNT(*) n FROM payments p WHERE ${w.join(' AND ')} GROUP BY method`, pr);
        return { rows, totals, byMethod };
      }
      if (id === 'auto-renew') {
        return all(`SELECT cs.*, c.fname, c.lname, sp.name FROM client_subscriptions cs JOIN clients c ON c.id=cs.client_id JOIN subscription_packages sp ON sp.id=cs.package_id WHERE cs.auto_renew=1 AND cs.status='active' ORDER BY cs.expires_at`);
      }
      if (id === 'activity') {
        const w = ['a.created_at BETWEEN ? AND ?'], p = [from, to];
        if (query.user_id) { w.push('a.user_id=?'); p.push(+query.user_id); }
        return all(`SELECT a.*, u.fname AS user_name, c.fname AS cfname, c.lname AS clname FROM activity a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN clients c ON c.id=a.client_id WHERE ${w.join(' AND ')} ORDER BY a.id DESC LIMIT 500`, p);
      }
      if (id === 'logs') {
        // the kashrus log: what was open on each computer
        const w = ['kl.at BETWEEN ? AND ?'], p = [from, to];
        if (query.kiosk_id) { w.push('kl.kiosk_id=?'); p.push(+query.kiosk_id); }
        if (query.client) { w.push("(c.fname || ' ' || c.lname) LIKE ?"); p.push('%' + query.client + '%'); }
        if (query.q) { w.push('(kl.title LIKE ? OR kl.app LIKE ? OR kl.url LIKE ?)'); p.push('%' + query.q + '%', '%' + query.q + '%', '%' + query.q + '%'); }
        return all(`SELECT kl.*, k.name AS kiosk_name, c.fname, c.lname FROM kiosk_logs kl LEFT JOIN kiosks k ON k.id=kl.kiosk_id LEFT JOIN clients c ON c.id=kl.client_id WHERE ${w.join(' AND ')} ORDER BY kl.id DESC LIMIT 2000`, p);
      }
      if (id === 'comparison') {
        // this range vs the same-length range right before it (like the old Simplified Comparison Report)
        const spanDays = Math.max(1, Math.round((Date.parse((query.to || '2999-12-31')) - Date.parse(query.from || '2000-01-01')) / 864e5) + 1);
        const prevTo = (await first(`SELECT date(?, '-1 day') d`, [query.from || '2000-01-01']))?.d + ' 23:59:59';
        const prevFrom = (await first(`SELECT date(?, '-${spanDays} days') d`, [query.from || '2000-01-01']))?.d + ' 00:00:00';
        const payNet = async (a, b) => (await first('SELECT COALESCE(SUM(subtotal),0) sub, COALESCE(SUM(tax),0) tax, COALESCE(SUM(total),0) total, COUNT(*) n FROM payments WHERE created_at BETWEEN ? AND ?', [a, b]));
        const minutesIn = async (a, b) => (await first("SELECT COALESCE(SUM(qty),0) q FROM usage_events WHERE kind='minute' AND created_at BETWEEN ? AND ?", [a, b]))?.q || 0;
        const printsIn = async (a, b) => (await first("SELECT COALESCE(SUM(qty),0) q FROM usage_events WHERE kind IN ('bw_print','color_print') AND created_at BETWEEN ? AND ?", [a, b]))?.q || 0;
        const sessionsIn = async (a, b) => (await first('SELECT COUNT(*) n, COUNT(DISTINCT client_id) u FROM sessions WHERE started_at BETWEEN ? AND ?', [a, b]));
        const newClients = async (a, b) => (await first('SELECT COUNT(*) n FROM clients WHERE created_at BETWEEN ? AND ?', [a, b]))?.n || 0;
        const curP = await payNet(from, to), prvP = await payNet(prevFrom, prevTo);
        const curS = await sessionsIn(from, to), prvS = await sessionsIn(prevFrom, prevTo);
        const rows = [
          { cat: 'איינגענומען (אן טעקס)', cur: round2(curP.sub), prev: round2(prvP.sub), money: 1 },
          { cat: 'טעקס', cur: round2(curP.tax), prev: round2(prvP.tax), money: 1 },
          { cat: 'סך הכל', cur: round2(curP.total), prev: round2(prvP.total), money: 1 },
          { cat: 'צאלונגען', cur: curP.n, prev: prvP.n },
          { cat: 'סעסיעס', cur: curS.n, prev: prvS.n },
          { cat: 'קונים (באזונדערע)', cur: curS.u, prev: prvS.u },
          { cat: 'מינוטן גענוצט', cur: await minutesIn(from, to), prev: await minutesIn(prevFrom, prevTo) },
          { cat: 'בלעטער געדרוקט', cur: await printsIn(from, to), prev: await printsIn(prevFrom, prevTo) },
          { cat: 'נייע קונים', cur: await newClients(from, to), prev: await newClients(prevFrom, prevTo) },
        ];
        return { rows, period: { from, to, prevFrom, prevTo } };
      }
    }

    // ----- users: password -----
    if (res === 'users' && method === 'POST' && !id) {
      if (user?.role !== 'admin') fail(403, 'נאר אן אדמין קען צולייגן ארבעטער');
      if (!body.email || !body.password) fail(400, 'אימעיל און פּאַסוואָרט זענען נייטיג');
      const r = await run('INSERT INTO users (fname,lname,email,password_hash,role,location_id,active) VALUES (?,?,?,?,?,?,?)',
        [body.fname || '', body.lname || '', body.email, await hashPassword(body.password), (await first("SELECT COUNT(*) n FROM users WHERE role='admin'")).n ? (body.role || 'staff') : 'admin', body.location_id || null, 1]);
      await log(user, 'user_add', body.email);
      return first('SELECT id,fname,lname,email,role,location_id,active FROM users WHERE id=?', [r.lastId]);
    }
    if (res === 'users' && method === 'PUT' && id && body.password) {
      await run('UPDATE users SET password_hash=? WHERE id=?', [await hashPassword(body.password), +id]);
    }
    if (res === 'users' && method === 'GET' && !id) return all('SELECT id,fname,lname,email,role,location_id,active,created_at FROM users ORDER BY id');

    // ----- generic CRUD -----
    if (CRUD[res]) {
      const cols = CRUD[res];
      if (method === 'GET' && !id) return all(`SELECT * FROM ${res} ORDER BY ${cols.includes('sort') ? 'sort, ' : ''}id`);
      if (method === 'GET' && id) return first(`SELECT * FROM ${res} WHERE id=?`, [+id]);
      if (method === 'POST' && !id) {
        const use = cols.filter(c => c in body);
        if (res === 'kiosks') { use.push('device_key'); body.device_key = randomToken(16); }
        const r = await run(`INSERT INTO ${res} (${use.join(',')}) VALUES (${use.map(() => '?').join(',')})`, use.map(c => c === 'device_key' ? body[c] : cleanVal(c, body[c])));
        if (body.is_default && res === 'filter_levels') await run('UPDATE filter_levels SET is_default=0 WHERE id<>?', [r.lastId]);
        await log(user, res + '_add', body.name || '');
        return first(`SELECT * FROM ${res} WHERE id=?`, [r.lastId]);
      }
      if (method === 'PUT' && id) {
        const use = cols.filter(c => c in body);
        if (use.length) await run(`UPDATE ${res} SET ${use.map(c => c + '=?').join(',')} WHERE id=?`, [...use.map(c => cleanVal(c, body[c])), +id]);
        if (toBool(body.is_default) && res === 'filter_levels') await run('UPDATE filter_levels SET is_default=0 WHERE id<>?', [+id]);
        await log(user, res + '_edit', body.name || '#' + id);
        return first(`SELECT * FROM ${res} WHERE id=?`, [+id]);
      }
      if (method === 'DELETE' && id) {
        if (res === 'users' && +id === user?.id) fail(400, 'מען קען נישט אויסמעקן זיך אליין');
        if (res === 'kiosks') {
          const open = await first('SELECT id FROM sessions WHERE kiosk_id=? AND ended_at IS NULL', [+id]);
          if (open) fail(400, 'איינער נוצט יעצט דעם קאמפיוטער');
          await run('DELETE FROM kiosk_printers WHERE kiosk_id=?', [+id]);
        }
        if (res === 'printers') { await run('DELETE FROM kiosk_printers WHERE printer_id=?', [+id]); await run('DELETE FROM type_printer_prices WHERE printer_id=?', [+id]); }
        const row = await first(`SELECT * FROM ${res} WHERE id=?`, [+id]);
        await run(`DELETE FROM ${res} WHERE id=?`, [+id]);
        await log(user, res + '_delete', row?.name || '#' + id);
        return { ok: true };
      }
    }
    fail(404, 'נישט געפונען: ' + parts.join('/'));
  }

  // ---------- KIOSK (computer) ROUTES ----------
  async function kioskByKey(key) {
    if (!key) fail(401, 'no device key');
    const k = await first(`SELECT k.*, t.price_per_min, t.min_charge_min, t.name AS type_name, t.device_kind FROM kiosks k LEFT JOIN kiosk_types t ON t.id=k.type_id WHERE k.device_key=?`, [key]);
    if (!k) fail(401, 'unknown device');
    return k;
  }
  // computers (other than this one) where this account is logged in right now
  async function otherComputers(client_id, kiosk_id) {
    const rows = await all(`SELECT k.name FROM sessions s JOIN kiosks k ON k.id=s.kiosk_id WHERE s.client_id=? AND s.kiosk_id<>? AND s.ended_at IS NULL AND s.last_tick >= ? ORDER BY s.started_at`,
      [client_id, kiosk_id, new Date(Date.now() - 5 * 60000).toISOString().replace('T', ' ').slice(0, 19)]);
    return rows.map(r => r.name);
  }
  async function balanceInfo(client_id, kiosk) {
    const c = await first('SELECT id, fname, lname, credits, unlimited, unlimited_prints FROM clients WHERE id=?', [client_id]);
    if (c.unlimited) {
      const others0 = await otherComputers(client_id, kiosk.id);
      return { computers: others0.length + 1, other_computers: others0, client: { id: c.id, name: `${c.fname} ${c.lname}`.trim(), credits: c.credits }, subscription: null, minutes_left: 100000, unlimited: true, unlimited_prints: !!c.unlimited_prints, is_unlimited: true };
    }
    const sub = await activeSubscription(client_id, kiosk);
    const ppm = kiosk.price_per_min || 1;
    let minutes_left = Math.floor((c.credits || 0) / ppm);
    let sub_minutes = null;
    if (sub) {
      sub_minutes = sub.minutes_left === null ? Infinity : sub.minutes_left;
      if (sub.daily_limit_min) sub_minutes = Math.min(sub_minutes, Math.max(0, sub.daily_limit_min - await minutesUsedToday(client_id, true)));
      minutes_left += sub_minutes === Infinity ? 100000 : sub_minutes;
    }
    const others = await otherComputers(client_id, kiosk.id);
    const computers = others.length + 1;
    // with several computers the balance goes down that many times faster
    if (computers > 1 && sub_minutes !== Infinity) minutes_left = Math.floor(minutes_left / computers);
    return { computers, other_computers: others, client: { id: c.id, name: `${c.fname} ${c.lname}`.trim(), credits: c.credits }, subscription: sub ? { name: sub.name, minutes_left: sub.minutes_left, bw_left: sub.bw_left, color_left: sub.color_left, expires_at: sub.expires_at } : null, minutes_left: Math.min(minutes_left, 100000), unlimited: sub_minutes === Infinity };
  }

  async function kioskRoute(method, action, body, key) {
    const k = await kioskByKey(key);
    const s = await getSettings();
    await run('UPDATE kiosks SET last_seen=?, app_version=COALESCE(?, app_version) WHERE id=?', [now(), body?.app_version || null, k.id]);

    if (action === 'config') {
      const schedule = k.schedule_id ? await first('SELECT * FROM schedules WHERE id=?', [k.schedule_id]) : null;
      const filter = k.filter_level_id ? await first('SELECT * FROM filter_levels WHERE id=?', [k.filter_level_id]) : await first('SELECT * FROM filter_levels WHERE is_default=1');
      const printers = await all('SELECT p.* FROM printers p JOIN kiosk_printers kp ON kp.printer_id=p.id WHERE kp.kiosk_id=? AND p.active=1', [k.id]);
      for (const p of printers) { p.bw_price = await printPrice(k, p, false); p.color_price = await printPrice(k, p, true); }
      const pending = k.pending_command;
      if (pending) await run('UPDATE kiosks SET pending_command=NULL WHERE id=?', [k.id]);
      const loc = k.location_id ? await first('SELECT * FROM locations WHERE id=?', [k.location_id]) : null;
      let fips = {}; try { fips = JSON.parse(k.filter_ips || '{}'); } catch {}
      return {
        app_version: APP_VERSION,
        network: { enabled: !!s.filter_levels_enabled, default_ip: fips.default || null, admin_ip: fips.admin || null, mask: loc?.subnet_mask || null, gateway: loc?.gateway || null, dns1: loc?.dns1 || null, dns2: loc?.dns2 || null },
        emergency_hash: s.emergency_code_hash || null,
        disabled: !!k.disabled,
        offline_login: !!s.offline_login,
        shelly_ip: k.shelly_ip || null,
        kashrus_log: !!s.kashrus_log,
        monitor_notice: s.monitor_notice_on ? (s.monitor_notice || '') : '',
        kiosk: { id: k.id, name: k.name, type: k.type_name, mode: k.mode || 'full', price_per_min: k.price_per_min, auto_logout_min: k.auto_logout_min, idle_logout_min: k.idle_logout_min, restart_mode: k.restart_mode, restart_day: k.restart_day, restart_time: k.restart_time, allow_register: !!k.allow_register && !!s.allow_self_register, cleanup: !!k.cleanup_on_logout, active: !!k.active },
        open: !!k.active && isOpen(schedule?.hours, s.timezone),
        filter, printers, command: pending,
        settings: { title: s.kiosk_title, login_with: s.login_with, register_required: s.register_required, register_shown: s.register_shown, logout_mode: s.logout_mode, logout_warning_text: s.logout_warning_text, cleanup_files: s.cleanup_files, cleanup_browsers: s.cleanup_browsers, cleanup_clipboard: s.cleanup_clipboard, cleanup_print_queue: s.cleanup_print_queue, low_credit_warning_min: s.low_credit_warning_min, inactive_message: s.inactive_message, terms_text: s.terms_text, credit_name: s.credit_name, self_edit_profile: !!s.self_edit_profile, filter_change_mode: s.filter_change_mode, cash_hint: s.cash_hint, reset_by_email: !!s.reset_by_email, reset_by_sms: !!s.reset_by_sms, reset_by_card: !!s.reset_by_card, first_password_self: !!s.first_password_self, store_phone: s.store_phone || '', support_email: s.support_email || '' },
        credit_packages: await all('SELECT id, name, credits, price, description, featured, featured_text FROM credit_packages WHERE active=1 ORDER BY sort'),
        subscription_packages: (await all('SELECT id, name, minutes, daily_limit_min, bw_prints, color_prints, price, auto_renew_price, duration_type, duration, kiosk_type_ids, description, featured FROM subscription_packages WHERE active=1 ORDER BY sort')).filter(p => { let t = []; try { t = JSON.parse(p.kiosk_type_ids || '[]'); } catch {} return !t.length || t.map(Number).includes(k.type_id); }),
        home: { tabs: await all('SELECT id, name FROM shortcut_tabs ORDER BY sort, id'), apps: await all('SELECT id, name, icon, kind, target, tab_id FROM shortcuts WHERE active=1 ORDER BY sort, id') },
        store: { enabled: !!s.kiosk_store, provider: s.payment_provider, tax_percent: s.tax_percent, currency: s.currency },
      };
    }

    if (action === 'register') {
      if (!k.allow_register || !s.allow_self_register) fail(403, 'רעדזשיסטרירן איז נישט ערלויבט');
      for (const f of s.register_required || []) if (!body[f]) fail(400, 'פעלט: ' + f);
      if (!body.password || body.password.length < 4) fail(400, 'דער פּאַסוואָרט מוז זיין כאטש 4 אותיות');
      if (body.phone && await first('SELECT id FROM clients WHERE phone=?', [body.phone])) fail(400, 'דער טעלעפאן איז שוין רעדזשיסטרירט');
      if (body.email && await first("SELECT id FROM clients WHERE email=? AND email<>''", [body.email])) fail(400, 'דער אימעיל איז שוין רעדזשיסטרירט');
      const r = await run(`INSERT INTO clients (fname,lname,email,phone,address,city,password_hash) VALUES (?,?,?,?,?,?,?)`,
        [body.fname || '', body.lname || '', body.email || '', body.phone || '', body.address || '', body.city || '', await hashPassword(body.password)]);
      return { ok: true, client: { id: r.lastId, name: `${body.fname || ''} ${body.lname || ''}`.trim(), credits: 0 }, buy_token: await buyToken(r.lastId, k.id) };
    }

    if (action === 'identify') {
      // step 1 of login: find the customer by phone / email, return only the first name
      if (!k.active) fail(403, s.inactive_message);
      const login = String(body.login || '').trim();
      const digits = login.replace(/\D/g, '');
      let c = null;
      if (s.login_with !== 'email' && digits.length >= 7) c = await first(`SELECT id, fname, active, kiosk_access FROM clients WHERE REPLACE(REPLACE(REPLACE(REPLACE(phone,'-',''),' ',''),'(',''),')','') = ?`, [digits]);
      if (!c && s.login_with !== 'phone') c = await first("SELECT id, fname, active, kiosk_access FROM clients WHERE LOWER(email)=LOWER(?) AND email<>''", [login]);
      if (!c) fail(404, 'מיר האבן נישט געפונען דעם ' + (s.login_with === 'email' ? 'אימעיל' : s.login_with === 'phone' ? 'טעלעפאן' : 'טעלעפאן אדער אימעיל'));
      if (!c.active || !c.kiosk_access) fail(403, 'דיין אקאונט איז אפגעשטעלט. רעד מיט׳ן אפיס.');
      const hp = await first('SELECT password_hash FROM clients WHERE id=?', [c.id]);
      return { fname: c.fname, needs_password: !hp.password_hash, can_set_password: !hp.password_hash && !!s.first_password_self };
    }

    if (action === 'set-password') {
      // first password for a customer who has none (brought over from the old system)
      if (!s.first_password_self) fail(403, 'ביטע גיי צום אפיס צו מאכן א פּאַסוואָרט.');
      const login = String(body.login || '').trim(), digits = login.replace(/\D/g, '');
      let c = digits.length >= 7 ? await first(`SELECT * FROM clients WHERE REPLACE(REPLACE(REPLACE(REPLACE(phone,'-',''),' ',''),'(',''),')','') = ?`, [digits]) : null;
      if (!c) c = await first("SELECT * FROM clients WHERE LOWER(email)=LOWER(?) AND email<>''", [login]);
      if (!c || c.password_hash) fail(400, 'מען קען נישט מאכן א פּאַסוואָרט דא. רעד מיט׳ן אפיס.');
      if (!body.password || String(body.password).length < 4) fail(400, 'דער פּאַסוואָרט מוז זיין כאטש 4 אותיות');
      await run('UPDATE clients SET password_hash=? WHERE id=?', [await hashPassword(body.password), c.id]);
      await log(null, 'client_first_password', k.name, c.id);
      return { ok: true };
    }

    if (action === 'login') {
      if (!k.active) fail(403, s.inactive_message);
      const schedule = k.schedule_id ? await first('SELECT * FROM schedules WHERE id=?', [k.schedule_id]) : null;
      if (!isOpen(schedule?.hours, s.timezone)) fail(403, s.inactive_message);
      const login = String(body.login || '').trim();
      const digits = login.replace(/\D/g, '');
      let c = null;
      if (s.login_with !== 'email' && digits.length >= 7) c = await first(`SELECT * FROM clients WHERE REPLACE(REPLACE(REPLACE(REPLACE(phone,'-',''),' ',''),'(',''),')','') = ?`, [digits]);
      if (!c && s.login_with !== 'phone') c = await first("SELECT * FROM clients WHERE LOWER(email)=LOWER(?) AND email<>''", [login]);
      if (c && !c.password_hash) fail(401, s.first_password_self ? 'מאך קודם א פּאַסוואָרט.' : 'דו האסט נאך נישט קיין פּאַסוואָרט אין דער נייער סיסטעם. ביטע גיי צום אפיס.');
      if (!c || !(await checkPassword(body.password, c.password_hash))) fail(401, 'טעלעפאן/אימעיל אדער פּאַסוואָרט איז נישט ריכטיג');
      if (!c.active || !c.kiosk_access) fail(403, 'דיין אקאונט איז אפגעשטעלט. רעד מיט׳ן אפיס.');
      if (!s.allow_unverified_login && !c.phone_verified) fail(403, 'דיין אקאונט איז נאך נישט באשטעטיגט.');
      const open = await first('SELECT * FROM sessions WHERE client_id=? AND kiosk_id=? AND ended_at IS NULL', [c.id, k.id]);
      // the same account may be on several computers at once (e.g. husband and wife); each computer charges separately
      const elsewhere = await otherComputers(c.id, k.id);
      if (elsewhere.length && !s.multi_login) fail(400, 'דו ביסט שוין אריינגעלאגט אויף אן אנדער קאמפיוטער (' + elsewhere.join(', ') + ')');
      if (elsewhere.length && !body.confirm_multi && !open) return { multi_confirm: true, others: elsewhere, count: elsewhere.length + 1 };
      const bal = await balanceInfo(c.id, k);
      if (k.mode === 'cash') {
        // the cash register: only for buying. no session, no timing — straight to the store.
        return { buy_only: true, ...bal, buy_token: await buyToken(c.id, k.id) };
      }
      if (!c.unlimited && bal.minutes_left < 1) {
        if (s.kiosk_store) return { need_credit: true, ...bal, buy_token: await buyToken(c.id, k.id), cash_hint: s.cash_hint || null };
        fail(402, 'נישט גענוג ' + s.credit_name + '. קויף ביים אפיס.');
      }
      let session_id = open?.id;
      if (!session_id) {
        const r = await run('INSERT INTO sessions (client_id, kiosk_id, started_at, last_tick) VALUES (?,?,?,?)', [c.id, k.id, now(), now()]);
        session_id = r.lastId;
      }
      const filter = c.filter_level_id ? await first('SELECT * FROM filter_levels WHERE id=?', [c.filter_level_id]) : null;
      let choose = null;
      if (s.filter_levels_enabled && !c.filter_level_id && s.customer_choose_filter_once) choose = await all('SELECT id, name, description FROM filter_levels WHERE visible=1 ORDER BY sort, id');
      const defLevel = filter || await first('SELECT * FROM filter_levels WHERE is_default=1');
      await light(k.id, 'red');
      return { session_id, ...bal, filter_override: filter, filter: s.filter_levels_enabled ? filterFor(k, defLevel?.id) : null, choose_filter: choose && choose.length ? choose : null };
    }

    if (action === 'sync') {
      // usage that happened while this computer had no internet
      const done = [];
      for (const ev of (body.events || []).slice(0, 200)) {
        const c = await first('SELECT id FROM clients WHERE id=?', [+ev.client_id]);
        if (!c || !ev.uid) continue;
        if (await first('SELECT id FROM sessions WHERE end_reason=?', ['offline:' + ev.uid])) { done.push(ev.uid); continue; }
        const minutes = Math.max(0, Math.round(num(ev.minutes)));
        const r = await run('INSERT INTO sessions (client_id, kiosk_id, started_at, ended_at, minutes, end_reason) VALUES (?,?,?,?,?,?)', [c.id, k.id, ev.started_at || now(), ev.ended_at || now(), minutes, 'offline:' + ev.uid]);
        let used = 0;
        if (minutes) { const cost = round2(minutes * (k.price_per_min || 1)); used += cost; await run('INSERT INTO usage_events (session_id, client_id, kiosk_id, kind, qty, credits) VALUES (?,?,?,?,?,?)', [r.lastId, c.id, k.id, 'minute', minutes, cost]); }
        for (const p of ev.prints || []) {
          const pr = await first('SELECT * FROM printers WHERE id=?', [+p.printer_id]); if (!pr) continue;
          const cost = round2(Math.max(1, num(p.pages, 1)) * await printPrice(k, pr, !!p.color)); used += cost;
          await run('INSERT INTO usage_events (session_id, client_id, kiosk_id, kind, qty, credits, printer_id) VALUES (?,?,?,?,?,?,?)', [r.lastId, c.id, k.id, p.color ? 'color_print' : 'bw_print', Math.max(1, num(p.pages, 1)), cost, pr.id]);
        }
        if (used) await changeCredits(c.id, -used, 'usage', { notes: k.name + ' – אן אינטערנעט', ref: 'session:' + r.lastId });
        await run('UPDATE sessions SET credits_used=? WHERE id=?', [used, r.lastId]);
        done.push(ev.uid);
      }
      return { done };
    }

    if (action === 'buy') {
      // a customer buys a package on the computer: with a buy token (before login) or during a session
      let client_id = null;
      if (body.buy_token) { const t = await first("SELECT * FROM kiosk_tokens WHERE token=? AND kiosk_id=? AND expires_at > datetime('now')", [body.buy_token, k.id]); client_id = t?.client_id; }
      else if (body.session_id) { const ss = await first('SELECT * FROM sessions WHERE id=? AND kiosk_id=? AND ended_at IS NULL', [+body.session_id, k.id]); client_id = ss?.client_id; }
      if (!client_id) fail(401, 'די צייט איז אויס. לאג זיך נאכאמאל אריין.');
      if (!s.kiosk_store) fail(403, 'קויפן איז נאר ביים אפיס');
      const c = await first('SELECT * FROM clients WHERE id=?', [client_id]);
      const isSub = body.kind === 'subscription';
      const pk = await first(`SELECT * FROM ${isSub ? 'subscription_packages' : 'credit_packages'} WHERE id=? AND active=1`, [+body.package_id]);
      if (!pk) fail(404, 'פעקעדזש נישט געפונען');
      const price = isSub && body.auto_renew && pk.auto_renew_price ? pk.auto_renew_price : pk.price;
      if (s.payment_provider === 'none') fail(402, 'קארטל־צאלונגען זענען נאך נישט אויפגעשטעלט. ביטע צאל ביים אפיס.');
      if (s.payment_provider !== 'demo') {
        // real card providers plug in here (Stripe / Helcim / Cardknox ...) once one is chosen
        fail(402, 'קארטל־צאלונגען זענען נאך נישט אויפגעשטעלט. ביטע צאל ביים אפיס.');
      }
      const pay = await recordPayment(c.id, price, 'card', isSub ? 'subscription' : 'credit_package', pk.name + ' (קיאסק)', null, c.tax_exempt);
      if (isSub) {
        const start = now();
        await run(`INSERT INTO client_subscriptions (client_id, package_id, minutes_left, bw_left, color_left, starts_at, expires_at, auto_renew) VALUES (?,?,?,?,?,?,?,?)`,
          [c.id, pk.id, pk.minutes, pk.bw_prints || 0, pk.color_prints || 0, start, addPeriod(start, pk.duration_type, pk.duration || 1), toBool(body.auto_renew)]);
      } else await changeCredits(c.id, pk.credits, 'purchase', { payment_type: 'card', amount_paid: pay.total, ref: 'payment:' + pay.id, notes: pk.name + ' (קיאסק)' });
      await log(null, 'kiosk_buy', `${pk.name} – ${pay.total}`, c.id);
      const receipt = await receiptData(pay.id);
      if (s.receipt_auto_email && c.email) receipt.emailed = await sendReceiptEmail(receipt, s, env);
      return { ok: true, payment: pay, receipt, ...(await balanceInfo(c.id, k)) };
    }

    if (action === 'app') {
      // the computer program's source files, for install and nightly self-update
      return { version: APP_VERSION, files: env.appFiles || {} };
    }

    if (action === 'log') {
      // the computer sends its activity log (what window/app was open) for the kashrus record
      if (!s.kashrus_log) return { ok: true, off: true };
      for (const e of (body.entries || []).slice(0, 300)) {
        if (e.uid && await first('SELECT id FROM kiosk_logs WHERE uid=?', [e.uid])) continue;
        let client_id = null;
        if (e.session_id) { const ss = await first('SELECT client_id FROM sessions WHERE id=? AND kiosk_id=?', [+e.session_id, k.id]); client_id = ss?.client_id || null; }
        await run('INSERT INTO kiosk_logs (kiosk_id, client_id, session_id, at, kind, title, app, url, uid) VALUES (?,?,?,?,?,?,?,?,?)',
          [k.id, client_id, e.session_id ? +e.session_id : null, e.at || now(), (e.kind || 'window').slice(0, 20), String(e.title || '').slice(0, 300), String(e.app || '').slice(0, 120), String(e.url || '').slice(0, 500), e.uid || null]);
      }
      return { ok: true };
    }

    if (action === 'heartbeat') {
      // every few seconds: the computer says it's alive and learns if it's being watched / controlled.
      const watching = !!(k.watch_until && k.watch_until > now());
      const controlling = !!(k.control_until && k.control_until > now());
      if (body.frame && (watching || controlling)) {
        await run('INSERT INTO kiosk_frames (kiosk_id, frame, at) VALUES (?,?,?) ON CONFLICT(kiosk_id) DO UPDATE SET frame=excluded.frame, at=excluded.at', [k.id, String(body.frame).slice(0, 400000), now()]);
      }
      // deliver queued control input, then clear it
      let input = [];
      if (controlling) {
        const rows = await all('SELECT id, payload FROM kiosk_input WHERE kiosk_id=? ORDER BY id LIMIT 100', [k.id]);
        input = rows.map(r => { try { return JSON.parse(r.payload); } catch { return null; } }).filter(Boolean);
        if (rows.length) await run(`DELETE FROM kiosk_input WHERE kiosk_id=? AND id<=?`, [k.id, rows[rows.length - 1].id]);
      }
      // a pending support request the office started (admin -> this customer)
      const pend = await first("SELECT id, mode FROM support_requests WHERE kiosk_id=? AND direction='admin_to_client' AND status='pending' ORDER BY id DESC LIMIT 1", [k.id]);
      return { watch: watching, control: controlling, interval: (watching || controlling) ? 1 : 4, input, support_request: pend ? { id: pend.id, mode: pend.mode } : null };
    }

    if (action === 'chat-list') {
      if (!s.chat_enabled) return { messages: [] };
      const scope = body.scope === 'room' ? 'room' : 'support';
      const after = +body.after || 0;
      let rows;
      if (scope === 'room') rows = await all('SELECT id, sender, sender_name, body, created_at, deleted FROM messages WHERE scope=? AND id>? ORDER BY id DESC LIMIT 80', ['room', after]);
      else { const cs = await first('SELECT client_id FROM sessions WHERE id=? AND kiosk_id=?', [+body.session_id, k.id]); rows = await all('SELECT id, sender, sender_name, body, created_at, deleted FROM messages WHERE scope=? AND client_id=? AND id>? ORDER BY id DESC LIMIT 80', ['support', cs?.client_id, after]); }
      return { messages: rows.reverse().map(m => ({ ...m, body: m.deleted ? null : m.body })) };
    }
    if (action === 'chat-send') {
      if (!s.chat_enabled) fail(403, 'טשעט איז נישט אנגעשאלטן');
      const cs = await first('SELECT client_id FROM sessions WHERE id=? AND kiosk_id=? AND ended_at IS NULL', [+body.session_id, k.id]);
      if (!cs) fail(401, 'לאג זיך אריין');
      const scope = body.scope === 'room' ? 'room' : 'support';
      if (scope === 'room' && !s.chat_room_enabled) fail(403, 'דער טשעט־צימער איז פארמאכט');
      const txt = String(body.body || '').trim().slice(0, 1000); if (!txt) fail(400, 'ליידיג');
      const c = await first('SELECT fname, lname FROM clients WHERE id=?', [cs.client_id]);
      const r = await run('INSERT INTO messages (scope, client_id, kiosk_id, sender, sender_name, body, created_at) VALUES (?,?,?,?,?,?,?)',
        [scope, cs.client_id, k.id, 'client', `${c.fname} ${c.lname}`.trim(), txt, now()]);
      return { ok: true, id: r.lastId };
    }
    if (action === 'support-request') {
      // the customer asks the office to connect to their computer (or just to chat)
      if (!s.support_access_enabled) fail(403, 'סופּאָרט איז נישט אנגעשאלטן');
      const cs = await first('SELECT id, client_id FROM sessions WHERE id=? AND kiosk_id=? AND ended_at IS NULL', [+body.session_id, k.id]);
      if (!cs) fail(401, 'לאג זיך אריין');
      const mode = ['view', 'control', 'chat'].includes(body.mode) ? body.mode : 'chat';
      await run("INSERT INTO support_requests (client_id, kiosk_id, session_id, direction, mode, status, created_at, updated_at) VALUES (?,?,?,?,?,'pending',?,?)",
        [cs.client_id, k.id, cs.id, 'client_to_admin', mode, now(), now()]);
      if (body.body) { const c = await first('SELECT fname, lname FROM clients WHERE id=?', [cs.client_id]); await run('INSERT INTO messages (scope, client_id, kiosk_id, sender, sender_name, body, created_at) VALUES (?,?,?,?,?,?,?)', ['support', cs.client_id, k.id, 'client', `${c.fname} ${c.lname}`.trim(), String(body.body).slice(0, 1000), now()]); }
      return { ok: true };
    }
    if (action === 'support-reply') {
      // the customer answers the office's request to connect (approve view / control / deny)
      const req = await first("SELECT * FROM support_requests WHERE id=? AND kiosk_id=? AND direction='admin_to_client' AND status='pending'", [+body.request_id, k.id]);
      if (!req) return { ok: true };
      if (!body.approve) { await run("UPDATE support_requests SET status='denied', updated_at=? WHERE id=?", [now(), req.id]); return { ok: true }; }
      const mode = body.mode === 'control' && req.mode === 'control' ? 'control' : 'view';
      const token = randomToken(12);
      if (mode === 'control') await run("UPDATE kiosks SET watch_until=datetime('now','+60 seconds'), control_until=datetime('now','+60 seconds'), watch_token=? WHERE id=?", [token, k.id]);
      else await run("UPDATE kiosks SET watch_until=datetime('now','+60 seconds'), watch_token=? WHERE id=?", [token, k.id]);
      await run("UPDATE support_requests SET status='approved', mode=?, updated_at=? WHERE id=?", [mode, now(), req.id]);
      return { ok: true };
    }

    // ----- forgot password (no session needed) -----
    const findByLogin = async (login) => {
      const digits = String(login || '').replace(/\D/g, '');
      let c = digits.length >= 7 ? await first(`SELECT * FROM clients WHERE REPLACE(REPLACE(REPLACE(REPLACE(phone,'-',''),' ',''),'(',''),')','') = ?`, [digits]) : null;
      if (!c) c = await first("SELECT * FROM clients WHERE LOWER(email)=LOWER(?) AND email<>''", [String(login || '')]);
      return c;
    };
    const maskEmail = e => e ? e.replace(/^(.).*(@.*)$/, (m, a, b) => a + '****' + b) : '';
    const maskPhone = p => p ? p.replace(/.(?=.{2})/g, '•') : '';
    if (action === 'reset-options') {
      const c = await findByLogin(body.login);
      if (!c) return { methods: [] };     // say nothing specific
      const methods = [];
      if (s.reset_by_email && c.email) methods.push({ k: 'email', to: maskEmail(c.email) });
      if (s.reset_by_sms && c.phone) methods.push({ k: 'sms', to: maskPhone(c.phone) });
      if (s.reset_by_card && c.card_last4) methods.push({ k: 'card' });
      methods.push({ k: 'office' });
      return { methods, fname: c.fname };
    }
    if (action === 'reset-send') {
      const c = await findByLogin(body.login); if (!c) fail(404, 'נישט געפונען');
      const method = body.method;
      const token = randomToken(16);
      const code = method === 'card' ? null : String(Math.floor(100000 + Math.random() * 900000));
      await run('INSERT INTO reset_tokens (token, client_id, code, method, verified, expires_at, created_at) VALUES (?,?,?,?,?,?,?)',
        [token, c.id, code, method, 0, new Date(Date.now() + 15 * 60000).toISOString().replace('T', ' ').slice(0, 19), now()]);
      let sent = false;
      if (method === 'email' && s.reset_by_email) sent = await sendCode('email', c, code, s, env);
      if (method === 'sms' && s.reset_by_sms) sent = await sendCode('sms', c, code, s, env);
      return { token, method, sent, to: method === 'email' ? maskEmail(c.email) : method === 'sms' ? maskPhone(c.phone) : null };
    }
    if (action === 'reset-complete') {
      const t = await first("SELECT * FROM reset_tokens WHERE token=? AND expires_at > datetime('now')", [body.token]);
      if (!t) fail(400, 'די צייט איז אויס. פרוביר נאכאמאל.');
      const c = await first('SELECT * FROM clients WHERE id=?', [t.client_id]);
      if (t.method === 'card') { if (!c.card_last4 || String(body.last4 || '').slice(-4) !== c.card_last4) fail(401, 'די לעצטע 4 ציפערן זענען נישט ריכטיג'); }
      else { if (String(body.code || '') !== String(t.code)) fail(401, 'דער קאָד איז נישט ריכטיג'); }
      if (!body.password || String(body.password).length < 4) fail(400, 'דער פּאַסוואָרט מוז זיין כאטש 4 אותיות');
      await run('UPDATE clients SET password_hash=? WHERE id=?', [await hashPassword(body.password), c.id]);
      await run('DELETE FROM reset_tokens WHERE token=?', [body.token]);
      await log(null, 'client_reset_password', t.method, c.id);
      return { ok: true };
    }

    // all following need an open session on this kiosk
    const ses = await first('SELECT * FROM sessions WHERE id=? AND kiosk_id=?', [+body.session_id, k.id]);
    if (!ses) fail(404, 'session not found');
    if (ses.ended_at) return { ended: true, reason: ses.end_reason };

    if (action === 'set-filter') {
      const c = await first('SELECT id, filter_level_id, filter_locked FROM clients WHERE id=?', [ses.client_id]);
      const mode = s.filter_change_mode || 'once';
      if (mode === 'office') fail(400, 'דער פילטער קען מען נאר טוישן דורך׳ן אפיס.');
      if (mode === 'once' && c.filter_level_id) fail(400, 'דער פילטער איז שוין אויסגעקליבן. צו טוישן, רעד מיט׳ן אפיס.');
      const lv = await first('SELECT * FROM filter_levels WHERE id=? AND visible=1', [+body.level_id]);
      if (!lv) fail(404, 'נישט געפונען');
      await run('UPDATE clients SET filter_level_id=?, filter_locked=? WHERE id=?', [lv.id, mode === 'once' ? 1 : 0, c.id]);
      await log(null, 'client_filter', lv.name, c.id);
      return { filter: filterFor(k, lv.id) };
    }

    if (action === 'profile') {
      // a logged-in customer views or edits their own details
      const c = await first('SELECT id, fname, lname, email, phone, address, address2, city, state, zip, country, card_last4, card_brand, filter_level_id, filter_locked FROM clients WHERE id=?', [ses.client_id]);
      if (body.get) {
        const levels = s.filter_levels_enabled && (s.filter_change_mode === 'anytime' || (s.filter_change_mode === 'once' && !c.filter_level_id)) ? await all('SELECT id, name, description FROM filter_levels WHERE visible=1 ORDER BY sort, id') : null;
        return { profile: c, can_edit: !!s.self_edit_profile, filter_levels: levels, filter_change_mode: s.filter_change_mode };
      }
      if (!s.self_edit_profile) fail(403, 'מען קען נישט דא טוישן די פרטים. רעד מיט׳ן אפיס.');
      const f = body, cols = ['fname', 'lname', 'email', 'phone', 'address', 'address2', 'city', 'state', 'zip'];
      const sets = [], p = [];
      for (const col of cols) if (col in f) { sets.push(`${col}=?`); p.push(f[col] || ''); }
      if (f.phone) { const ex = await first('SELECT id FROM clients WHERE phone=? AND id<>?', [f.phone, c.id]); if (ex) fail(400, 'דער טעלעפאן געהערט שוין צו אן אנדער קונה'); }
      if (sets.length) await run(`UPDATE clients SET ${sets.join(',')} WHERE id=?`, [...p, c.id]);
      if (f.password && String(f.password).length >= 4) await run('UPDATE clients SET password_hash=? WHERE id=?', [await hashPassword(f.password), c.id]);
      await log(null, 'client_self_edit', 'געטוישט אויפ׳ן קאמפיוטער', c.id);
      return { ok: true, profile: await first('SELECT id, fname, lname, email, phone, address, address2, city, state, zip, country, card_last4, card_brand FROM clients WHERE id=?', [c.id]) };
    }

    if (action === 'tick') {
      // charge one minute
      const cli = await first('SELECT unlimited FROM clients WHERE id=?', [ses.client_id]);
      if (cli?.unlimited) {
        // unlimited customer (like staff) – time is free, never runs out
        await run('INSERT INTO usage_events (session_id, client_id, kiosk_id, kind, qty, credits, from_subscription) VALUES (?,?,?,?,?,?,?)', [ses.id, ses.client_id, k.id, 'minute', 1, 0, 0]);
        await run('UPDATE sessions SET minutes=minutes+1, last_tick=? WHERE id=?', [now(), ses.id]);
        const fresh = await first('SELECT minutes FROM sessions WHERE id=?', [ses.id]);
        if (k.auto_logout_min && fresh.minutes >= k.auto_logout_min) { await run('UPDATE sessions SET ended_at=?, end_reason=? WHERE id=?', [now(), 'time_limit', ses.id]); await light(k.id, 'green'); return { ended: true, reason: 'time_limit' }; }
        return { ...(await balanceInfo(ses.client_id, k)), session_minutes: fresh.minutes, unlimited: true, warn: false };
      }
      const sub = await activeSubscription(ses.client_id, k);
      let fromSub = false;
      if (sub && (sub.minutes_left === null || sub.minutes_left > 0)) {
        const ok = !sub.daily_limit_min || (await minutesUsedToday(ses.client_id, true)) < sub.daily_limit_min;
        if (ok) {
          fromSub = true;
          if (sub.minutes_left !== null) await run('UPDATE client_subscriptions SET minutes_left=minutes_left-1 WHERE id=?', [sub.id]);
        }
      }
      let cost = 0;
      if (!fromSub) {
        cost = k.price_per_min || 1;
        const c = await first('SELECT credits FROM clients WHERE id=?', [ses.client_id]);
        if ((c.credits || 0) < cost) {
          await run('UPDATE sessions SET ended_at=?, end_reason=? WHERE id=?', [now(), 'no_credit', ses.id]);
          await light(k.id, 'green');
          return { ended: true, reason: 'no_credit' };
        }
        await changeCredits(ses.client_id, -cost, 'usage', { notes: k.name + ' – 1 מינוט', ref: 'session:' + ses.id });
      }
      await run('INSERT INTO usage_events (session_id, client_id, kiosk_id, kind, qty, credits, from_subscription) VALUES (?,?,?,?,?,?,?)', [ses.id, ses.client_id, k.id, 'minute', 1, cost, fromSub ? 1 : 0]);
      await run('UPDATE sessions SET minutes=minutes+1, credits_used=credits_used+?, last_tick=? WHERE id=?', [cost, now(), ses.id]);
      const fresh = await first('SELECT minutes FROM sessions WHERE id=?', [ses.id]);
      if (k.auto_logout_min && fresh.minutes >= k.auto_logout_min) {
        await run('UPDATE sessions SET ended_at=?, end_reason=? WHERE id=?', [now(), 'time_limit', ses.id]);
        await light(k.id, 'green');
        return { ended: true, reason: 'time_limit' };
      }
      const bal = await balanceInfo(ses.client_id, k);
      return { ...bal, session_minutes: fresh.minutes, warn: bal.minutes_left <= (s.low_credit_warning_min || 5) };
    }

    if (action === 'print') {
      // body: { printer_id, pages, color }  -> allow or deny before printing
      const pr = await first('SELECT p.* FROM printers p JOIN kiosk_printers kp ON kp.printer_id=p.id WHERE kp.kiosk_id=? AND p.id=?', [k.id, +body.printer_id]);
      if (!pr) fail(404, 'פּרינטער נישט געפונען');
      const color = !!body.color && !!pr.has_color;
      const pages = Math.max(1, num(body.pages, 1));
      const cliP = await first('SELECT unlimited, unlimited_prints FROM clients WHERE id=?', [ses.client_id]);
      if (cliP?.unlimited && cliP?.unlimited_prints) {
        // unlimited customer with free prints
        await run('INSERT INTO usage_events (session_id, client_id, kiosk_id, kind, qty, credits, from_subscription, printer_id) VALUES (?,?,?,?,?,?,?,?)', [ses.id, ses.client_id, k.id, color ? 'color_print' : 'bw_print', pages, 0, 0, pr.id]);
        return { ok: true, cost: 0, from_subscription: 0, free: true, ...(await balanceInfo(ses.client_id, k)) };
      }
      const price = await printPrice(k, pr, color);
      const sub = await activeSubscription(ses.client_id, k);
      let fromSub = 0, paidPages = pages;
      if (sub) {
        const left = color ? sub.color_left : sub.bw_left;
        fromSub = Math.min(left || 0, pages);
        if (fromSub) await run(`UPDATE client_subscriptions SET ${color ? 'color_left' : 'bw_left'}=${color ? 'color_left' : 'bw_left'}-? WHERE id=?`, [fromSub, sub.id]);
        paidPages = pages - fromSub;
      }
      const cost = round2(paidPages * price);
      if (cost > 0) {
        const c = await first('SELECT credits FROM clients WHERE id=?', [ses.client_id]);
        if ((c.credits || 0) < cost) {
          if (fromSub) await run(`UPDATE client_subscriptions SET ${color ? 'color_left' : 'bw_left'}=${color ? 'color_left' : 'bw_left'}+? WHERE id=?`, [fromSub, sub.id]);
          fail(402, `נישט גענוג ${s.credit_name} פאר ${pages} בלעטער (${cost})`);
        }
        await changeCredits(ses.client_id, -cost, 'usage', { notes: `${pr.name} – ${pages} ${color ? 'קאליר' : 'ש/װ'}`, ref: 'session:' + ses.id });
      }
      await run('INSERT INTO usage_events (session_id, client_id, kiosk_id, kind, qty, credits, from_subscription, printer_id) VALUES (?,?,?,?,?,?,?,?)', [ses.id, ses.client_id, k.id, color ? 'color_print' : 'bw_print', pages, cost, fromSub, pr.id]);
      await run('UPDATE sessions SET credits_used=credits_used+? WHERE id=?', [cost, ses.id]);
      return { ok: true, cost, from_subscription: fromSub, ...(await balanceInfo(ses.client_id, k)) };
    }

    if (action === 'logout') {
      const sMin = (await first('SELECT minutes FROM sessions WHERE id=?', [ses.id])).minutes;
      if (k.min_charge_min && sMin < k.min_charge_min) {
        const extra = (k.min_charge_min - sMin) * (k.price_per_min || 1);
        const c = await first('SELECT credits FROM clients WHERE id=?', [ses.client_id]);
        const take = Math.min(extra, Math.max(0, c.credits || 0));
        if (take > 0) { await changeCredits(ses.client_id, -take, 'usage', { notes: 'מינימום', ref: 'session:' + ses.id }); await run('UPDATE sessions SET credits_used=credits_used+? WHERE id=?', [take, ses.id]); }
      }
      await run('UPDATE sessions SET ended_at=?, end_reason=? WHERE id=?', [now(), body.reason || 'user', ses.id]);
      await light(k.id, 'green');
      return { ok: true, ended: true };
    }

    if (action === 'status') return { ...(await balanceInfo(ses.client_id, k)), session_minutes: ses.minutes };
    fail(404, 'unknown action');
  }

  // ---------- entry ----------
  async function handle(method, path, body = {}, query = {}, headers = {}) {
    try {
      const parts = path.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
      if (parts[0] === 'api') parts.shift();

      if (parts[0] === 'kiosk') return { status: 200, data: await kioskRoute(method, parts[1], body, headers['x-device-key']) };

      if (parts[0] === 'ivr') {
        // the phone system (voip.ms) reads these to tell callers their hours / what's free
        const s2 = await getSettings();
        if (!s2.ivr_key || query.key !== s2.ivr_key) return { status: 401, data: { error: 'bad key' } };
        const ppm = (await first('SELECT price_per_min FROM kiosk_types WHERE active=1 ORDER BY sort, id LIMIT 1'))?.price_per_min || 1;
        if (parts[1] === 'balance') {
          const digits = String(query.phone || '').replace(/\D/g, '');
          const c = digits.length >= 7 ? await first(`SELECT id, fname, credits, unlimited FROM clients WHERE REPLACE(REPLACE(REPLACE(REPLACE(phone,'-',''),' ',''),'(',''),')','') = ?`, [digits]) : null;
          if (!c) return { status: 200, data: { found: false } };
          const sub = await activeSubscription(c.id, { price_per_min: ppm });
          let mins = Math.floor((c.credits || 0) / ppm) + (sub ? (sub.minutes_left === null ? 100000 : sub.minutes_left) : 0);
          return { status: 200, data: { found: true, name: c.fname, unlimited: !!c.unlimited, minutes_left: c.unlimited ? null : mins, hours: c.unlimited ? null : Math.floor(mins / 60), mins: c.unlimited ? null : mins % 60, credits: round2(c.credits || 0) } };
        }
        if (parts[1] === 'availability') {
          const kiosks = await all(`SELECT k.id, k.name, (SELECT COUNT(*) FROM sessions s WHERE s.kiosk_id=k.id AND s.ended_at IS NULL) busy FROM kiosks k WHERE k.active=1 AND (k.mode IS NULL OR k.mode<>'cash') AND COALESCE(k.disabled,0)=0 ORDER BY k.name`);
          const free = kiosks.filter(k => !k.busy);
          return { status: 200, data: { total: kiosks.length, free: free.length, busy: kiosks.length - free.length, free_names: free.map(k => k.name) } };
        }
        return { status: 404, data: { error: 'unknown' } };
      }

      if (parts[0] === 'setup') {
        // first run: no users yet -> the owner creates the first admin himself
        const n = (await first('SELECT COUNT(*) n FROM users')).n;
        const req = (await getSettings()).require_login;
        if (method === 'GET') return { status: 200, data: { needed: n === 0 && !!req, open: !req } };
        if (n > 0) fail(403, 'שוין אויפגעשטעלט');
        if (!body.email || !body.password || body.password.length < 8) fail(400, 'שרייב אן אימעיל און א פּאַסוואָרט פון כאטש 8 אותיות');
        await run('INSERT INTO users (fname,lname,email,password_hash,role) VALUES (?,?,?,?,?)', [body.fname || 'Admin', body.lname || '', body.email, await hashPassword(body.password), 'admin']);
        return { status: 200, data: { ok: true } };
      }

      if (parts[0] === 'login' && method === 'POST') {
        const u = await first('SELECT * FROM users WHERE LOWER(email)=LOWER(?) AND active=1', [body.email || '']);
        if (!u || !(await checkPassword(body.password, u.password_hash))) fail(401, 'אימעיל אדער פּאַסוואָרט איז נישט ריכטיג');
        const token = randomToken(24);
        await run("INSERT INTO auth_tokens (token, user_id, expires_at) VALUES (?,?,datetime('now','+30 days'))", [token, u.id]);
        await log(u, 'login', 'אריינגעלאגט');
        return { status: 200, data: { token, user: { id: u.id, fname: u.fname, lname: u.lname, email: u.email, role: u.role } } };
      }

      const token = (headers['authorization'] || '').replace(/^Bearer\s+/i, '');
      if (!(await getSettings()).require_login) {
        // open mode: no login needed, act as the first admin (or a plain "Admin")
        const a = await first("SELECT id, fname, lname, email, role FROM users WHERE role='admin' AND active=1 ORDER BY id LIMIT 1");
        const t = a || { id: null, fname: 'Admin', lname: '', email: '', role: 'admin' };
        if (parts[0] === 'logout') return { status: 200, data: { ok: true } };
        return { status: 200, data: await adminRoute(method, parts, body || {}, query || {}, t) };
      }
      const t = token ? await first("SELECT u.id, u.fname, u.lname, u.email, u.role FROM auth_tokens a JOIN users u ON u.id=a.user_id WHERE a.token=? AND a.expires_at > datetime('now') AND u.active=1", [token]) : null;
      if (!t) fail(401, 'ביטע לאג זיך אריין');
      if (parts[0] === 'logout') { await run('DELETE FROM auth_tokens WHERE token=?', [token]); return { status: 200, data: { ok: true } }; }
      return { status: 200, data: await adminRoute(method, parts, body || {}, query || {}, t) };
    } catch (e) {
      if (e instanceof ApiError) return { status: e.status, data: { error: e.message } };
      console.error(e);
      return { status: 500, data: { error: 'טעות: ' + (e.message || e) } };
    }
  }

  return { handle, getSettings };
}

// first-time setup: create tables + an admin user + starter data
export async function setupDatabase(db, schemaSql, { adminEmail, adminPassword, demo = false } = {}) {
  for (const stmt of schemaSql.split(/;\s*\n/).map(s => s.trim()).filter(Boolean)) await db.run(stmt, []);
  // add newer columns to databases made by an older version
  const MIGRATIONS = [
    'ALTER TABLE kiosks ADD COLUMN luxafor_id TEXT', 'ALTER TABLE kiosks ADD COLUMN shelly_ip TEXT', 'ALTER TABLE kiosks ADD COLUMN filter_ips TEXT',
    'CREATE TABLE IF NOT EXISTS shortcut_tabs (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, sort INTEGER DEFAULT 0)',
    'CREATE TABLE IF NOT EXISTS shortcuts (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, icon TEXT, kind TEXT DEFAULT \'url\', target TEXT, tab_id INTEGER, sort INTEGER DEFAULT 0, active INTEGER DEFAULT 1)',
    'CREATE TABLE IF NOT EXISTS kiosk_tokens (token TEXT PRIMARY KEY, client_id INTEGER, kiosk_id INTEGER, expires_at TEXT)',
    'ALTER TABLE clients ADD COLUMN old_id TEXT', 'ALTER TABLE payments ADD COLUMN old_id TEXT', 'ALTER TABLE kiosks ADD COLUMN disabled INTEGER DEFAULT 0', 'ALTER TABLE kiosks ADD COLUMN old_id TEXT',
    'ALTER TABLE locations ADD COLUMN subnet_mask TEXT', 'ALTER TABLE locations ADD COLUMN gateway TEXT', 'ALTER TABLE locations ADD COLUMN dns1 TEXT', 'ALTER TABLE locations ADD COLUMN dns2 TEXT',
    'CREATE TABLE IF NOT EXISTS kiosk_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, kiosk_id INTEGER, client_id INTEGER, session_id INTEGER, at TEXT, kind TEXT, title TEXT, app TEXT, url TEXT, uid TEXT)',
    'CREATE INDEX IF NOT EXISTS ix_klog ON kiosk_logs(kiosk_id, at)',
    'CREATE INDEX IF NOT EXISTS ix_klog_client ON kiosk_logs(client_id)',
    'ALTER TABLE clients ADD COLUMN unlimited INTEGER DEFAULT 0',
    'ALTER TABLE clients ADD COLUMN unlimited_prints INTEGER DEFAULT 0',
    'ALTER TABLE clients ADD COLUMN card_last4 TEXT',
    'ALTER TABLE clients ADD COLUMN card_brand TEXT',
    'ALTER TABLE clients ADD COLUMN filter_locked INTEGER DEFAULT 0',
    "ALTER TABLE kiosks ADD COLUMN mode TEXT DEFAULT 'full'",
    'CREATE TABLE IF NOT EXISTS reset_tokens (token TEXT PRIMARY KEY, client_id INTEGER, code TEXT, method TEXT, verified INTEGER DEFAULT 0, expires_at TEXT, created_at TEXT)',
    'ALTER TABLE kiosks ADD COLUMN watch_until TEXT',
    'ALTER TABLE kiosks ADD COLUMN watch_token TEXT',
    'CREATE TABLE IF NOT EXISTS kiosk_frames (kiosk_id INTEGER PRIMARY KEY, frame TEXT, at TEXT)',
    'ALTER TABLE kiosks ADD COLUMN control_until TEXT',
    "CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT, client_id INTEGER, kiosk_id INTEGER, sender TEXT, sender_name TEXT, body TEXT, created_at TEXT, deleted INTEGER DEFAULT 0, seen_by_office INTEGER DEFAULT 0)",
    'CREATE INDEX IF NOT EXISTS ix_msg ON messages(scope, client_id, id)',
    "CREATE TABLE IF NOT EXISTS support_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER, kiosk_id INTEGER, session_id INTEGER, direction TEXT, mode TEXT, status TEXT DEFAULT 'pending', created_at TEXT, updated_at TEXT)",
    'CREATE TABLE IF NOT EXISTS kiosk_input (id INTEGER PRIMARY KEY AUTOINCREMENT, kiosk_id INTEGER, payload TEXT, created_at TEXT)',
  ];
  for (const m of MIGRATIONS) { try { await db.run(m, []); } catch {} }
  // starter apps for the customer's home screen
  if ((await db.all('SELECT COUNT(*) n FROM shortcut_tabs', []))[0].n === 0) {
    const tabs = [['אימעיל', 1], ['ארבעט', 2], ['אינטערנעט', 3], ['דרוקן און סקענען', 4]];
    for (const [n, o] of tabs) await db.run('INSERT INTO shortcut_tabs (name, sort) VALUES (?,?)', [n, o]);
    const apps = [
      ['Gmail', 'gmail', 'url', 'https://mail.google.com', 1], ['Outlook', 'outlook', 'url', 'https://outlook.live.com', 1], ['Yahoo Mail', 'mail', 'url', 'https://mail.yahoo.com', 1],
      ['Word', 'word', 'app', 'winword.exe', 2], ['Excel', 'excel', 'app', 'excel.exe', 2], ['PowerPoint', 'powerpoint', 'app', 'powerpnt.exe', 2], ['Adobe Reader', 'pdf', 'app', 'acrord32.exe', 2], ['Google Docs', 'docs', 'url', 'https://docs.google.com', 2],
      ['Google', 'google', 'url', 'https://www.google.com', 3], ['Chrome', 'chrome', 'app', 'chrome.exe', 3], ['Zoom', 'zoom', 'url', 'https://zoom.us/join', 3], ['Google Drive', 'drive', 'url', 'https://drive.google.com', 3],
      ['סקענען', 'scan', 'app', 'wfs.exe', 4], ['מיינע פיילס', 'folder', 'app', 'explorer.exe', 4], ['USB / דיסק', 'usb', 'app', 'explorer.exe shell:MyComputerFolder', 4],
    ];
    let i = 0; for (const [n, ic, kd, t, tab] of apps) await db.run('INSERT INTO shortcuts (name, icon, kind, target, tab_id, sort) VALUES (?,?,?,?,?,?)', [n, ic, kd, t, tab, ++i]);
  }
  const has = await db.all('SELECT COUNT(*) n FROM locations', []);
  if (has[0].n > 0) return false;
  if (adminEmail && adminPassword) await db.run('INSERT INTO users (fname,lname,email,password_hash,role) VALUES (?,?,?,?,?)', ['Admin', '', adminEmail, await hashPassword(adminPassword), 'admin']);
  await db.run('INSERT INTO locations (name, address, city) VALUES (?,?,?)', ['Right Click Kiosk', '', 'Boisbriand']);
  await db.run('INSERT INTO rooms (location_id, name) VALUES (1, ?)', ['צימער 1']);
  await db.run('INSERT INTO kiosk_types (name, device_kind, price_per_min, sort) VALUES (?,?,?,?)', ['Kiosk Computer', 'windows', 1, 1]);
  await db.run('INSERT INTO kiosk_types (name, device_kind, price_per_min, sort) VALUES (?,?,?,?)', ['Zoom Room', 'windows', 1.5, 2]);
  await db.run('INSERT INTO filter_levels (name, description, provider, is_default, sort) VALUES (?,?,?,?,?)', ['רעגולער', 'דער געווענליכער פילטער', 'Netfree', 1, 1]);
  await db.run('INSERT INTO schedules (name, hours) VALUES (?,?)', ['געווענליכע שעה', JSON.stringify({ 0: [['09:00', '23:00']], 1: [['08:00', '23:00']], 2: [['08:00', '23:00']], 3: [['08:00', '23:00']], 4: [['08:00', '23:00']], 5: [['08:00', '14:00']], 6: [] })]);
  if (demo) await seedDemo(db);
  return true;
}

async function seedDemo(db) {
  const r = (sql, p = []) => db.run(sql, p);
  await r('INSERT INTO rooms (location_id, name) VALUES (1, ?)', ['זום צימער']);
  await r('INSERT INTO filter_levels (name, description, provider, sort) VALUES (?,?,?,?)', ['שטרענג', 'נאר ערלויבטע זייטלעך', 'Techloq', 2]);
  await r('INSERT INTO filter_levels (name, description, provider, sort) VALUES (?,?,?,?)', ['ביזנעס', 'פאר געשעפטן – מער זייטלעך אפן', 'Netfree', 3]);
  await r('INSERT INTO printers (location_id, name, windows_name, has_color, bw_credits, color_credits, sort) VALUES (1,?,?,?,?,?,1)', ['פּרינטער 1 – שווארץ', 'Brother MFC-L3780CDW series', 0, 0.25, 0]);
  await r('INSERT INTO printers (location_id, name, windows_name, has_color, bw_credits, color_credits, sort) VALUES (1,?,?,?,?,?,2)', ['פּרינטער 2 – קאליר', 'EPSON ET-4850 Series', 1, 0.25, 1]);
  const names = [['RC-1', 1, 1], ['RC-2', 1, 1], ['RC-3', 1, 1], ['CP-5', 1, 1], ['CP-6', 1, 1], ['CP-7', 1, 1], ['Zoom Room-1', 2, 2], ['Cash machine', 1, 1]];
  for (const [n, t, room] of names) {
    await r('INSERT INTO kiosks (name, location_id, room_id, type_id, filter_level_id, schedule_id, device_key, last_seen) VALUES (?,?,?,?,?,?,?,datetime("now"))', [n, 1, room, t, 1, n === 'Cash machine' ? 1 : null, randomToken(16)]);
    const kid = (await db.all('SELECT MAX(id) id FROM kiosks'))[0].id;
    await r('INSERT INTO kiosk_printers VALUES (?,1)', [kid]); await r('INSERT INTO kiosk_printers VALUES (?,2)', [kid]);
  }
  const pk = [['1 שעה', 60, 6], ['3 שעה', 180, 15], ['5 שעה', 300, 22], ['10 שעה', 600, 40], ['18 שעה', 1080, 65], ['30 שעה', 1800, 95]];
  let i = 0; for (const [n, c, p] of pk) await r('INSERT INTO credit_packages (name, credits, price, cash_price, featured, featured_text, sort) VALUES (?,?,?,?,?,?,?)', [n, c, p, p, n === '10 שעה' ? 1 : 0, n === '10 שעה' ? 'מערסטע פּאָפּולער' : '', ++i]);
  const sp = [['5 שעה א חודש', 300, 2, 1, 25], ['10 שעה א חודש', 600, 3, 2, 45], ['20 שעה א חודש', 1200, 20, 10, 80], ['30 שעה א חודש', 1800, 30, 20, 110]];
  i = 0; for (const [n, m, bw, col, p] of sp) await r('INSERT INTO subscription_packages (name, minutes, bw_prints, color_prints, price, auto_renew_price, cash_price, duration_type, duration, kiosk_type_ids, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [n, m, bw, col, p, p - 3, p, 'month', 1, '[]', ++i]);
  const people = [['משה', 'גרינוואלד', '450-555-0101'], ['יוסף', 'קליין', '450-555-0102'], ['אברהם', 'ווייס', '450-555-0103'], ['שמעון', 'ראזענבערג', '450-555-0104'], ['יעקב', 'פריעדמאן', '450-555-0105'], ['חיים', 'שווארץ', '450-555-0106'], ['דוד', 'הערשקאוויטש', '450-555-0107'], ['לייבי', 'גאלדבערגער', '450-555-0108']];
  const ph = await hashPassword('1234');
  for (const [f, l, p] of people) await r('INSERT INTO clients (fname, lname, phone, email, city, password_hash, credits, added_by, created_at) VALUES (?,?,?,?,?,?,?,1,datetime("now","-" || abs(random()%200) || " days"))', [f, l, p, '', 'Boisbriand', ph, 0]);
  // some history
  for (let c = 1; c <= 8; c++) {
    const credits = [60, 180, 300, 600][c % 4], price = [6, 15, 22, 40][c % 4];
    await r('INSERT INTO payments (client_id, subtotal, tax, total, method, kind, item, user_id, created_at) VALUES (?,?,?,?,?,?,?,1,datetime("now","-" || ? || " days"))', [c, price, +(price * 0.14975).toFixed(2), +(price * 1.14975).toFixed(2), c % 2 ? 'cash' : 'card', 'credit_package', credits / 60 + ' שעה', c * 2]);
    await r('INSERT INTO credit_ledger (client_id, delta, balance_after, kind, payment_type, notes, user_id, created_at) VALUES (?,?,?,?,?,?,1,datetime("now","-" || ? || " days"))', [c, credits, credits, 'purchase', c % 2 ? 'cash' : 'card', credits / 60 + ' שעה', c * 2]);
    let used = 0;
    for (let s = 0; s < 3; s++) {
      const mins = 20 + ((c * 13 + s * 29) % 70), kid = ((c + s) % 8) + 1, ago = (c + s * 3) % 25;
      const hour = 9 + ((c * 3 + s * 5) % 12);
      await r(`INSERT INTO sessions (client_id, kiosk_id, started_at, ended_at, minutes, credits_used, end_reason) VALUES (?,?,datetime("now","-${ago} days","start of day","+${hour + 4} hours"),datetime("now","-${ago} days","start of day","+${hour + 4} hours","+${mins} minutes"),?,?,"user")`, [c, kid, mins, mins]);
      const sid = (await db.all('SELECT MAX(id) id FROM sessions'))[0].id;
      await r(`INSERT INTO usage_events (session_id, client_id, kiosk_id, kind, qty, credits, created_at) VALUES (?,?,?,'minute',?,?,datetime("now","-${ago} days","start of day","+${hour + 4} hours"))`, [sid, c, kid, mins, mins]);
      used += mins;
    }
    await r('UPDATE clients SET credits=? WHERE id=?', [Math.max(0, credits - used) + (c === 2 ? 240 : 0), c]);
  }
  await r(`INSERT INTO client_subscriptions (client_id, package_id, minutes_left, bw_left, color_left, starts_at, expires_at, auto_renew) VALUES (3, 2, 410, 3, 2, datetime('now','-10 days'), datetime('now','+20 days'), 1)`);
  // two live sessions right now
  await r(`INSERT INTO sessions (client_id, kiosk_id, started_at, last_tick, minutes, credits_used) VALUES (2, 1, datetime('now','-34 minutes'), datetime('now'), 34, 34)`);
  await r(`INSERT INTO sessions (client_id, kiosk_id, started_at, last_tick, minutes, credits_used) VALUES (3, 7, datetime('now','-12 minutes'), datetime('now'), 12, 0)`);
}
