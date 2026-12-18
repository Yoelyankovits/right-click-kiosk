// in the real site, the admin talks to the server over the network
window.API = async (m, path, body, query, headers) => {
  const qs = query && Object.keys(query).length ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '')) : '';
  const r = await fetch(path + qs, { method: m, headers: { 'content-type': 'application/json', ...headers }, body: m === 'GET' ? undefined : JSON.stringify(body || {}) });
  let data = {}; try { data = await r.json(); } catch {}
  return { status: r.status, data };
};
