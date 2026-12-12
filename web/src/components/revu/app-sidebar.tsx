"use client"

// VS Code-style sidebar: an activity bar of views on the left and the active
// view's panel beside it. Built from the shadcn sidebar (nested-sidebar layout);
// clicking the active view's icon again collapses the panel to the bar.

import * as React from "react"
import {
  CheckIcon,
  ChevronRightIcon,
  ChevronsDownUpIcon,
  FilePenLineIcon,
  FilesIcon,
  FolderOpenIcon,
  FolderTreeIcon,
  GitBranchIcon,
  GitPullRequestIcon,
  HistoryIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SearchIcon,
  Settings2Icon,
  BoxIcon,
  KeyRoundIcon,
  XIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Button as KgButton } from "@/components/ui/kgcraft-button"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { Progress } from "@/components/ui/progress"
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { AiIcon } from "@/components/revu/ai-icon"
import { FileIcon } from "@/components/revu/file-icon"
import { FileTree, type Creating } from "@/components/revu/file-tree"
import { SearchView } from "@/components/revu/search-view"
import { StatusMark } from "@/components/revu/status-mark"
import { PR_URL, PROVIDERS, placeName, splitPath, workspaceKey, type Change, type Provider, type WorkspaceInfo } from "@/lib/revu"
import { ProviderMark } from "@/components/revu/provider-mark"
import { cn } from "@/lib/utils"

export type View = "explorer" | "search" | "scm" | "ai" | "history"

export const SIDEBAR_DEFAULT_WIDTH = 300 // px
const MIN_WIDTH = 220

// Drag the panel's right edge to resize, as in VS Code. Double-click resets the
// width; dragging far to the left hides the panel.
function ResizeHandle({ width, onWidthChange }: { width: number; onWidthChange: (w: number) => void }) {
  const { setOpen } = useSidebar()
  const max = () => Math.max(MIN_WIDTH, Math.min(800, window.innerWidth - 320))

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    document.documentElement.classList.add("revu-resizing")
    const move = (ev: PointerEvent) => {
      if (ev.clientX < 120) { setOpen(false); return }
      onWidthChange(Math.round(Math.min(max(), Math.max(MIN_WIDTH, ev.clientX))))
    }
    const up = () => {
      document.documentElement.classList.remove("revu-resizing")
      el.removeEventListener("pointermove", move)
      el.removeEventListener("pointerup", up)
      el.removeEventListener("pointercancel", up)
    }
    el.addEventListener("pointermove", move)
    el.addEventListener("pointerup", up)
    el.addEventListener("pointercancel", up)
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuenow={width}
      aria-valuemin={MIN_WIDTH}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      onPointerDown={onPointerDown}
      onDoubleClick={() => onWidthChange(SIDEBAR_DEFAULT_WIDTH)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault()
          const step = e.key === "ArrowLeft" ? -16 : 16
          onWidthChange(Math.min(max(), Math.max(MIN_WIDTH, width + step)))
        }
      }}
      className="absolute inset-y-0 right-0 z-20 w-1.5 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:right-0 after:w-0.5 after:bg-transparent after:transition-colors after:duration-150 hover:after:bg-brand focus-visible:after:bg-brand"
    />
  )
}

const ancestors = (p: string) => p.split("/").slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join("/"))

const VIEWS: { id: View; label: string; title: string; icon: React.ComponentType<{ className?: string }>; keys?: string[] }[] = [
  { id: "explorer", label: "Explorer", title: "Explorer", icon: FilesIcon, keys: ["Ctrl", "Shift", "E"] },
  { id: "search", label: "Search", title: "Search", icon: SearchIcon, keys: ["Ctrl", "Shift", "F"] },
  { id: "scm", label: "Source Control", title: "Source Control", icon: GitBranchIcon, keys: ["Ctrl", "Shift", "G"] },
  { id: "history", label: "History", title: "History", icon: HistoryIcon },
  { id: "ai", label: "kg0 AI", title: "kg0 AI", icon: AiIcon },
]

function PanelAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            onClick={onClick}
            className="flex size-[22px] items-center justify-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground [&_svg]:size-4"
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <p className="px-5 pt-3 pb-1 font-mono text-[11px] tracking-[0.06em] text-dim uppercase">{children}</p>
}

