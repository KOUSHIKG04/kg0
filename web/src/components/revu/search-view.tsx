"use client"

import * as React from "react"
import { CaseSensitiveIcon, ChevronRightIcon, Loader2Icon, RegexIcon, WholeWordIcon } from "lucide-react"

import { FileIcon } from "@/components/revu/file-icon"
import { api, splitPath } from "@/lib/revu"
import { cn } from "@/lib/utils"

type Match = { line: number; col: number; len: number; text: string; offset: number }
type Result = { path: string; matches: Match[] }

function Toggle({
  on,
  label,
  onClick,
  children,
}: {
  on: boolean
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "flex size-5 items-center justify-center rounded-xl text-muted-foreground hover:bg-hover",
        on && "bg-selected text-foreground outline-1 -outline-offset-1 outline-brand"
      )}
    >
      {children}
    </button>
  )
}

export function SearchView({
  root,
  onOpenAt,
}: {
  root: string | undefined
  onOpenAt: (path: string, line: number, col: number, len: number) => void
}) {
  const [query, setQuery] = React.useState("")
  const [opts, setOpts] = React.useState({ case: false, word: false, regex: false })
  const [state, setState] = React.useState<{ results: Result[]; truncated: boolean; error: string; busy: boolean }>({
    results: [],
    truncated: false,
    error: "",
    busy: false,
  })
  const [closed, setClosed] = React.useState<Set<string>>(new Set())

  React.useEffect(() => {
    if (!query) { setState({ results: [], truncated: false, error: "", busy: false }); return }
    let stale = false
    setState((s) => ({ ...s, busy: true }))
    const t = setTimeout(async () => {
      const qs = new URLSearchParams({ q: query, case: opts.case ? "1" : "0", word: opts.word ? "1" : "0", regex: opts.regex ? "1" : "0" })
      try {
        const r = await api<{ results: Result[]; truncated: boolean }>(`/api/search?${qs}`)
        if (!stale) { setState({ ...r, error: "", busy: false }); setClosed(new Set()) }
      } catch (e) {
        if (!stale) setState({ results: [], truncated: false, error: (e as Error).message, busy: false })
      }
    }, 250)
    return () => { stale = true; clearTimeout(t) }
  }, [query, opts, root])

  const total = state.results.reduce((n, r) => n + r.matches.length, 0)

  return (
    <div className="flex flex-col">
      <div className="px-3 pt-1 pb-2">
        <div className="flex h-7 items-center gap-0.5 rounded-sm border border-input bg-background pr-1 focus-within:border-brand">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            aria-label="Search in files"
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent px-2 text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
          />
          <Toggle on={opts.case} label="Match case" onClick={() => setOpts((o) => ({ ...o, case: !o.case }))}>
            <CaseSensitiveIcon className="size-4" />
          </Toggle>
          <Toggle on={opts.word} label="Match whole word" onClick={() => setOpts((o) => ({ ...o, word: !o.word }))}>
            <WholeWordIcon className="size-4" />
          </Toggle>
          <Toggle on={opts.regex} label="Use regular expression" onClick={() => setOpts((o) => ({ ...o, regex: !o.regex }))}>
            <RegexIcon className="size-4" />
          </Toggle>
        </div>
        <p className="mt-1.5 flex h-4 items-center gap-1.5 text-xs text-muted-foreground">
          {state.busy ? (
            <><Loader2Icon className="size-3 animate-spin" /> Searching</>
          ) : state.error ? (
            <span className="text-destructive">{state.error}</span>
          ) : query ? (
            total
              ? `${total}${state.truncated ? "+" : ""} result${total === 1 ? "" : "s"} in ${state.results.length} file${state.results.length === 1 ? "" : "s"}`
              : "No results found."
          ) : null}
        </p>
      </div>

      <ul>
        {state.results.map((r) => {
          const { dir, name } = splitPath(r.path)
          const open = !closed.has(r.path)
          return (
            <li key={r.path}>
              <button
                type="button"
                onClick={() => setClosed((c) => { const n = new Set(c); if (n.has(r.path)) n.delete(r.path); else n.add(r.path); return n })}
                className="flex h-[22px] w-full items-center gap-1.5 pr-3 pl-2 text-left text-[13px] hover:bg-hover"
                title={r.path}
              >
                <ChevronRightIcon className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-150", open && "rotate-90")} />
                <FileIcon name={name} />
                <span className="shrink-0 text-sidebar-foreground">{name}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-dim">{dir}</span>
                <span className="rounded-full bg-selected px-1.5 font-mono text-[10px] text-muted-foreground tabular-nums">{r.matches.length}</span>
              </button>
              {open && (
                <ul>
                  {r.matches.map((m) => (
                    <li key={`${m.line}:${m.col}`}>
                      <button
                        type="button"
                        onClick={() => onOpenAt(r.path, m.line, m.col, m.len)}
                        className="flex h-[22px] w-full items-center pr-3 pl-10 text-left font-mono text-xs whitespace-pre text-muted-foreground hover:bg-hover"
                        title={`Line ${m.line}`}
                      >
                        <span className="truncate">
                          {m.text.slice(0, m.offset).trimStart()}
                          <mark className="rounded-[2px] bg-brand/25 text-foreground">{m.text.slice(m.offset, m.offset + m.len)}</mark>
                          {m.text.slice(m.offset + m.len)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
