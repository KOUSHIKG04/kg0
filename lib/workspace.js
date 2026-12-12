// A workspace is one opened folder. It knows the "baseline" each file is
// compared against: the last commit in a git repo, or a snapshot taken when
// the folder was opened otherwise.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'out', '.next', '.nuxt', 'target',
  '__pycache__', '.venv', 'venv', '.idea', '.vscode', 'coverage', '.cache',
]);
const MAX_FILES = 20000;
const MAX_TEXT = 1024 * 1024; // files above this are not snapshotted or shown as text
const MAX_OPEN = 5 * 1024 * 1024;

function run(args, cwd) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, maxBuffer: 256 * 1024 * 1024, windowsHide: true }, (err, stdout) =>
      err ? reject(err) : resolve(stdout));
  });
}

export function isBinary(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

async function mapLimit(items, limit, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  });
  await Promise.all(workers);
}

export class Workspace {
  // opts.base: compare against this commit instead of HEAD (pull request reviews).
  // opts.pr: details of the pull request, shown in the UI.
  static async open(root, onChange, opts = {}) {
    const ws = new Workspace(path.resolve(root), onChange);
    ws.base = opts.base ?? null;
    ws.pr = opts.pr ?? null;
    await ws.init();
    return ws;
  }

  constructor(root, onChange) {
    this.root = root;
    this.onChange = onChange;
    this.isGit = false;
    this.hasHead = false;
    this.prefix = '';
    this.snapshot = null;
    this.snapshotAt = null;
    this.renames = new Map(); // new path -> old path (git)
  }

  async init() {
    try {
      this.isGit = (await run(['rev-parse', '--is-inside-work-tree'], this.root)).trim() === 'true';
    } catch { this.isGit = false; }
    if (this.isGit) {
      this.prefix = (await run(['rev-parse', '--show-prefix'], this.root)).trim();
      try { await run(['rev-parse', '--verify', 'HEAD'], this.root); this.hasHead = true; } catch { this.hasHead = false; }
    } else {
      await this.takeSnapshot();
    }
    this.watch();
  }

  info() {
    return { root: this.root, isGit: this.isGit, hasHead: this.hasHead, snapshotAt: this.snapshotAt, pr: this.pr };
  }

  // Turn a workspace-relative path into an absolute one, refusing anything outside the root.
  resolve(rel) {
    if (typeof rel !== 'string' || !rel) throw Object.assign(new Error('Missing path'), { status: 400 });
    const abs = path.resolve(this.root, rel);
    if (abs !== this.root && !abs.startsWith(this.root + path.sep)) {
      throw Object.assign(new Error('Path is outside the opened folder'), { status: 403 });
    }
    return abs;
  }