export function AppSidebar({
  ws,
  files,
  emptyDirs,
  changes,
  current,
  isReviewed,
  recentFolders,
  recentFiles,
  provider,
  onSelectProvider,
  model,
  keyed,
  onOpenFile,
  onOpenAt,
  onOpenFolder,
  onBrowseFolder,
  onCreate,
  onRefresh,
  onResetBaseline,
  onOpenSettings,
  width,
  onWidthChange,
}: {
  width: number
  onWidthChange: (width: number) => void
  ws: WorkspaceInfo | null
  files: string[]
  emptyDirs: string[]
  changes: Change[]
  current: string | null
  isReviewed: (c: Change) => boolean
  recentFolders: string[]
  recentFiles: string[]
  provider: Provider
  onSelectProvider: (provider: Provider) => void
  model: string
  keyed: Record<Provider, boolean>
  onOpenFile: (path: string) => void
  onOpenAt: (path: string, line: number, col: number, len: number) => void
  onOpenFolder: (root: string) => void
  onBrowseFolder: () => void
  onCreate: (path: string, kind: "file" | "folder") => Promise<void>
  onRefresh: () => void
  onResetBaseline: () => void
  onOpenSettings: () => void
}) {
  const { setOpen, state, isMobile } = useSidebar()
  const [view, setView] = React.useState<View>("explorer")
  const [expanded, setExpanded] = React.useState<string[]>([])
  const [creating, setCreating] = React.useState<Creating | null>(null)
  const [rootOpen, setRootOpen] = React.useState(true)

  // Reveal the open file in the explorer, as VS Code does.
  React.useEffect(() => {
    if (!current) return
    setExpanded((e) => {
      const need = ancestors(current).filter((a) => !e.includes(a))
      return need.length ? [...e, ...need] : e
    })
  }, [current])

  // A new folder starts collapsed.
  React.useEffect(() => { setExpanded([]); setCreating(null) }, [ws?.root])

  const show = (v: View) => setView(v)

  // VS Code's shortcuts for the views.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey) return
      const v = ({ E: "explorer", F: "search", G: "scm" } as Record<string, View>)[e.key.toUpperCase()]
      if (v) { e.preventDefault(); setView(v); setOpen(true) }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [setOpen])

  const startCreate = (kind: "file" | "folder") => {
    setRootOpen(true)
    setCreating({ kind, base: current ? splitPath(current).dir : "" })
  }

  const done = changes.filter(isReviewed).length

  const iconButton =
    "relative flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground focus-visible:outline-1 focus-visible:outline-brand [&_svg]:size-4"

  // Once a key is added, the AI doodle speaks up once per browser session, 10 to 20 seconds later.
  const hasKey = keyed[provider]
  const [nudge, setNudge] = React.useState<string | null>(null)
  const [aiTipOpen, setAiTipOpen] = React.useState({ bottom: false, right: false })
  React.useEffect(() => {
    if (!hasKey || sessionStorage.getItem("revu:nudged")) return
    let hide: ReturnType<typeof setTimeout>
    const show = setTimeout(() => {
      sessionStorage.setItem("revu:nudged", "1")
      setNudge("You can use me for review!!")
      hide = setTimeout(() => setNudge(null), 4000)
    }, 10000 + Math.random() * 10000)
    return () => { clearTimeout(show); clearTimeout(hide) }
  }, [hasKey])

  const viewTabs = (side: "bottom" | "right") =>
    VIEWS.map((v) => (
            <Tooltip
              key={v.id}
              {...(v.id === "ai" ? {
                open: aiTipOpen[side] || (nudge !== null && (side === "right") === (state === "collapsed")),
                onOpenChange: (o: boolean) => setAiTipOpen((t) => ({ ...t, [side]: o })),
              } : {})}
            >
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === v.id}
                    aria-label={v.label}
                    onClick={() => { show(v.id); setOpen(true) }}
                    className={cn(
                      iconButton,
                      view === v.id && "text-foreground",
                      v.id === "ai" && side === "bottom" && "ml-auto"
                    )}
                  />
                }
              >
                <v.icon />
                {v.id === "scm" && changes.length > 0 && (
                  <span className="pointer-events-none absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 font-mono text-[9px] leading-none text-primary-foreground tabular-nums">
                    {changes.length > 99 ? "99+" : changes.length}
                  </span>
                )}
              </TooltipTrigger>
              <TooltipContent side={side}>
                {v.id === "ai" && nudge ? <span className="whitespace-nowrap">{nudge}</span> : (
                  <>
                    {v.label}
                    {v.keys && <KbdGroup>{v.keys.map((k) => <Kbd key={k}>{k}</Kbd>)}</KbdGroup>}
                  </>
                )}
              </TooltipContent>
            </Tooltip>
          ))

  return (
    <>
      {/* With the sidebar closed, a slim rail keeps the views at hand. */}
      {state === "collapsed" && !isMobile && (
        <nav aria-label="Views" className="flex w-12 shrink-0 flex-col items-center gap-1 border-r bg-sidebar py-2.5">
          <div role="tablist" aria-orientation="vertical" className="flex flex-col items-center gap-1">
            {viewTabs("right")}
          </div>
        </nav>
      )}
    <Sidebar collapsible="offcanvas" className="overflow-hidden">
      <ResizeHandle width={width} onWidthChange={onWidthChange} />

      {/* ---------- view switcher: small icons along the top ---------- */}
      <SidebarHeader className="h-12 shrink-0 flex-row items-center gap-0.5 border-b px-2 py-0">
        <div role="tablist" aria-label="Views" className="flex flex-1 items-center gap-0.5">
          {viewTabs("bottom")}
        </div>
      </SidebarHeader>

        <SidebarContent className="gap-0">
          {/* Explorer */}
          {view === "explorer" && (
            <div className="group/explorer pt-2">
              <div className="flex h-[22px] items-center pr-2">
                <button
                  type="button"
                  onClick={() => setRootOpen(!rootOpen)}
                  className="flex h-full min-w-0 flex-1 items-center gap-0.5 pl-1 text-left text-[11px] font-bold tracking-[0.02em] text-sidebar-foreground uppercase"
                  title={ws?.root}
                >
                  <ChevronRightIcon className={cn("size-4 shrink-0 transition-transform duration-150", rootOpen && "rotate-90")} />
                  <span className="truncate">{ws ? placeName(workspaceKey(ws)) : "No folder"}</span>
                </button>
                <div className="flex items-center opacity-0 transition-opacity duration-150 group-focus-within/explorer:opacity-100 group-hover/explorer:opacity-100">
                  <PanelAction label="New File…" onClick={() => startCreate("file")}><FilePenLineIcon /></PanelAction>
                  <PanelAction label="New Folder…" onClick={() => startCreate("folder")}><FolderTreeIcon /></PanelAction>
                  <PanelAction label="Refresh Explorer" onClick={onRefresh}><RefreshCwIcon /></PanelAction>
                  <PanelAction label="Collapse Folders in Explorer" onClick={() => setExpanded([])}><ChevronsDownUpIcon /></PanelAction>
                </div>
              </div>
              {rootOpen && (
                <FileTree
                  files={files}
                  emptyDirs={emptyDirs}
                  changes={changes}
                  current={current}
                  expanded={expanded}
                  onExpandedChange={setExpanded}
                  onOpen={onOpenFile}
                  creating={creating}
                  onCancelCreate={() => setCreating(null)}
                  onCreate={async (path) => {
                    const kind = creating!.kind
                    await onCreate(path, kind)
                    setCreating(null)
                    setExpanded((e) => [...new Set([...e, ...ancestors(path), ...(kind === "folder" ? [path] : [])])])
                  }}
                />
              )}
            </div>
          )}

          {/* Search */}
          {view === "search" && <SearchView root={ws?.root} onOpenAt={onOpenAt} />}

          {/* Source control: the changes to review */}
          {view === "scm" && (
            <div>
              <div className="space-y-1.5 px-5 pt-2 pb-3">
                {ws?.pr && (
                  <a
                    href={ws.pr.url}
                    target="_blank"
                    rel="noreferrer"
                    title="Open on GitHub"
                    className="flex items-start gap-1.5 rounded-md border bg-card px-2.5 py-2 text-[13px] leading-snug text-sidebar-foreground transition-colors hover:bg-accent"
                  >
                    <GitPullRequestIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate" title={`#${ws.pr.number} ${ws.pr.title}`}>
                        <span className="text-muted-foreground">#{ws.pr.number}</span> {ws.pr.title}
                      </span>
                      <span
                        className="block truncate font-mono text-[11px] text-dim"
                        title={`${ws.pr.author ? `${ws.pr.author} · ` : ""}${ws.pr.headRef} → ${ws.pr.baseRef} · ${ws.pr.state}`}
                      >
                        {ws.pr.author ? `${ws.pr.author} · ` : ""}{ws.pr.headRef} → {ws.pr.baseRef} · {ws.pr.state}
                      </span>
                    </span>
                  </a>
                )}
                <div className="flex items-center gap-0.5 rounded-md border bg-card py-1 pr-1 pl-2.5">
                  {(() => {
                    const note = ws?.pr
                      ? `Compared to ${ws.pr.baseRef ?? "the target branch"}, where the PR branched off`
                      : ws?.isGit
                      ? ws.hasHead ? "Compared to the last commit" : "Git repo with no commits yet"
                      : ws
                        ? `Compared to the snapshot from ${new Date(ws.snapshotAt ?? 0).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                        : ""
                    return <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={note}>{note}</p>
                  })()}
                  {ws && !ws.isGit && (
                    <PanelAction label="Reset baseline" onClick={onResetBaseline}><RotateCcwIcon /></PanelAction>
                  )}
                  <PanelAction label="Refresh" onClick={onRefresh}><RefreshCwIcon /></PanelAction>
                </div>
                {changes.length > 0 && (
                  <>
                    <div className="flex items-baseline justify-between">
                      <span className="font-mono text-[11px] tracking-[0.06em] text-dim uppercase">Reviewed</span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{done}/{changes.length}</span>
                    </div>
                    <Progress value={(100 * done) / changes.length} className="h-0.5" />
                  </>
                )}
              </div>
              <p className="flex h-[22px] items-center gap-1 pl-2 text-[11px] font-bold tracking-[0.02em] text-sidebar-foreground uppercase">
                <ChevronRightIcon className="size-4 rotate-90" /> Changes
                <span className="ml-auto mr-3 rounded-full bg-selected px-1.5 font-mono text-[10px] font-normal text-muted-foreground">{changes.length}</span>
              </p>
              {changes.length ? (
                <ul>
                  {changes.map((c) => {
                    const { dir, name } = splitPath(c.path)
                    const reviewed = isReviewed(c)
                    return (
                      <li key={c.path}>
                        <button
                          type="button"
                          title={c.path}
                          onClick={() => onOpenFile(c.path)}
                          data-selected={current === c.path ? "" : undefined}
                          className="flex h-[22px] w-full items-center gap-1.5 pr-3 pl-6 text-left text-[13px] text-sidebar-foreground outline-none hover:bg-hover focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-brand data-selected:bg-selected data-selected:text-foreground"
                        >
                          <FileIcon name={name} />
                          <span className={cn("shrink-0", reviewed && "text-dim line-through decoration-dim/60")}>{name}</span>
                          <span className="min-w-0 flex-1 truncate text-xs text-dim">{dir}</span>
                          {reviewed && <CheckIcon className="size-3.5 shrink-0 text-muted-foreground" aria-label="Reviewed" />}
                          <StatusMark status={c.status} />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="px-6 py-1 text-xs leading-relaxed text-muted-foreground">
                  No changes yet. Edited files show up here right away.
                </p>
              )}
            </div>
          )}

          {/* AI */}
          {view === "ai" && (
            <div className="@container space-y-3 px-3 pt-3">
              <div role="radiogroup" aria-label="AI provider" className="grid grid-cols-5 gap-1.5">
                {PROVIDERS.map((p) => (
                  <Tooltip key={p.value}>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          role="radio"
                          aria-checked={provider === p.value}
                          aria-label={p.label}
                          onClick={() => onSelectProvider(p.value)}
                          className={cn(
                            "relative flex h-9 min-w-0 items-center justify-center rounded-md border text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground focus-visible:outline-1 focus-visible:outline-brand",
                            provider === p.value && "border-foreground/40 bg-selected text-foreground"
                          )}
                        />
                      }
                    >
                      <ProviderMark provider={p.value} />
                      {keyed[p.value] && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-muted-foreground" />}
                    </TooltipTrigger>
                    <TooltipContent>{p.label}{keyed[p.value] ? " · key added" : ""}</TooltipContent>
                  </Tooltip>
                ))}
              </div>

              <div className="@container flex items-stretch gap-2">
              <div className="flex shrink-0 items-center gap-1 rounded-lg border p-1.5">
                {[
                  {
                    key: "provider",
                    ok: true,
                    icon: <ProviderMark provider={provider} />,
                    tip: PROVIDERS.find((p) => p.value === provider)?.label,
                  },
                  {
                    key: "model",
                    ok: Boolean(model),
                    icon: <BoxIcon className="size-4" />,
                    tip: model ? `Model: ${model}` : "No model chosen",
                  },
                  {
                    key: "key",
                    ok: keyed[provider],
                    icon: <KeyRoundIcon className="size-4" />,
                    tip: keyed[provider] ? "Key added" : "No key added yet",
                  },
                ].map((item) => (
                  <Tooltip key={item.key}>
                    <TooltipTrigger
                      render={
                        <span
                          role="img"
                          aria-label={item.tip}
                          className={cn(
                            "relative flex size-8 items-center justify-center rounded-md",
                            item.ok ? "text-foreground" : "text-dim"
                          )}
                        />
                      }
                    >
                      {item.icon}
                      {item.key !== "provider" &&
                        (item.ok ? (
                          <CheckIcon className="absolute right-0.5 bottom-0.5 size-3 rounded-full bg-sidebar p-px text-foreground" />
                        ) : (
                          <XIcon className="absolute right-0.5 bottom-0.5 size-3 rounded-full bg-sidebar p-px text-dim" />
                        ))}
                    </TooltipTrigger>
                    <TooltipContent>{item.tip}</TooltipContent>
                  </Tooltip>
                ))}
              </div>
              <Button
                variant="outline"
                aria-label="AI settings"
                title="AI settings"
                className="h-auto min-w-0 flex-1 overflow-hidden px-2 text-[13px]"
                onClick={onOpenSettings}
              >
                <Settings2Icon />
                <span className="hidden truncate @min-[15rem]:inline">AI settings</span>
              </Button>
              </div>
              <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                <p>Select code in the editor and press <KbdGroup><Kbd>Ctrl</Kbd><Kbd>K</Kbd></KbdGroup> to ask for a change.</p>
                <p>The AI reads the related files in this folder first. The change shows as a diff that you keep or undo.</p>
              </div>
            </div>
          )}

          {/* History */}
          {view === "history" && (
            <div className="pb-2">
              <SectionLabel>Recent files</SectionLabel>
              {recentFiles.length ? (
                <ul>
                  {recentFiles.map((p) => {
                    const { dir, name } = splitPath(p)
                    return (
                      <li key={p}>
                        <button
                          type="button"
                          title={p}
                          onClick={() => onOpenFile(p)}
                          className="flex h-[22px] w-full items-center gap-1.5 px-5 text-left text-[13px] text-sidebar-foreground hover:bg-hover"
                        >
                          <FileIcon name={name} />
                          <span className="shrink-0">{name}</span>
                          <span className="min-w-0 flex-1 truncate text-xs text-dim">{dir}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="px-5 text-xs text-muted-foreground">Files you open show up here.</p>
              )}

              <SectionLabel>Recent folders</SectionLabel>
              <ul>
                {recentFolders.map((root) => (
                  <li key={root}>
                    <button
                      type="button"
                      title={root}
                      onClick={() => onOpenFolder(root)}
                      className="flex h-[22px] w-full items-center gap-1.5 px-5 text-left text-[13px] text-sidebar-foreground hover:bg-hover"
                    >
                      {PR_URL.test(root)
                        ? <GitPullRequestIcon className="size-4 shrink-0 text-muted-foreground" />
                        : <FolderOpenIcon className="size-4 shrink-0 text-muted-foreground" />}
                      <span className="shrink-0">{placeName(root)}</span>
                      <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-dim">{root}</span>
                      {ws && workspaceKey(ws) === root && <CheckIcon className="size-3.5 shrink-0 text-muted-foreground" />}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="px-5 pt-2">
                <KgButton variant="outline" size="sm" className="h-7 w-full gap-1.5 text-xs [&_svg]:size-4 [&_svg]:shrink-0" onClick={onBrowseFolder}>
                  <FolderOpenIcon /> Open another folder
                </KgButton>
              </div>
            </div>
          )}
        </SidebarContent>

    </Sidebar>
    </>
  )
}
