// Worship Hub web server: serves the site's static pages, plus a small
// passcode-protected API that stores Set Prep data on a Railway volume.
// No dependencies - plain Node.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, '.data');
const DATA_FILE = path.join(DATA_DIR, 'setprep.json');
const PASSCODE = process.env.PASSCODE || '';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4'
};
// Files that should never be served
const PRIVATE = /^\/(server\.js|package(-lock)?\.json|\.data|\.git|node_modules)(\/|$)/;

/* ── Set Prep storage: { "coll|id": {coll, id, json, updatedAt, by} } ── */
let db = {};
try { fs.mkdirSync(DATA_DIR, { recursive: true }); db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) { db = {}; }

function saveDb() {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DATA_FILE);
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function handleApi(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST only' });
  let body = '';
  req.on('data', c => { body += c; if (body.length > 5e6) req.destroy(); });
  req.on('end', () => {
    let b;
    try { b = JSON.parse(body); } catch (e) { return sendJson(res, 400, { ok: false, error: 'bad request' }); }
    if (!PASSCODE || b.pass !== PASSCODE) return sendJson(res, 200, { ok: false, error: 'passcode' });
    if (b.action === 'all') return sendJson(res, 200, { ok: true, rows: Object.values(db) });
    if (b.action === 'putMany' && Array.isArray(b.rows)) {
      const now = new Date().toISOString();
      b.rows.forEach(r => {
        if (!r || !r.coll || !r.id) return;
        const key = r.coll + '|' + r.id;
        if (r.del) delete db[key];
        else db[key] = { coll: String(r.coll), id: String(r.id), json: String(r.json), updatedAt: now, by: String(b.by || '') };
      });
      try { saveDb(); } catch (e) { return sendJson(res, 500, { ok: false, error: 'could not save' }); }
      return sendJson(res, 200, { ok: true });
    }
    sendJson(res, 400, { ok: false, error: 'unknown action' });
  });
}

function serveFile(res, file, code) {
  const ext = path.extname(file).toLowerCase();
  res.writeHead(code || 200, {
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300'
  });
  fs.createReadStream(file).pipe(res);
}

http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent(req.url.split('?')[0]); } catch (e) { res.writeHead(400); return res.end(); }
  if (url === '/api') return handleApi(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  if (PRIVATE.test(url)) { res.writeHead(404); return res.end('Not found'); }
  let file = path.normalize(path.join(ROOT, url));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) file = path.join(file, 'index.html');
    else if (err && !path.extname(file)) file += '.html';
    fs.stat(file, (err2, st2) => {
      if (err2 || !st2.isFile()) {
        const nf = path.join(ROOT, '404.html');
        if (fs.existsSync(nf)) return serveFile(res, nf, 404);
        res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found');
      }
      serveFile(res, file);
    });
  });
}).listen(PORT, () => console.log('Worship Hub on port ' + PORT + (PASSCODE ? '' : ' (no PASSCODE set: Set Prep sharing is off)')));
