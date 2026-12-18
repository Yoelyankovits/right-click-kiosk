import * as esbuild from 'esbuild';
import fs from 'fs';
const css = fs.readFileSync('src/ui/style.css', 'utf8');
const LW = 'data:image/png;base64,' + fs.readFileSync('assets/logo-white.png').toString('base64');
const LD = 'data:image/png;base64,' + fs.readFileSync('assets/logo-dark.png').toString('base64');
const page = (js, title) => `<!DOCTYPE html><html lang="yi" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Hebrew:wght@400;600;700&display=swap" rel="stylesheet"><style>${css}</style></head><body><div id="root"></div><script>window.LOGO_WHITE="${LW}";window.LOGO_DARK="${LD}";</script><script>${js.replace(/<\/script/g, '<\\/script')}</script></body></html>`;
fs.mkdirSync('dist', { recursive: true });
// preview (runs fully in the browser with sample data)
const pv = await esbuild.build({ entryPoints: ['src/preview/entry.js'], bundle: true, format: 'iife', write: false, loader: { '.sql': 'text', '.wasm': 'base64' }, minify: true, platform: 'browser', define: { 'process.env.NODE_ENV': '"production"' }, external: ['fs', 'path', 'crypto'] });
fs.writeFileSync('dist/preview.html', page(pv.outputFiles[0].text, 'Right Click Kiosk – פארויסקוק'));
// real admin page (talks to the Cloudflare server)
const ad = await esbuild.build({ entryPoints: ['src/worker/admin-entry.js'], bundle: true, format: 'iife', write: false, minify: true });
fs.writeFileSync('dist/admin.html', page(ad.outputFiles[0].text, 'Right Click Kiosk – Admin'));
// lock screen for the Windows program
const lk = await esbuild.build({ entryPoints: ['src/windows-lock/entry.js'], bundle: true, format: 'iife', write: false, minify: true });
const lockHtml = `<!DOCTYPE html><html lang="yi" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Right Click Kiosk</title><style>${css}html,body{height:100%;overflow:hidden;background:#0c0c0e}#scr{position:fixed;inset:0;height:auto!important}</style></head><body><div id="scr"></div><script>window.LOGO_WHITE="${LW}";</script><script>${lk.outputFiles[0].text.replace(/<\/script/g, '<\\/script')}</script></body></html>`;
fs.writeFileSync('dist/lock.html', lockHtml);
// the Windows program files, served to the computers for install and nightly self-update
const appFiles = { 'Common.cs': fs.readFileSync('windows/Common.cs', 'utf8'), 'Service.cs': fs.readFileSync('windows/Service.cs', 'utf8'), 'Agent.cs': fs.readFileSync('windows/Agent.cs', 'utf8'), 'lock.html': lockHtml, 'build.cmd': fs.readFileSync('windows/build.cmd', 'utf8'), 'uninstall.ps1': fs.readFileSync('windows/uninstall.ps1', 'utf8') };
fs.writeFileSync('dist/app-files.json', JSON.stringify(appFiles));
fs.writeFileSync('dist/install.ps1', fs.readFileSync('windows/install.ps1', 'utf8'));
// worker
await esbuild.build({ entryPoints: ['src/worker/index.js'], bundle: true, format: 'esm', outfile: 'dist/worker.js', loader: { '.sql': 'text', '.html': 'text', '.ps1': 'text', '.json': 'json' }, minify: true });
console.log('built', fs.statSync('dist/preview.html').size, fs.statSync('dist/admin.html').size, fs.statSync('dist/worker.js').size);