  async walk() {
    const out = [];
    const stack = [''];
    while (stack.length && out.length < MAX_FILES) {
      const rel = stack.pop();
      let entries;
      try { entries = await fsp.readdir(path.join(this.root, rel), { withFileTypes: true }); } catch { continue; }
      for (const e of entries) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) stack.push(r); }
        else if (e.isFile()) out.push(r);
      }
    }
    return out.sort();
  }

  async listFiles() {
    if (!this.isGit) return this.walk();
    const out = await run(['ls-files', '-co', '--exclude-standard', '-z'], this.root);
    return [...new Set(out.split('\0').filter(Boolean))].sort();
  }

  // Folders with nothing in them, so the explorer can show them (git lists files only).
  async emptyDirs() {
    const out = [];
    const stack = [''];
    let seen = 0;
    while (stack.length && seen < MAX_FILES && out.length < 500) {
      const rel = stack.pop();
      let entries;
      try { entries = await fsp.readdir(path.join(this.root, rel), { withFileTypes: true }); } catch { continue; }
      seen += entries.length;
      if (rel && !entries.length) out.push(`${rel}/`);
      for (const e of entries) {
        if (e.isDirectory() && !SKIP_DIRS.has(e.name)) stack.push(rel ? `${rel}/${e.name}` : e.name);
      }
    }
    return out.sort();
  }

  // Create an empty file or folder, like the explorer's "New File" and "New Folder".
  async create(rel, kind) {
    if (typeof rel !== 'string' || !rel.trim() || /(^|[\\/])\.\.?([\\/]|$)/.test(rel)) {
      throw Object.assign(new Error('Enter a valid name'), { status: 400 });
    }
    const abs = this.resolve(rel.trim());
    if (fs.existsSync(abs)) {
      throw Object.assign(new Error(`A file or folder named ${path.basename(abs)} already exists`), { status: 409 });
    }
    if (kind === 'folder') await fsp.mkdir(abs, { recursive: true });
    else {
      await fsp.mkdir(path.dirname(abs), { recursive: true });
      await fsp.writeFile(abs, '', { flag: 'wx' });
    }
  }

  // Full-text search across the folder's text files.
  async search(query, { caseSensitive = false, wholeWord = false, regex = false } = {}) {
    if (typeof query !== 'string' || !query) return { results: [], truncated: false };
    let source = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (wholeWord) source = `\\b${source}\\b`;
    let re;
    try { re = new RegExp(source, caseSensitive ? 'g' : 'gi'); } catch (e) {
      throw Object.assign(new Error(e.message), { status: 400 });
    }
    const results = [];
    let total = 0;
    let truncated = false;
    for (const rel of await this.listFiles()) {
      if (total >= 2000) { truncated = true; break; }
      const text = await this.readText(rel, MAX_TEXT);
      if (text === null) continue;
      const matches = [];
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length && total < 2000; i++) {
        re.lastIndex = 0;
        const m = re.exec(lines[i]);
        if (!m) continue;
        const line = lines[i];
        const start = Math.max(0, m.index - 40);
        matches.push({
          line: i + 1,
          col: m.index + 1,
          len: Math.max(1, m[0].length),
          text: (start ? '…' : '') + line.slice(start, start + 240),
          offset: m.index - start + (start ? 1 : 0),
        });
        total++;
      }
      if (matches.length) results.push({ path: rel, matches });
    }
    return { results, truncated };
  }

  async takeSnapshot() {
    const files = await this.walk();
    const snap = new Map();
    await mapLimit(files, 32, async (rel) => {
      try {
        const abs = path.join(this.root, rel);
        const st = await fsp.stat(abs);
        let text = null;
        if (st.size <= MAX_TEXT) {
          const buf = await fsp.readFile(abs);
          if (!isBinary(buf)) text = buf.toString('utf8');
        }
        snap.set(rel, { mtimeMs: st.mtimeMs, size: st.size, text });
      } catch { /* file vanished while reading */ }
    });
    this.snapshot = snap;
    this.snapshotAt = Date.now();
  }

  async version(rel) {
    try {
      const st = await fsp.stat(this.resolve(rel));
      return `${st.mtimeMs}-${st.size}`;
    } catch { return 'deleted'; }
  }

  async changes() {
    const res = [];
    if (this.isGit && this.base) {
      // Pull request: everything that differs from the base commit, committed or not.
      const out = await run(['--no-optional-locks', 'diff', '--name-status', '-z', '-M', this.base, '--', '.'], this.root);
      const parts = out.split('\0');
      this.renames.clear();
      const strip = (f) => (f.startsWith(this.prefix) ? f.slice(this.prefix.length) : null);
      for (let i = 0; i < parts.length; i++) {
        const code = parts[i];
        if (!code) continue;
        if (code[0] === 'R' || code[0] === 'C') {
          const from = strip(parts[++i]);
          const file = strip(parts[++i]);
          if (file === null) continue;
          if (from !== null) this.renames.set(file, from);
          res.push({ path: file, status: code[0] === 'R' ? 'R' : 'A' });
          continue;
        }
        const file = strip(parts[++i]);
        if (file === null) continue;
        res.push({ path: file, status: code[0] === 'D' ? 'D' : code[0] === 'A' ? 'A' : 'M' });
      }
      const untracked = await run(['ls-files', '--others', '--exclude-standard', '-z'], this.root);
      for (const f of untracked.split('\0').filter(Boolean)) res.push({ path: f, status: 'A' });
    } else if (this.isGit) {
      const out = await run(['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.'], this.root);
      const parts = out.split('\0');
      this.renames.clear();
      for (let i = 0; i < parts.length; i++) {
        const entry = parts[i];
        if (!entry) continue;
        const xy = entry.slice(0, 2);
        let file = entry.slice(3);
        let from = null;
        if (xy[0] === 'R' || xy[0] === 'C') from = parts[++i];
        if (!file.startsWith(this.prefix)) continue;
        file = file.slice(this.prefix.length);
        let status = 'M';
        if (xy.includes('?') || xy.includes('A')) status = 'A';
        else if (xy.includes('D')) status = 'D';
        else if (xy[0] === 'R') status = 'R';
        if (from && from.startsWith(this.prefix)) this.renames.set(file, from.slice(this.prefix.length));
        res.push({ path: file, status });
      }
    } else {
      const files = await this.walk();
      const seen = new Set(files);
      await mapLimit(files, 32, async (rel) => {
        const s = this.snapshot.get(rel);
        if (!s) { res.push({ path: rel, status: 'A' }); return; }
        try {
          const abs = path.join(this.root, rel);
          const st = await fsp.stat(abs);
          if (st.mtimeMs === s.mtimeMs && st.size === s.size) return;
          if (s.text === null) { res.push({ path: rel, status: 'M' }); return; }
          if ((await fsp.readFile(abs, 'utf8')) !== s.text) res.push({ path: rel, status: 'M' });
        } catch { /* vanished */ }
      });
      for (const rel of this.snapshot.keys()) if (!seen.has(rel)) res.push({ path: rel, status: 'D' });
    }
    await mapLimit(res, 32, async (c) => { c.v = await this.version(c.path); });
    return res.sort((a, b) => a.path.localeCompare(b.path));
  }

  // Baseline text of a file, or null when the file did not exist in the baseline.
  async getBase(rel) {
    if (this.isGit) {
      if (!this.hasHead) return null;
      const src = this.renames.get(rel) ?? rel;
      try { return await run(['show', `${this.base ?? 'HEAD'}:./${src}`], this.root); } catch { return null; }
    }
    const s = this.snapshot.get(rel);
    if (!s) return null;
    if (s.text === null) return { binary: true };
    return s.text;
  }

  async readText(rel, maxSize) {
    try {
      const abs = this.resolve(rel);
      const st = await fsp.stat(abs);
      if (st.size > maxSize) return null;
      const buf = await fsp.readFile(abs);
      return isBinary(buf) ? null : buf.toString('utf8');
    } catch { return null; }
  }

  async readFile(rel) {
    const abs = this.resolve(rel);
    const out = { path: rel, exists: false, binary: false, tooLarge: false, content: null, base: null, baseExists: false };
    try {
      const st = await fsp.stat(abs);
      out.exists = true;
      if (st.size > MAX_OPEN) out.tooLarge = true;
      else {
        const buf = await fsp.readFile(abs);
        if (isBinary(buf)) out.binary = true; else out.content = buf.toString('utf8');
      }
    } catch { /* deleted */ }
    const base = await this.getBase(rel);
    if (base && typeof base === 'object') out.binary = true;
    else if (base !== null) { out.base = base; out.baseExists = true; }
    return out;
  }

  async writeFile(rel, content) {
    if (typeof content !== 'string') throw Object.assign(new Error('Missing content'), { status: 400 });
    const abs = this.resolve(rel);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, content, 'utf8');
  }

  async revert(rel) {
    const abs = this.resolve(rel);
    if (this.isGit) {
      const from = this.renames.get(rel);
      const base = this.hasHead ? await this.getBase(rel) : null;
      if (base === null || from) {
        await fsp.rm(abs, { force: true });
        if (!from) return;
      }
      await run(['checkout', this.base ?? 'HEAD', '--', `./${from ?? rel}`], this.root);
      return;
    }
    const s = this.snapshot.get(rel);
    if (!s) { await fsp.rm(abs, { force: true }); return; }
    if (s.text === null) throw Object.assign(new Error('Cannot revert a binary or very large file in snapshot mode'), { status: 400 });
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await fsp.writeFile(abs, s.text, 'utf8');
    const st = await fsp.stat(abs);
    this.snapshot.set(rel, { ...s, mtimeMs: st.mtimeMs, size: st.size });
  }

  watch() {
    let pending = new Set();
    let timer = null;
    try {
      this.watcher = fs.watch(this.root, { recursive: true }, (_event, filename) => {
        if (!filename) return;
        const rel = filename.toString().split(path.sep).join('/');
        const segs = rel.split('/');
        // Inside .git only HEAD and refs matter (commits, checkouts). The index is skipped:
        // git status rewrites it, which would loop.
        if (segs[0] === '.git' && !/^\.git\/(HEAD$|refs\/)/.test(rel)) return;
        if (segs[0] !== '.git' && segs.some((s) => SKIP_DIRS.has(s))) return;
        pending.add(rel);
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const paths = [...pending];
          pending = new Set();
          if (this.isGit && paths.some((p) => p.startsWith('.git/'))) {
            try { await run(['rev-parse', '--verify', 'HEAD'], this.root); this.hasHead = true; } catch { /* still no commits */ }
          }
          this.onChange(paths);
        }, 250);
      });
    } catch (err) {
      console.warn(`File watching is unavailable (${err.message}); use the refresh button.`);
    }
  }

  close() {
    this.watcher?.close();
  }
}
