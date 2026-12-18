import initSqlJs from 'sql.js/dist/sql-wasm.js';
import { createCore, setupDatabase } from '../core.js';
import schema from '../schema.sql';
import wasmB64 from 'sql.js/dist/sql-wasm.wasm';
import '../ui/app.js';

const KEY = 'rck_demo_db_v2';
function save(sdb) { try { const a = sdb.export(); let s = ''; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); localStorage.setItem(KEY, btoa(s)); } catch {} }
function load() { try { const s = localStorage.getItem(KEY); if (!s) return null; const b = atob(s); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; } catch { return null; } }

(async () => {
  document.getElementById('root').innerHTML = '<div class="empty">לאדט...</div>';
  const bin = Uint8Array.from(atob(wasmB64), c => c.charCodeAt(0));
  const SQL = await initSqlJs({ wasmBinary: bin });
  const saved = load();
  const sdb = saved ? new SQL.Database(saved) : new SQL.Database();
  let t = null; const dirty = () => { clearTimeout(t); t = setTimeout(() => save(sdb), 400); };
  const db = {
    async all(sql, p = []) { const st = sdb.prepare(sql); st.bind(p.map(v => v === undefined ? null : v)); const out = []; while (st.step()) out.push(st.getAsObject()); st.free(); return out; },
    async run(sql, p = []) { sdb.run(sql, p.map(v => v === undefined ? null : v)); dirty(); const r = sdb.exec('SELECT last_insert_rowid(), changes()')[0].values[0]; return { lastId: r[0], changes: r[1] }; },
  };
  if (!saved) { await setupDatabase(db, schema, { adminEmail: 'admin@rightclick.demo', adminPassword: '1234', demo: true }); await db.run("INSERT INTO settings (key, value) VALUES ('payment_provider', '\"demo\"')"); }
  const core = createCore(db);
  window.API = async (m, path, body, query, headers) => {
    const h = {}; for (const [k, v] of Object.entries(headers || {})) h[k.toLowerCase()] = v;
    const r = await core.handle(m, path, body ? JSON.parse(JSON.stringify(body)) : {}, query || {}, h);
    return JSON.parse(JSON.stringify(r));
  };
  window.DEMO_LOGIN = { email: 'admin@rightclick.demo', password: '1234' };
  window.DEMO_NOTE = `<div class="demo-bar">פארויסקוק – אלע נעמען און נומערן דא זענען בייש־פּיל. ענדערונגען ווערן געהיטן נאר אין דיין בראוזער. <a onclick="localStorage.removeItem('${KEY}');localStorage.removeItem('rck_token');location.reload()">אנהייבן פון פריש</a></div>`;
  window.startAdmin();
})();
