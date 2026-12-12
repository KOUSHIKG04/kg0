#!/usr/bin/env node
// kg0: local review IDE.
// Usage: kg0 [folder | github-pr-url] [--port 4777]
//   kg0               review the current folder
//   kg0 <dir>         review a local folder or repo
//   kg0 <pr-url>      review a GitHub pull request in its own worktree
import http from 'node:http';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { Workspace } from './lib/workspace.js';
import { aiEdit, listModels } from './lib/ai.js';
import { parsePrUrl, preparePr } from './lib/pr.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(here, 'web', 'out'); // built by `npm run build`
const SITE_DIR = path.join(here, 'site'); // the kg0 landing page, served at /landing
// npm may install monaco-editor next to kg0 rather than inside it (as npx does), so look in
// every folder Node would search.
const MONACO_DIR = createRequire(import.meta.url).resolve.paths('monaco-editor')
  .map((dir) => path.join(dir, 'monaco-editor', 'min', 'vs'))
  .find((dir) => existsSync(dir)) ?? path.join(here, 'node_modules', 'monaco-editor', 'min', 'vs');
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.png': 'image/png',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

const args = process.argv.slice(2);
let port = 4777;
let folder = process.cwd();
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--port' || args[i] === '-p') port = Number(args[++i]);
  else folder = args[i];
}

const clients = new Set();
function broadcast(msg) {
  const data = `data: ${JSON.stringify(msg)}\n\n`;
  for (const res of clients) res.write(data);
}

let ws = null;
// Opens a folder, or a GitHub pull request URL (fetched into its own worktree).
async function openWorkspace(target) {
  let dir = target;
  let opts = {};
  const pr = parsePrUrl(target);
  if (pr) {
    const prepared = await preparePr(pr, (msg) => console.log(`  ${msg}`));
    dir = prepared.dir;
    opts = { base: prepared.base, pr: prepared.pr };
  }
  const abs = path.resolve(dir);
  const st = await fsp.stat(abs).catch(() => null);
  if (!st || !st.isDirectory()) throw Object.assign(new Error(`Not a folder: ${abs}`), { status: 400 });
  const next = await Workspace.open(abs, (paths) => broadcast({ type: 'fs', paths }), opts);
  ws?.close();
  ws = next;
  broadcast({ type: 'root' });
}

function send(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 50 * 1024 * 1024) throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(c);
  }
  if (!size) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  }
}

async function serveStatic(res, baseDir, rel) {
  const abs = path.resolve(baseDir, decodeURIComponent(rel).replace(/^\/+/, ''));
  if (!abs.startsWith(baseDir + path.sep)) return send(res, 404, { error: 'Not found' });
  try {
    const buf = await fsp.readFile(abs);
    res.writeHead(200, { 'content-type': MIME[path.extname(abs)] || 'application/octet-stream' });
    res.end(buf);
  } catch { send(res, 404, { error: 'Not found' }); }
}

const routes = {
  'GET /api/workspace': async () => ws.info(),
  'GET /api/files': async () => ({ files: await ws.listFiles(), emptyDirs: await ws.emptyDirs() }),
  'GET /api/search': async (_req, url) => ws.search(url.searchParams.get('q'), {
    caseSensitive: url.searchParams.get('case') === '1',
    wholeWord: url.searchParams.get('word') === '1',
    regex: url.searchParams.get('regex') === '1',
  }),
  'POST /api/create': async (req) => { const b = await readBody(req); await ws.create(b.path, b.kind); return { ok: true }; },
  'GET /api/changes': async () => ({ changes: await ws.changes() }),
  'GET /api/file': async (_req, url) => ws.readFile(url.searchParams.get('path')),
  'PUT /api/file': async (req) => { const b = await readBody(req); await ws.writeFile(b.path, b.content); return { ok: true }; },
  'POST /api/revert': async (req) => { const b = await readBody(req); await ws.revert(b.path); return { ok: true }; },
  'POST /api/open': async (req) => { const b = await readBody(req); await openWorkspace(b.path); return ws.info(); },
  'POST /api/snapshot': async () => { await ws.takeSnapshot(); broadcast({ type: 'fs', paths: ['*'] }); return ws.info(); },
  'POST /api/ai/edit': async (req) => aiEdit(ws, await readBody(req)),
  'POST /api/ai/models': async (req) => ({ models: await listModels(await readBody(req)) }),
};

const server = http.createServer(async (req, res) => {
  try {
    // Only answer requests addressed to this machine (blocks DNS-rebinding attacks).
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    if (!ALLOWED_HOSTS.has(host)) return send(res, 403, { error: 'Forbidden host' });
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;

    if (!p.startsWith('/api/')) {
      if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
      if (p.startsWith('/vs/')) return serveStatic(res, MONACO_DIR, p.slice(4));
      if (p === '/landing' || p === '/landing/') return serveStatic(res, SITE_DIR, 'index.html');
      return serveStatic(res, PUBLIC_DIR, p === '/' ? 'index.html' : p.slice(1));
    }

    if (req.method !== 'GET') {
      // Writes must come from this app's own page: same-origin JSON requests only.
      const origin = req.headers.origin;
      if (origin && !ALLOWED_HOSTS.has(new URL(origin).hostname)) return send(res, 403, { error: 'Forbidden origin' });
      if (!(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: 'JSON required' });
    }

    if (req.method === 'GET' && p === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(': connected\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }

    const handler = routes[`${req.method} ${p}`];
    if (!handler) return send(res, 404, { error: 'Not found' });
    send(res, 200, await handler(req, url));
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    send(res, status, { error: err.message || 'Server error' });
  }
});

try {
  await fsp.access(path.join(PUBLIC_DIR, 'index.html'));
} catch {
  console.error('The UI is not built yet. Run `npm run build` first.');
  process.exit(1);
}

try {
  await openWorkspace(folder);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

let tries = 0;
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && tries++ < 10) { port++; server.listen(port, '127.0.0.1'); return; }
  console.error(err.message);
  process.exit(1);
});
server.on('listening', () => {
  console.log(ws.pr ? `\n  kg0 is reviewing ${ws.pr.owner}/${ws.pr.repo}#${ws.pr.number}: ${ws.pr.title}` : `\n  kg0 is running for ${ws.root}`);
  console.log(`  Open http://127.0.0.1:${port}\n`);
});
server.listen(port, '127.0.0.1');
