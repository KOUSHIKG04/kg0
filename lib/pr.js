// Pull request review: turn a GitHub PR URL into a local worktree of the PR's head
// and the commit to compare it against (where the PR branched off its target).
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

const PR_URL = /^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/pull\/(\d+)(?:[/?#].*)?$/i;
const CACHE = path.join(os.homedir(), '.kg0', 'prs');

export function parsePrUrl(text) {
  const m = PR_URL.exec(String(text ?? '').trim());
  return m ? { owner: m[1], repo: m[2], number: Number(m[3]) } : null;
}

function git(args, cwd) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) =>
      err ? reject(Object.assign(new Error(`git ${args[0]} failed: ${(stderr || err.message).trim()}`), { status: 502 })) : resolve(stdout.trim()));
  });
}

// PR details from GitHub: through the gh CLI when it is installed and signed in
// (works for private repos), otherwise the public API (GITHUB_TOKEN is used if set).
async function prDetails({ owner, repo, number }) {
  const api = `repos/${owner}/${repo}/pulls/${number}`;
  const viaGh = await new Promise((resolve) => {
    execFile('gh', ['api', api], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
      if (err) return resolve(null);
      try { resolve(JSON.parse(stdout)); } catch { resolve(null); }
    });
  });
  if (viaGh) return viaGh;
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'kg0' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/${api}`, { headers }).catch(() => null);
  if (!res) throw Object.assign(new Error('Could not reach GitHub'), { status: 502 });
  if (res.status === 404) {
    throw Object.assign(new Error(`Pull request not found: ${owner}/${repo}#${number}. For a private repo, sign in with \`gh auth login\` or set GITHUB_TOKEN.`), { status: 404 });
  }
  if (!res.ok) throw Object.assign(new Error(`GitHub answered ${res.status} for ${owner}/${repo}#${number}`), { status: 502 });
  return res.json();
}

const exists = (p) => fsp.access(p).then(() => true, () => false);

// Fetches the PR and returns { dir, base, pr }. The clone is cached per repository
// (blobs are fetched on demand), and each PR gets its own worktree, so opening the
// same PR again keeps any edits you made in it.
export async function preparePr(ref, log = () => {}) {
  const meta = await prDetails(ref);
  const { owner, repo, number } = ref;
  const repoDir = path.join(CACHE, owner, repo);
  const clone = path.join(repoDir, 'repo.git');
  const worktree = path.join(repoDir, `pr-${number}`);
  const head = `refs/kg0/pr-${number}`;
  const baseRef = `refs/kg0/pr-${number}-base`;
  const remote = meta.base?.repo?.clone_url || `https://github.com/${owner}/${repo}.git`;

  if (!(await exists(clone))) {
    log(`Cloning ${owner}/${repo} (first time only)…`);
    await fsp.mkdir(repoDir, { recursive: true });
    await git(['clone', '--bare', '--filter=blob:none', remote, clone]);
  }
  log(`Fetching pull request #${number}…`);
  await git(['fetch', '--force', 'origin', `+pull/${number}/head:${head}`, `+${meta.base.ref}:${baseRef}`], clone);

  if (await exists(worktree)) {
    // Move a clean worktree to the PR's latest head; leave one with your edits alone.
    const dirty = await git(['status', '--porcelain'], worktree);
    if (!dirty) await git(['checkout', '--detach', head], worktree);
    else log('This PR has local edits, so it was not moved to the latest head.');
  } else {
    await git(['worktree', 'prune'], clone);
    await git(['worktree', 'add', '--detach', worktree, head], clone);
  }

  const base = await git(['merge-base', baseRef, head], clone);
  return {
    dir: worktree,
    base,
    pr: {
      owner, repo, number,
      title: meta.title,
      url: meta.html_url,
      author: meta.user?.login ?? null,
      baseRef: meta.base?.ref ?? null,
      headRef: meta.head?.ref ?? null,
      state: meta.merged_at ? 'merged' : meta.state,
    },
  };
}
