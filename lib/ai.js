// "Select code, tell the AI what to change": gathers codebase context, calls the
// provider with the user's own key, and returns the replacement text.
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';

const SCAN_EXT = /\.(js|jsx|mjs|cjs|ts|tsx|vue|svelte|py|go|rs|java|kt|kts|scala|c|cc|cpp|cxx|h|hh|hpp|cs|rb|php|swift|m|mm|dart|lua|sh|ps1|sql|html|css|scss|less)$/i;
const RESOLVE_SUFFIXES = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.py', '.go', '.rs',
  '.json', '.css', '.scss', '/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/__init__.py'];
const STOP_WORDS = new Set(('this that with from import export default return const function class extends static async await '
  + 'true false null undefined typeof instanceof while break continue switch case throw catch finally else elif self '
  + 'public private protected interface implements package struct impl match where yield lambda print string number '
  + 'boolean void object array value values items item data result error props state none int float bool char').split(' '));
const LIMITS = { treeFiles: 800, readme: 3000, perFile: 15000, related: 60000, scanFiles: 4000, scanSize: 200000, maxRelated: 8, explainBefore: 100000 };

// Models that accept server-side refusal fallbacks.
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);

const OPENROUTER_URL = 'https://openrouter.ai/api/v1';

function badRequest(msg) { return Object.assign(new Error(msg), { status: 400 }); }

function pyModuleToPath(mod) {
  const dots = mod.match(/^\.*/)[0].length;
  const rest = mod.slice(dots).replace(/\./g, '/');
  if (dots === 0) return rest;
  return (dots === 1 ? './' : '../'.repeat(dots - 1)) + rest;
}

