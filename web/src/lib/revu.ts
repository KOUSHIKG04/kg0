// Client helpers for the kg0 server API, AI settings and review state.

export type PullRequest = {
  owner: string
  repo: string
  number: number
  title: string
  url: string
  author: string | null
  baseRef: string | null
  headRef: string | null
  state: string
}
export type WorkspaceInfo = { root: string; isGit: boolean; hasHead: boolean; snapshotAt: number | null; pr: PullRequest | null }

export const PR_URL = /^https?:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/i
// What to reopen a workspace by: a pull request by its URL, a folder by its path.
export const workspaceKey = (ws: WorkspaceInfo) => ws.pr?.url ?? ws.root
// Short name for a folder path or a pull request URL.
export function placeName(place: string) {
  const m = /github\.com\/[\w.-]+\/([\w.-]+)\/pull\/(\d+)/i.exec(place)
  if (m) return `${m[1]} #${m[2]}`
  return place.split(/[\\/]/).filter(Boolean).pop() ?? place
}
export type ChangeStatus = "A" | "M" | "D" | "R"
export type Change = { path: string; status: ChangeStatus; v: string }
export type FileData = {
  path: string
  exists: boolean
  binary: boolean
  tooLarge: boolean
  content: string | null
  base: string | null
  baseExists: boolean
}

export async function api<T>(url: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const init: RequestInit = { method: opts.method ?? "GET", headers: {}, signal: opts.signal }
  if (opts.body !== undefined) {
    init.headers = { "content-type": "application/json" }
    init.body = JSON.stringify(opts.body)
  }
  const res = await fetch(url, init)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || res.statusText)
  return data as T
}

export function splitPath(p: string) {
  const i = p.lastIndexOf("/")
  return i < 0 ? { dir: "", name: p } : { dir: p.slice(0, i), name: p.slice(i + 1) }
}

export const STATUS_LABEL: Record<ChangeStatus, string> = { A: "Added", M: "Modified", D: "Deleted", R: "Renamed" }

/* ---------- AI settings (kept in this browser only) ---------- */
export type Provider = "anthropic" | "openai" | "gemini" | "openrouter" | "compatible"
export type ModelInfo = { id: string; name?: string; context?: number; price?: { input: number; output: number } }
export type ProviderConfig = { key: string; model: string; baseUrl: string }
export type AiSettings = { provider: Provider } & Record<Provider, ProviderConfig>

export const PROVIDERS: { value: Provider; label: string; short: string; defaultModel: string; keyUrl?: string }[] = [
  { value: "anthropic", label: "Anthropic (Claude)", short: "Anthropic", defaultModel: "claude-opus-5-5", keyUrl: "https://console.anthropic.com/settings/keys" },
  { value: "openai", label: "OpenAI", short: "OpenAI", defaultModel: "", keyUrl: "https://platform.openai.com/api-keys" },
  { value: "gemini", label: "Google Gemini API", short: "Google", defaultModel: "", keyUrl: "https://aistudio.google.com/apikey" },
  { value: "openrouter", label: "OpenRouter (hundreds of models)", short: "OpenRouter", defaultModel: "", keyUrl: "https://openrouter.ai/settings/keys" },
  { value: "compatible", label: "Other OpenAI-compatible API", short: "Custom", defaultModel: "" },
]

export function loadSettings(): AiSettings {
  let saved: Partial<AiSettings> = {}
  try { saved = JSON.parse(localStorage.getItem("revu:ai") || "{}") } catch { /* ignore */ }
  const s = { provider: saved.provider ?? "anthropic" } as AiSettings
  for (const p of PROVIDERS) {
    s[p.value] = { key: "", model: p.defaultModel, baseUrl: "", ...(saved[p.value] ?? {}) }
  }
  return s
}

export function saveSettings(s: AiSettings) {
  localStorage.setItem("revu:ai", JSON.stringify(s))
}

/* ---------- reviewed marks, keyed by file version so a new change clears them ---------- */
export function loadReviewed(root: string): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(`revu:reviewed:${root}`) || "{}") } catch { return {} }
}

export function saveReviewed(root: string, map: Record<string, string>) {
  localStorage.setItem(`revu:reviewed:${root}`, JSON.stringify(map))
}
