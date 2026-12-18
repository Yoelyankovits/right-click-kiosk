// lock.html inside the Windows program: the kiosk screen, talking to the program through WebView2 messages
import { mountKioskScreen } from '../ui/kiosk-screen.js';

const wv = window.chrome && window.chrome.webview;
const pending = {}; let seq = 0;
const call = (cmd, args = {}) => new Promise((res, rej) => {
  const id = String(++seq); pending[id] = { res, rej };
  wv.postMessage(JSON.stringify({ id, cmd, args }));
});
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 4000); }

const scr = document.getElementById('scr');
const screen = mountKioskScreen(scr, { call, platform: 'windows', toast, logo: window.LOGO_WHITE || '', tz: Intl.DateTimeFormat().resolvedOptions().timeZone });

wv.addEventListener('message', e => {
  let m; try { m = JSON.parse(e.data); } catch { return; }
  if (m.id && pending[m.id]) { const p = pending[m.id]; delete pending[m.id]; m.ok ? p.res(m.data) : p.rej(new Error(m.error || 'טעות')); return; }
  switch (m.event) {
    case 'lock': screen.lock(); break;
    case 'home': screen.home(m.data); break;
    case 'confirm-logout': screen.confirmLogout(); break;
    case 'store': screen.store({ reason: 'session', client: m.client }); break;
    case 'ended': screen.ended(m.reason); break;
    case 'message': screen.message(m.text); break;
    case 'support-request': screen.supportPrompt(m.data); break;
  }
});
// no right-click and no browser shortcuts inside the screen
document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('keydown', e => { if ((e.ctrlKey && ['r', 'p', 's', 'o', 'f', 'u', 'w', 'n', 't'].includes(e.key.toLowerCase())) || e.key === 'F5' || e.key === 'F12') e.preventDefault(); });