function findImports(rel, content, fileSet) {
  const dir = path.posix.dirname(rel);
  const specs = new Set();
  const patterns = [
    /\bfrom\s*['"]([^'"\n]+)['"]/g,
    /\bimport\s*\(?\s*['"]([^'"\n]+)['"]/g,
    /\brequire\(\s*['"]([^'"\n]+)['"]\s*\)/g,
    /#include\s*"([^"\n]+)"/g,
    /@import\s+['"]([^'"\n]+)['"]/g,
  ];
  for (const re of patterns) for (const m of content.matchAll(re)) specs.add(m[1]);
  for (const m of content.matchAll(/^\s*from\s+(\.*[\w.]*)\s+import\b/gm)) specs.add(pyModuleToPath(m[1]));
  for (const m of content.matchAll(/^\s*import\s+([\w.]+)\s*$/gm)) specs.add(pyModuleToPath(m[1]));

  const found = [];
  for (const spec of specs) {
    const bases = spec.startsWith('.')
      ? [path.posix.join(dir, spec)]
      : [path.posix.join(dir, spec), spec.replace(/^@\//, 'src/'), spec];
    for (const b of bases) {
      const hit = RESOLVE_SUFFIXES.map((s) => path.posix.normalize(b + s)).find((c) => fileSet.has(c));
      if (hit) { if (hit !== rel) found.push(hit); break; }
    }
  }
  return [...new Set(found)];
}

function identifiersIn(text) {
  const seen = new Set();
  for (const m of text.matchAll(/[A-Za-z_$][\w$]{3,}/g)) {
    if (!STOP_WORDS.has(m[0].toLowerCase())) seen.add(m[0]);
  }
  return [...seen].sort((a, b) => b.length - a.length).slice(0, 15);
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// Picks the files the AI should read before editing: direct imports of the
// edited file first, then files that define or use the identifiers in the selection.
async function gatherContext(ws, rel, content, selected) {
  const files = await ws.listFiles();
  const fileSet = new Set(files);
  const related = [];
  let budget = LIMITS.related;

  const add = async (p, reason) => {
    if (related.length >= LIMITS.maxRelated || budget <= 0 || p === rel || related.some((r) => r.path === p)) return;
    let text = await ws.readText(p, LIMITS.scanSize);
    if (text === null) return;
    if (text.length > LIMITS.perFile) text = `${text.slice(0, LIMITS.perFile)}\n… (file continues, ${text.length - LIMITS.perFile} more characters not shown)`;
    budget -= text.length;
    related.push({ path: p, reason, text });
  };

  for (const p of findImports(rel, content, fileSet)) await add(p, 'imported by the edited file');

  const ids = identifiersIn(selected);
  if (ids.length) {
    const defRes = ids.map((id) => new RegExp(`\\b(?:function|class|def|const|let|var|type|interface|func|fn|struct|enum)\\s+${escapeRe(id)}\\b`));
    const scored = [];
    for (const f of files.filter((f) => SCAN_EXT.test(f) && f !== rel).slice(0, LIMITS.scanFiles)) {
      const text = await ws.readText(f, LIMITS.scanSize);
      if (!text) continue;
      let score = 0;
      ids.forEach((id, i) => {
        if (text.includes(id)) score += defRes[i].test(text) ? 4 : 1;
      });
      if (score >= 2) scored.push({ f, score });
    }
    scored.sort((a, b) => b.score - a.score);
    for (const { f } of scored.slice(0, 5)) await add(f, 'defines or uses names from the selected code');
  }

  const readmeName = files.find((f) => /^readme(\.md|\.txt)?$/i.test(f));
  const readme = readmeName ? ((await ws.readText(readmeName, LIMITS.scanSize)) ?? '').slice(0, LIMITS.readme) : '';
  const tree = files.slice(0, LIMITS.treeFiles).join('\n')
    + (files.length > LIMITS.treeFiles ? `\n… and ${files.length - LIMITS.treeFiles} more files` : '');
  return { tree, readme, related };
}

function buildPrompt({ rel, content, start, end, whole, instruction, ctx }) {
  const system = [
    'You are the code-editing engine inside a code review tool. The user selects code in a file and describes a change.',
    'Before the file, you get a map of the project and the files related to the edit, so you understand the codebase first.',
    'Rules:',
    '- Make exactly the change requested, consistent with the project\'s existing style, naming and APIs. Use functions, types and modules that exist in the provided files; do not invent ones that are not there.',
    whole
      ? '- Return the complete updated file.'
      : '- Return only the new text that replaces the region between <<<SELECTION_START>>> and <<<SELECTION_END>>>. Keep that region\'s indentation.',
    '- Wrap your answer in <replacement></replacement> tags. Put nothing else in your answer: no explanation, no markdown fences, no selection markers.',
  ].join('\n');

  const parts = [`<project_files>\n${ctx.tree}\n</project_files>`];
  if (ctx.readme) parts.push(`<readme>\n${ctx.readme}\n</readme>`);
  for (const r of ctx.related) parts.push(`<related_file path="${r.path}" reason="${r.reason}">\n${r.text}\n</related_file>`);
  const marked = whole ? content
    : content.slice(0, start) + '<<<SELECTION_START>>>' + content.slice(start, end) + '<<<SELECTION_END>>>' + content.slice(end);
  parts.push(`<file_being_edited path="${rel}">\n${marked}\n</file_being_edited>`);
  parts.push(`<instruction>\n${instruction.trim()}\n</instruction>`);
  return { system, user: parts.join('\n\n') };
}

async function callAnthropic({ apiKey, model }, system, user) {
  const client = new Anthropic({ apiKey });
  const params = { model, max_tokens: 16000, system, messages: [{ role: 'user', content: user }] };
  const res = FALLBACK_MODELS.has(model)
    ? await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
    : await client.messages.create(params);
  if (res.stop_reason === 'refusal') {
    throw new Error(`The model declined this request${res.stop_details?.explanation ? `: ${res.stop_details.explanation}` : '.'}`);
  }
  if (res.stop_reason === 'max_tokens') throw new Error('The answer was cut off (too long). Select a smaller region and try again.');
  return res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}

async function callOpenAICompatible({ apiKey, model, baseUrl }, system, user) {
  const url = `${(baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')}/chat/completions`;
  const headers = { 'content-type': 'application/json' };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const r = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} from ${url}: ${json.error?.message || r.statusText}`);
  const choice = json.choices?.[0];
  if (choice?.finish_reason === 'length') throw new Error('The answer was cut off (too long). Select a smaller region and try again.');
  return choice?.message?.content ?? '';
}

async function callGemini({ apiKey, model }, system, user) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
    }),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} from Gemini: ${json.error?.message || r.statusText}`);
  const cand = json.candidates?.[0];
  if (cand?.finishReason === 'MAX_TOKENS') throw new Error('The answer was cut off (too long). Select a smaller region and try again.');
  return (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
}

// Explain mode: answers a question about the code (for example why it changed) without editing it.
// The file's version before the change (last commit, snapshot or PR base) is included when there is one.
function buildExplainPrompt({ rel, content, start, end, whole, instruction, ctx, before }) {
  const system = [
    'You answer questions about code inside a code review tool. The user is reviewing changes, often made by an AI agent, and asks about a file or a selected part of it.',
    'You get a map of the project, related files, the file as it is now and, when there is one, the file before the change.',
    'Rules:',
    '- Answer the question directly, in plain language, in a few short paragraphs or a short list.',
    '- When asked why something changed, compare the before and after versions and name what changed and its likely reason. Say so when the reason is a guess.',
    '- Refer to names and line numbers in the current file where it helps. Do not rewrite the code.',
    '- Use plain text. Short inline `code` is fine; no headings and no long code blocks.',
  ].join('\n');

  const parts = [`<project_files>\n${ctx.tree}\n</project_files>`];
  if (ctx.readme) parts.push(`<readme>\n${ctx.readme}\n</readme>`);
  for (const r of ctx.related) parts.push(`<related_file path="${r.path}" reason="${r.reason}">\n${r.text}\n</related_file>`);
  if (before !== null) parts.push(`<file_before_change path="${rel}">\n${before}\n</file_before_change>`);
  else parts.push('<file_before_change>This file is new: there is no earlier version.</file_before_change>');
  const marked = whole ? content
    : content.slice(0, start) + '<<<SELECTION_START>>>' + content.slice(start, end) + '<<<SELECTION_END>>>' + content.slice(end);
  parts.push(`<file_now path="${rel}">\n${marked}\n</file_now>`);
  parts.push(whole ? '<scope>The whole file</scope>' : '<scope>The code between <<<SELECTION_START>>> and <<<SELECTION_END>>></scope>');
  parts.push(`<question>\n${instruction.trim()}\n</question>`);
  return { system, user: parts.join('\n\n') };
}

function extractReplacement(raw, selected) {
  const m = raw.match(/<replacement>([\s\S]*)<\/replacement>/);
  if (!m) throw new Error('The AI answer was not in the expected format. Try again.');
  let text = m[1].replace(/^\r?\n/, '');
  if (/^\s*```/.test(text) && /```\s*$/.test(text)) {
    text = text.replace(/^\s*```[^\n]*\n/, '').replace(/\n?```\s*$/, '\n');
  }
  const selectedEndsNl = /\r?\n$/.test(selected);
  if (!selectedEndsNl) text = text.replace(/\r?\n$/, '');
  else if (!/\n$/.test(text)) text += '\n';
  return text;
}

export async function aiEdit(ws, body) {
  const { path: rel, content, instruction, provider, apiKey, model, baseUrl } = body;
  ws.resolve(rel);
  if (typeof content !== 'string') throw badRequest('Missing file content');
  if (!instruction || !instruction.trim()) throw badRequest(body.mode === 'explain' ? 'Ask a question about the code' : 'Tell the AI what to change');
  if (!model) throw badRequest('Choose a model in AI settings');
  if (provider !== 'compatible' && !apiKey) throw badRequest('Add your API key in AI settings');

  const whole = Boolean(body.whole);
  const start = whole ? 0 : Math.max(0, Math.min(content.length, Number(body.start) || 0));
  const end = whole ? content.length : Math.max(start, Math.min(content.length, Number(body.end) || 0));
  const selected = content.slice(start, end);

  const ctx = await gatherContext(ws, rel, content, selected);
  const explain = body.mode === 'explain';
  let before = null;
  if (explain) {
    const base = await ws.getBase(rel).catch(() => null);
    if (typeof base === 'string') before = base.slice(0, LIMITS.explainBefore);
  }
  const { system, user } = explain
    ? buildExplainPrompt({ rel, content, start, end, whole, instruction, ctx, before })
    : buildPrompt({ rel, content, start, end, whole, instruction, ctx });

  let raw;
  if (provider === 'anthropic') raw = await callAnthropic({ apiKey, model }, system, user);
  else if (provider === 'openai') raw = await callOpenAICompatible({ apiKey, model }, system, user);
  else if (provider === 'openrouter') raw = await callOpenAICompatible({ apiKey, model, baseUrl: OPENROUTER_URL }, system, user);
  else if (provider === 'compatible') {
    if (!baseUrl) throw badRequest('Set the base URL for your OpenAI-compatible provider in AI settings');
    raw = await callOpenAICompatible({ apiKey, model, baseUrl }, system, user);
  } else if (provider === 'gemini') raw = await callGemini({ apiKey, model }, system, user);
  else throw badRequest(`Unknown provider: ${provider}`);

  const contextFiles = ctx.related.map((r) => r.path);
  if (explain) return { answer: raw.trim(), contextFiles };
  return { replacement: extractReplacement(raw, selected), contextFiles };
}

// Lists the models a provider offers, so the settings can show a searchable picker.
export async function listModels({ provider, apiKey, baseUrl }) {
  const getJson = async (url, headers = {}) => {
    const r = await fetch(url, { headers });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(`${r.status}: ${json.error?.message || r.statusText}`), { status: 502 });
    return json;
  };
  if (provider === 'anthropic') {
    if (!apiKey) throw badRequest('Add your API key to load the model list');
    const client = new Anthropic({ apiKey });
    const models = [];
    for await (const m of client.models.list()) models.push({ id: m.id, name: m.display_name });
    return models;
  }
  if (provider === 'gemini') {
    if (!apiKey) throw badRequest('Add your API key to load the model list');
    const json = await getJson('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { 'x-goog-api-key': apiKey });
    return (json.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => ({ id: m.name.replace(/^models\//, ''), name: m.displayName, context: m.inputTokenLimit }));
  }
  if (provider === 'openrouter') {
    // OpenRouter's model list is public; it covers models from many providers.
    const json = await getJson(`${OPENROUTER_URL}/models`);
    return (json.data ?? []).map((m) => ({
      id: m.id,
      name: m.name,
      context: m.context_length,
      price: m.pricing ? { input: Number(m.pricing.prompt) * 1e6, output: Number(m.pricing.completion) * 1e6 } : undefined,
    }));
  }
  if (provider === 'openai' || provider === 'compatible') {
    const base = provider === 'openai' ? 'https://api.openai.com/v1' : baseUrl;
    if (!base) throw badRequest('Set the base URL first');
    if (provider === 'openai' && !apiKey) throw badRequest('Add your API key to load the model list');
    const json = await getJson(`${base.replace(/\/+$/, '')}/models`, apiKey ? { authorization: `Bearer ${apiKey}` } : {});
    return (json.data ?? []).map((m) => ({ id: m.id, name: m.name ?? m.id }));
  }
  throw badRequest(`Unknown provider: ${provider}`);
}

// Exported for tests.
export const _internal = { findImports, identifiersIn, extractReplacement, buildPrompt };
