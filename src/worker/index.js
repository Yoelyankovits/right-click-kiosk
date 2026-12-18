// Cloudflare Worker: serves the admin page, the installer, and the API, with a D1 database bound as env.DB
import { createCore, setupDatabase } from '../core.js';
import schema from '../schema.sql';
import ADMIN_HTML from '../../dist/admin.html';
import INSTALL_PS1 from '../../dist/install.ps1';
import APP_FILES from '../../dist/app-files.json';

function d1(env) {
  return {
    async all(sql, p = []) { const r = await env.DB.prepare(sql).bind(...p.map(v => v === undefined ? null : v)).all(); return r.results || []; },
    async run(sql, p = []) { const r = await env.DB.prepare(sql).bind(...p.map(v => v === undefined ? null : v)).run(); return { lastId: r.meta?.last_row_id, changes: r.meta?.changes }; },
  };
}
let ready = false;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization, x-device-key', 'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS' };

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (url.pathname === '/install.ps1') return new Response(INSTALL_PS1.replace('__SERVER__', url.origin), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
    if (!url.pathname.startsWith('/api/')) return new Response(ADMIN_HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    const db = d1(env);
    if (!ready) { await setupDatabase(db, schema, {}); ready = true; }
    let body = {};
    if (req.method !== 'GET') { try { body = await req.json(); } catch {} }
    const headers = Object.fromEntries([...req.headers].map(([k, v]) => [k.toLowerCase(), v]));
    const core = createCore(db, { fetch: (u, o) => fetch(u, o), waitUntil: p => ctx && ctx.waitUntil ? ctx.waitUntil(p) : p, appFiles: APP_FILES });
    const r = await core.handle(req.method, url.pathname, body, Object.fromEntries(url.searchParams), headers);
    return new Response(JSON.stringify(r.data), { status: r.status, headers: { 'content-type': 'application/json; charset=utf-8', ...cors } });
  },
};
