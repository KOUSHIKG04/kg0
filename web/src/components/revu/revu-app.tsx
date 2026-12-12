"use client"

import * as React from "react"
import type * as Monaco from "monaco-editor"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  Columns2Icon,
  FoldVerticalIcon,
  FolderOpenIcon,
  GlobeIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
  Loader2Icon,
  RefreshCwIcon,
  RotateCcwIcon,
  SquareSplitVerticalIcon,
  TriangleAlertIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Button as KgButton } from "@/components/ui/kgcraft-button"
import { Input } from "@/components/ui/input"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { Textarea } from "@/components/ui/textarea"
import { Toaster, toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { AiIcon } from "@/components/revu/ai-icon"
import { AppSidebar, SIDEBAR_DEFAULT_WIDTH } from "@/components/revu/app-sidebar"
import { useConfirm } from "@/components/revu/confirm-dialog"
import { FileTree } from "@/components/revu/file-tree"
import { SettingsDialog } from "@/components/revu/settings-dialog"
import { defineRevuTheme, languageFor, loadMonaco, type MonacoApi } from "@/lib/monaco"
import {
  PROVIDERS,
  PR_URL,
  placeName,
  workspaceKey,
  api,
  loadReviewed,
  loadSettings,
  saveReviewed,
  saveSettings,
  STATUS_LABEL,
  splitPath,
  type AiSettings,
  type Change,
  type FileData,
  type Provider,
  type WorkspaceInfo,
} from "@/lib/revu"


type Current = { path: string; deleted: boolean }
type Models = { original: Monaco.editor.ITextModel; modified: Monaco.editor.ITextModel; savedVersion: number }
type AiPending = {
  range: Monaco.Selection
  whole: boolean
  version: number
  decorations: Monaco.editor.IEditorDecorationsCollection
  abort?: AbortController
}
type AiBox = { scope: string; top: number; left: number; busy: boolean; error: string; mode: "edit" | "explain"; answer: string }

function Hint({ label, keys, children }: { label: string; keys?: string[]; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>
        {label}
        {keys && (
          <KbdGroup>
            {keys.map((k) => <Kbd key={k}>{k}</Kbd>)}
          </KbdGroup>
        )}
      </TooltipContent>
    </Tooltip>
  )
}

export function RevuApp() {
  const [ws, setWs] = React.useState<WorkspaceInfo | null>(null)
  const [files, setFiles] = React.useState<string[]>([])
  const [changes, setChanges] = React.useState<Change[]>([])
  const [current, setCurrent] = React.useState<Current | null>(null)
  const [dirty, setDirty] = React.useState(false)
  const [hasDiff, setHasDiff] = React.useState(false)
  const [reviewed, setReviewed] = React.useState<Record<string, string>>({})
  const [sideBySide, setSideBySide] = React.useState(true)
  const [beforeWidth, setBeforeWidth] = React.useState(0)
  const [fold, setFold] = React.useState(false)
  const [folderInput, setFolderInput] = React.useState("")
  const [settings, setSettings] = React.useState<AiSettings | null>(null)
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const [aiBox, setAiBox] = React.useState<AiBox | null>(null)
  const [aiInput, setAiInput] = React.useState("")
  const [aiResult, setAiResult] = React.useState<string[] | null>(null)
  const [conflict, setConflict] = React.useState(false)
  const [theme, setTheme] = React.useState<"light" | "dark">("dark")
  const [recentFolders, setRecentFolders] = React.useState<string[]>([])
  const [recentFiles, setRecentFiles] = React.useState<string[]>([])
  const [emptyDirs, setEmptyDirs] = React.useState<string[]>([])
  const [sidebarWidth, setSidebarWidth] = React.useState(SIDEBAR_DEFAULT_WIDTH)
  const folderInputRef = React.useRef<HTMLInputElement>(null)
  const [editorError, setEditorError] = React.useState("")
  const { confirm, dialog: confirmDialog } = useConfirm()

  const hostRef = React.useRef<HTMLDivElement>(null)
  const monacoRef = React.useRef<MonacoApi | null>(null)
  const diffRef = React.useRef<Monaco.editor.IStandaloneDiffEditor | null>(null)
  const modelsRef = React.useRef<Models | null>(null)
  const aiRef = React.useRef<AiPending | null>(null)
  const savingRef = React.useRef(false)

  // Event handlers registered once (Monaco actions, the event stream) read the latest state from here.
  const live = React.useRef({ ws, files, changes, current, settings })
  live.current = { ws, files, changes, current, settings }

  const isChanged = (path: string) => live.current.changes.some((c) => c.path === path)
  const isDirtyNow = () => {
    const m = modelsRef.current
    return Boolean(m && m.modified.getAlternativeVersionId() !== m.savedVersion)
  }
  const isReviewed = (c: Change) => reviewed[c.path] === c.v
  const modifiedEditor = () => diffRef.current!.getModifiedEditor()

  /* ---------- workspace ---------- */
  async function refreshChanges() {
    const r = await api<{ changes: Change[] }>("/api/changes")
    live.current.changes = r.changes
    setChanges(r.changes)
    return r.changes
  }

  async function loadWorkspace() {
    const info = await api<WorkspaceInfo>("/api/workspace")
    setWs(info)
    setFolderInput(workspaceKey(info))
    setReviewed(loadReviewed(info.root))
    document.title = `kg0 · ${placeName(workspaceKey(info))}`
    closeFile()
    await Promise.all([reloadFiles(), refreshChanges()])
  }

  async function reloadFiles() {
    const r = await api<{ files: string[]; emptyDirs: string[] }>("/api/files")
    setFiles(r.files)
    setEmptyDirs(r.emptyDirs ?? [])
  }

  /* ---------- editor ---------- */
  function cancelAi() {
    aiRef.current?.abort?.abort()
    aiRef.current?.decorations.clear()
    aiRef.current = null
    setAiBox(null)
  }

  function closeFile() {
    const m = modelsRef.current
    if (m) {
      diffRef.current?.setModel(null)
      m.original.dispose()
      m.modified.dispose()
    }
    modelsRef.current = null
    cancelAi()
    setCurrent(null)
    setDirty(false)
    setAiResult(null)
    setConflict(false)
  }

  async function openFile(path: string, force = false) {
    const monaco = monacoRef.current
    const diff = diffRef.current
    if (!monaco || !diff) return
    const cur = live.current.current
    if (!force && cur?.path === path) return
    if (!force && isDirtyNow()) {
      const ok = await confirm({
        title: "Discard unsaved changes?",
        description: `Your edits to ${cur?.path} haven't been saved.`,
        confirmLabel: "Discard",
        destructive: true,
      })
      if (!ok) return
    }
    let f: FileData
    try { f = await api<FileData>(`/api/file?path=${encodeURIComponent(path)}`) } catch (e) {
      toast.error((e as Error).message)
      return
    }
    if (f.binary || f.tooLarge) {
      toast.info(`${splitPath(path).name} can't be shown`, { description: f.binary ? "It's a binary file." : "It's too large." })
      return
    }
    const view = cur?.path === path ? diff.getModifiedEditor().saveViewState() : null
    closeFile()
    const lang = languageFor(monaco, path)
    // An unchanged file is its own baseline, so any edit made here shows up as a diff right away.
    const baseText = f.baseExists ? (f.base ?? "") : f.exists && !isChanged(path) ? (f.content ?? "") : ""
    const original = monaco.editor.createModel(baseText, lang)
    const modified = monaco.editor.createModel(f.content ?? "", lang)
    modelsRef.current = { original, modified, savedVersion: modified.getAlternativeVersionId() }
    diff.setModel({ original, modified })
    diff.getModifiedEditor().updateOptions({ readOnly: !f.exists })
    if (view) diff.getModifiedEditor().restoreViewState(view)
    modified.onDidChangeContent(() => setDirty(isDirtyNow()))
    const next = { path, deleted: !f.exists }
    live.current.current = next
    setCurrent(next)
    diff.getModifiedEditor().focus()
  }

  // Re-read the open file after something else changed it (an agent, git, another editor).
  async function reloadCurrent() {
    const cur = live.current.current
    const m = modelsRef.current
    const monaco = monacoRef.current
    if (!cur || !m || !monaco) return
    let f: FileData
    try { f = await api<FileData>(`/api/file?path=${encodeURIComponent(cur.path)}`) } catch { return }
    if (live.current.current?.path !== cur.path) return
    const lf = (s: string | null) => (s ?? "").replace(/\r\n/g, "\n")
    const disk = lf(f.content)
    const base = f.baseExists ? lf(f.base) : isChanged(cur.path) ? "" : disk
    if (lf(m.original.getValue()) !== base) m.original.setValue(base)
    const mine = m.modified.getValue(monaco.editor.EndOfLinePreference.LF)
    if (mine === disk && f.exists === !cur.deleted) return
    if (isDirtyNow()) { setConflict(true); return }
    await openFile(cur.path, true)
  }

  async function save() {
    const cur = live.current.current
    const m = modelsRef.current
    if (!cur || !m || !isDirtyNow() || savingRef.current) return
    savingRef.current = true
    try {
      const version = m.modified.getAlternativeVersionId()
      await api("/api/file", { method: "PUT", body: { path: cur.path, content: m.modified.getValue() } })
      m.savedVersion = version
      setDirty(isDirtyNow())
      setConflict(false)
      await refreshChanges()
    } catch (e) {
      toast.error("Save failed", { description: (e as Error).message })
    } finally {
      savingRef.current = false
    }
  }

  async function revert() {
    const cur = live.current.current
    const change = cur && live.current.changes.find((c) => c.path === cur.path)
    if (!cur || !change) return
    const isNew = change.status === "A"
    const ok = await confirm({
      title: isNew ? "Delete this new file?" : "Revert this file?",
      description: isNew
        ? `${cur.path} is new, so reverting deletes it.`
        : `${cur.path} goes back to ${live.current.ws?.pr ? "the pull request's base" : live.current.ws?.isGit ? "the last commit" : "the baseline snapshot"}. All changes in it are lost.`,
      confirmLabel: isNew ? "Delete file" : "Revert",
      destructive: true,
    })
    if (!ok) return
    try {
      await api("/api/revert", { method: "POST", body: { path: cur.path } })
      closeFile()
      await refreshChanges()
      if (!isNew) await openFile(cur.path, true)
      toast.success(isNew ? "File deleted" : "File reverted")
    } catch (e) {
      toast.error("Revert failed", { description: (e as Error).message })
    }
  }

  function step(dir: number) {
    const list = live.current.changes
    if (!list.length) return
    const idx = live.current.current ? list.findIndex((c) => c.path === live.current.current!.path) : -1
    const next = list[Math.max(0, Math.min(list.length - 1, idx + dir))]
    if (next) void openFile(next.path)
  }

  function toggleReviewed(on: boolean) {
    const cur = live.current.current
    const change = cur && live.current.changes.find((c) => c.path === cur.path)
    if (!change || !live.current.ws) return
    const map = { ...reviewed }
    if (on) map[change.path] = change.v
    else delete map[change.path]
    setReviewed(map)
    saveReviewed(live.current.ws.root, map)
    if (on) {
      const next = live.current.changes.find((c) => c.path !== change.path && map[c.path] !== c.v)
      if (next) void openFile(next.path)
    }
  }

  /* ---------- AI edit ---------- */
  function openAiBox() {
    const cur = live.current.current
    const m = modelsRef.current
    if (!cur || !m || cur.deleted) return
    const st = live.current.settings
    if (!st?.[st.provider].key) {
      toast.info("Add an API key to use kg0 AI", {
        description: "Add your own key in Settings, then ask again.",
        action: { label: "Open settings", onAction: () => setSettingsOpen(true) },
      })
      return
    }
    const ed = modifiedEditor()
    const sel = ed.getSelection()
    if (!sel) return
    cancelAi()
    const whole = sel.isEmpty()
    const decorations = ed.createDecorationsCollection(
      whole ? [] : [{ range: sel, options: { className: "revu-ai-range", isWholeLine: false } }]
    )
    aiRef.current = { range: sel, whole, version: m.modified.getAlternativeVersionId(), decorations }
    const rect = ed.getDomNode()!.getBoundingClientRect()
    const pos = ed.getScrolledVisiblePosition(whole ? ed.getPosition()! : sel.getEndPosition()) ?? { top: 0, height: 20 }
    const top = Math.max(rect.top + 8, Math.min(window.innerHeight - 190, rect.top + pos.top + pos.height + 8))
    // Keep the whole box inside the window, even when the editor sits at the far right.
    const left = Math.max(8, Math.min(window.innerWidth - Math.min(540, window.innerWidth - 16) - 8, rect.left + 56))
    setAiBox((b) => ({
      scope: whole ? "Whole file" : `Lines ${sel.startLineNumber}–${sel.endLineNumber}`,
      top,
      left,
      busy: false,
      error: "",
      mode: b?.mode ?? "edit",
      answer: "",
    }))
  }

  async function runAi() {
    const cur = live.current.current
    const m = modelsRef.current
    const pending = aiRef.current
    const s = live.current.settings
    const instruction = aiInput.trim()
    if (!cur || !m || !pending || !instruction || !s) return
    const p = s[s.provider]
    if ((!p.key && s.provider !== "compatible") || !p.model) { setSettingsOpen(true); return }

    const content = m.modified.getValue()
    const start = pending.whole ? 0 : m.modified.getOffsetAt(pending.range.getStartPosition())
    const end = pending.whole ? content.length : m.modified.getOffsetAt(pending.range.getEndPosition())
    pending.abort = new AbortController()
    const mode = aiBox?.mode ?? "edit"
    setAiBox((b) => b && { ...b, busy: true, error: "", answer: "" })
    try {
      const r = await api<{ replacement: string; answer: string; contextFiles: string[] }>("/api/ai/edit", {
        method: "POST",
        signal: pending.abort.signal,
        body: {
          path: cur.path, content, start, end, whole: pending.whole, instruction, mode,
          provider: s.provider, apiKey: p.key, model: p.model, baseUrl: p.baseUrl,
        },
      })
      if (aiRef.current !== pending || modelsRef.current !== m) return
      if (mode === "explain") {
        // Explain only answers: the file is left as it is and the box stays open for follow-ups.
        setAiBox((b) => b && { ...b, busy: false, answer: r.answer })
        return
      }
      if (m.modified.getAlternativeVersionId() !== pending.version) {
        throw new Error("The file changed while the AI was working. Try again.")
      }
      const ed = modifiedEditor()
      ed.pushUndoStop()
      ed.executeEdits("revu-ai", [{
        range: pending.whole ? m.modified.getFullModelRange() : pending.range,
        text: r.replacement,
        forceMoveMarkers: true,
      }])
      ed.pushUndoStop()
      cancelAi()
      setAiInput("")
      setAiResult(r.contextFiles)
      ed.focus()
    } catch (e) {
      if ((e as Error).name === "AbortError") return
      setAiBox((b) => b && { ...b, busy: false, error: (e as Error).message })
    }
  }

  // Monaco actions and the event stream are registered once; they call through this ref.
  const actions = React.useRef({ openAiBox, save, reloadCurrent, refreshChanges, loadWorkspace, reloadFiles, step })
  actions.current = { openAiBox, save, reloadCurrent, refreshChanges, loadWorkspace, reloadFiles, step }

  /* ---------- setup ---------- */
  React.useEffect(() => {
    setSettings(loadSettings())
    setSideBySide(localStorage.getItem("revu:sideBySide") !== "false")
    const savedWidth = Number(localStorage.getItem("revu:sidebarWidth"))
    if (savedWidth > 0) setSidebarWidth(savedWidth)
    const startTheme = document.documentElement.classList.contains("dark") ? "dark" : "light"
    setTheme(startTheme)
    let disposed = false
    loadMonaco()
      .then((monaco) => {
        if (disposed || !hostRef.current) return
        monacoRef.current = monaco
        defineRevuTheme(monaco)
        const diff = monaco.editor.createDiffEditor(hostRef.current, {
          theme: startTheme === "dark" ? "revu-dark" : "revu-light",
          automaticLayout: true,
          originalEditable: false,
          renderMarginRevertIcon: true,
          ignoreTrimWhitespace: false,
          // Keep side by side when chosen, even in a narrow window; the toggle switches to inline.
          useInlineViewWhenSpaceIsLimited: false,
          minimap: { enabled: false },
          fontSize: 13,
          lineHeight: 20,
          fontFamily: "var(--font-jetbrains-mono), ui-monospace, Consolas, monospace",
          fontLigatures: false,
          padding: { top: 10 },
          scrollBeyondLastLine: false,
          renderOverviewRuler: true,
          smoothScrolling: true,
          cursorBlinking: "smooth",
        })
        diffRef.current = diff
        void document.fonts.ready.then(() => monaco.editor.remeasureFonts())
        diff.onDidUpdateDiff(() => setHasDiff((diff.getLineChanges() ?? []).length > 0))
        diff.getOriginalEditor().onDidLayoutChange((l) => setBeforeWidth(l.width))
        const ed = diff.getModifiedEditor()
        ed.addAction({
          id: "revu.ai", label: "Ask AI to change this…",
          keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK],
          contextMenuGroupId: "navigation", contextMenuOrder: 0,
          run: () => actions.current.openAiBox(),
        })
        ed.addAction({
          id: "revu.save", label: "Save file",
          keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
          run: () => { void actions.current.save() },
        })
        return actions.current.loadWorkspace()
      })
      .catch((e) => setEditorError((e as Error).message))

    let timer: ReturnType<typeof setTimeout> | undefined
    const events = new EventSource("/api/events")
    events.onmessage = (e) => {
      const msg = JSON.parse(e.data) as { type: string; paths?: string[] }
      if (msg.type === "root") { void actions.current.loadWorkspace(); return }
      if (msg.type !== "fs" || !msg.paths) return
      const paths = msg.paths
      clearTimeout(timer)
      timer = setTimeout(() => {
        void actions.current.refreshChanges().catch(() => {})
        if (paths.some((p) => !p.startsWith(".git/"))) void actions.current.reloadFiles().catch(() => {})
      }, 150)
      const cur = live.current.current
      if (cur && paths.some((p) => p === "*" || p === cur.path || p.startsWith(".git/"))) {
        setTimeout(() => { void actions.current.reloadCurrent() }, 200)
      }
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "ArrowDown") { e.preventDefault(); actions.current.step(1) }
      if (e.altKey && e.key === "ArrowUp") { e.preventDefault(); actions.current.step(-1) }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void actions.current.save() }
    }
    const onUnload = (e: BeforeUnloadEvent) => {
      const m = modelsRef.current
      if (m && m.modified.getAlternativeVersionId() !== m.savedVersion) e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("beforeunload", onUnload)
    return () => {
      disposed = true
      events.close()
      clearTimeout(timer)
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("beforeunload", onUnload)
      diffRef.current?.dispose()
      diffRef.current = null
    }
  }, [])

  React.useEffect(() => {
    diffRef.current?.updateOptions({
      renderSideBySide: sideBySide && hasDiff,
      hideUnchangedRegions: { enabled: fold && hasDiff },
    })
  }, [sideBySide, fold, hasDiff, current])

  /* ---------- derived ---------- */
  const change = current ? changes.find((c) => c.path === current.path) : undefined
  const idx = current ? changes.findIndex((c) => c.path === current.path) : -1
  const doneCount = changes.filter(isReviewed).length
  const model = settings ? settings[settings.provider].model : ""
  const { dir: curDir, name: curName } = current ? splitPath(current.path) : { dir: "", name: "" }

  async function openFolderAt(path: string) {
    if (isDirtyNow()) {
      const ok = await confirm({
        title: "Discard unsaved changes?",
        description: "Opening another folder closes the current file.",
        confirmLabel: "Discard",
        destructive: true,
      })
      if (!ok) return
    }
    const isPr = PR_URL.test(path)
    const loading = isPr ? toast.loading("Fetching pull request…", { description: "The first time, this clones the repository." }) : null
    try {
      await api("/api/open", { method: "POST", body: { path } })
      await loadWorkspace()
    } catch (err) {
      toast.error(isPr ? "Couldn't open pull request" : "Couldn't open folder", { description: (err as Error).message })
    } finally {
      if (loading) toast.dismiss(loading)
    }
  }

  async function resetBaseline() {
    const ok = await confirm({
      title: "Reset the baseline?",
      description: "The files as they are now become the new baseline, and the change list is cleared.",
      confirmLabel: "Reset baseline",
    })
    if (!ok) return
    await api("/api/snapshot", { method: "POST", body: {} })
    await loadWorkspace()
  }

  // Remember recently opened folders for the folder switcher.
  React.useEffect(() => {
    if (!ws?.root) return
    const key = workspaceKey(ws)
    let list: string[] = []
    try { list = JSON.parse(localStorage.getItem("revu:recent") || "[]") } catch { /* ignore */ }
    list = [key, ...list.filter((r) => r !== key)].slice(0, 6)
    localStorage.setItem("revu:recent", JSON.stringify(list))
    setRecentFolders(list)
    try { setRecentFiles(JSON.parse(localStorage.getItem(`revu:recentFiles:${ws.root}`) || "[]")) } catch { setRecentFiles([]) }
  }, [ws?.root, ws?.pr?.url])

  // Remember recently opened files per folder, for the History view.
  React.useEffect(() => {
    if (!ws?.root || !current?.path) return
    const path = current.path
    setRecentFiles((prev) => {
      const list = [path, ...prev.filter((p) => p !== path)].slice(0, 12)
      localStorage.setItem(`revu:recentFiles:${ws.root}`, JSON.stringify(list))
      return list
    })
  }, [ws?.root, current?.path])

  async function createEntry(path: string, kind: "file" | "folder") {
    await api("/api/create", { method: "POST", body: { path, kind } })
    await reloadFiles()
    if (kind === "file") await openFile(path)
  }

  async function openAt(path: string, line: number, col: number, len: number) {
    await openFile(path)
    if (live.current.current?.path !== path || !diffRef.current) return
    const ed = modifiedEditor()
    ed.revealLineInCenter(line)
    ed.setSelection({ startLineNumber: line, startColumn: col, endLineNumber: line, endColumn: col + len })
    ed.focus()
  }

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark"
    document.documentElement.classList.toggle("dark", next === "dark")
    document.documentElement.style.colorScheme = next
    localStorage.setItem("revu:theme", next)
    monacoRef.current?.editor.setTheme(next === "dark" ? "revu-dark" : "revu-light")
    setTheme(next)
  }

  return (
    <SidebarProvider
      style={{ "--sidebar-width": `${sidebarWidth}px` } as React.CSSProperties}
      className="h-svh min-h-0 overflow-hidden bg-background text-foreground"
    >
      <AppSidebar
        ws={ws}
        files={files}
        emptyDirs={emptyDirs}
        changes={changes}
        current={current?.path ?? null}
        isReviewed={isReviewed}
        recentFolders={recentFolders}
        recentFiles={recentFiles}
        provider={settings?.provider ?? "anthropic"}
        onSelectProvider={(provider) => {
          if (!settings) return
          const next = { ...settings, provider }
          setSettings(next)
          saveSettings(next)
        }}
        model={model}
        keyed={Object.fromEntries(PROVIDERS.map((p) => [p.value, Boolean(settings?.[p.value].key)])) as Record<Provider, boolean>}
        onOpenFile={(p) => void openFile(p)}
        onOpenAt={(p, line, col, len) => void openAt(p, line, col, len)}
        onCreate={createEntry}
        onRefresh={() => { void Promise.all([reloadFiles(), refreshChanges()]).then(reloadCurrent).catch((e) => toast.error((e as Error).message)) }}
        onOpenFolder={(root) => void openFolderAt(root)}
        onBrowseFolder={() => { folderInputRef.current?.focus(); folderInputRef.current?.select() }}
        onResetBaseline={() => void resetBaseline()}
        onOpenSettings={() => setSettingsOpen(true)}
        width={sidebarWidth}
        onWidthChange={(w) => { setSidebarWidth(w); localStorage.setItem("revu:sidebarWidth", String(w)) }}
      />
      <SidebarInset className="min-w-0 overflow-hidden">
        {/* ---------- header ---------- */}
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
          <Hint label="Toggle sidebar" keys={["Ctrl", "B"]}>
            <SidebarTrigger className="text-muted-foreground" />
          </Hint>
          <Breadcrumb className="min-w-0">
            <BreadcrumbList className="flex-nowrap text-[13px]">
              <BreadcrumbItem className="shrink-0">
                {current ? (
                  <span>{ws ? placeName(workspaceKey(ws)) : "kg0"}</span>
                ) : (
                  <BreadcrumbPage className="font-[510]">{ws ? placeName(workspaceKey(ws)) : "kg0"}</BreadcrumbPage>
                )}
              </BreadcrumbItem>
              {current && curDir && (
                <>
                  <BreadcrumbSeparator className="hidden md:flex" />
                  <BreadcrumbItem className="hidden min-w-0 md:flex">
                    <span className="truncate font-mono text-xs">{curDir}</span>
                  </BreadcrumbItem>
                </>
              )}
              {current && (
                <>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem className="min-w-0">
                    <BreadcrumbPage className="truncate font-[510]">{curName}</BreadcrumbPage>
                  </BreadcrumbItem>
                </>
              )}
            </BreadcrumbList>
          </Breadcrumb>
          {dirty && <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground" title="Unsaved changes" />}

          <div className="flex-1" />

          <form
            onSubmit={(e) => { e.preventDefault(); void openFolderAt(folderInput.trim()) }}
            className="flex w-full max-w-72 min-w-0 items-center gap-2"
          >
            <div className="relative min-w-0 flex-1">
              <FolderOpenIcon className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-dim" />
              <Input
                ref={folderInputRef}
                value={folderInput}
                onChange={(e) => setFolderInput(e.target.value)}
                placeholder="Folder path or GitHub PR URL"
                aria-label="Folder path or pull request URL"
                spellCheck={false}
                autoComplete="off"
                className="h-8 rounded-full border-border bg-card pl-8 font-mono text-xs text-mist dark:bg-card"
              />
            </div>
            <KgButton type="submit" size="sm" className="text-[13px] font-[510]">Open</KgButton>
          </form>
          <Hint label="Refresh changes">
            <KgButton
              variant="outline"
              size="sm"
              aria-label="Refresh changes"
              className="size-8 p-0"
              onClick={() => { void refreshChanges().then(reloadCurrent).catch((e) => toast.error((e as Error).message)) }}
            >
              <RefreshCwIcon className="size-3.5" />
            </KgButton>
          </Hint>
          <Hint label={theme === "dark" ? "Light theme" : "Dark theme"}>
            <KgButton variant="outline" size="sm" aria-label="Switch theme" className="size-8 p-0" onClick={toggleTheme}>
              {theme === "dark" ? <SunIcon className="size-3.5" /> : <MoonIcon className="size-3.5" />}
            </KgButton>
          </Hint>
          <Hint label="Settings">
            <KgButton variant="outline" size="sm" aria-label="Settings" className="size-8 p-0" onClick={() => setSettingsOpen(true)}>
              <SettingsIcon className="size-3.5" />
            </KgButton>
          </Hint>
          <Hint label="kg0 website">
            <KgButton
              variant="outline"
              size="sm"
              aria-label="Open the kg0 website"
              className="size-8 p-0"
              onClick={() => window.open("/landing", "_blank", "noopener")}
            >
              <GlobeIcon className="size-3.5" />
            </KgButton>
          </Hint>
        </header>

          {current && (
            <div className="flex h-11 shrink-0 items-center gap-1.5 border-b px-3">
              <span className="text-xs text-muted-foreground">
                {change ? STATUS_LABEL[change.status] : current.deleted ? "Deleted" : "No changes"}
              </span>
              <div className="flex-1" />

              <label className="mr-2 flex cursor-pointer items-center gap-2 text-xs text-muted-foreground select-none has-disabled:cursor-default has-disabled:opacity-40">
                <Checkbox
                  className="size-[18px] rounded-[5px] border-0 bg-kgcraft-background shadow-[0_3px_6px_rgba(0,0,0,0.2)] ring-1 ring-kgcraft-border inset-shadow-[0_0_6px_2px_rgba(255,255,255,0.24)] dark:bg-kgcraft-background data-checked:bg-kgcraft-primary data-checked:text-kgcraft-primary-foreground data-checked:ring-kgcraft-primary dark:data-checked:bg-kgcraft-primary"
                  checked={Boolean(change && isReviewed(change))}
                  disabled={!change}
                  onCheckedChange={(v) => toggleReviewed(v === true)}
                />
                Reviewed
              </label>
              <Hint label="Select code, then ask AI to change it" keys={["Ctrl", "K"]}>
                <KgButton
                  variant="outline"
                  size="sm"
                  disabled={current.deleted}
                  onClick={openAiBox}
                  className="mr-2 h-7 gap-1.5 px-2 text-xs font-[510]"
                >
                  <AiIcon className="size-3.5" /> Ask AI
                </KgButton>
              </Hint>

              <Hint label="Previous changed file" keys={["Alt", "↑"]}>
                <Button variant="ghost" size="icon-sm" aria-label="Previous changed file" disabled={idx <= 0} onClick={() => step(-1)}>
                  <ArrowUpIcon />
                </Button>
              </Hint>
              <Hint label="Next changed file" keys={["Alt", "↓"]}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Next changed file"
                  disabled={!changes.length || idx === changes.length - 1}
                  onClick={() => step(1)}
                >
                  <ArrowDownIcon />
                </Button>
              </Hint>
              <Hint label={sideBySide ? "Show inline diff" : "Show side by side"}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Toggle diff layout"
                  onClick={() => {
                    localStorage.setItem("revu:sideBySide", String(!sideBySide))
                    setSideBySide(!sideBySide)
                  }}
                >
                  {sideBySide ? <SquareSplitVerticalIcon /> : <Columns2Icon />}
                </Button>
              </Hint>
              <Hint label={fold ? "Show all lines" : "Hide unchanged lines"}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Hide unchanged lines"
                  aria-pressed={fold}
                  className={fold ? "bg-selected text-foreground" : undefined}
                  onClick={() => setFold(!fold)}
                >
                  <FoldVerticalIcon />
                </Button>
              </Hint>
              <Hint label={change?.status === "A" ? "Delete this new file" : "Revert file"}>
                <Button variant="ghost" size="icon-sm" aria-label="Revert file" disabled={!change} onClick={revert} className="hover:text-destructive">
                  <RotateCcwIcon />
                </Button>
              </Hint>


              <Hint label="Save" keys={["Ctrl", "S"]}>
                <KgButton size="sm" disabled={!dirty} onClick={save} className="h-7 px-2 text-xs font-[510]">
                  Save
                </KgButton>
              </Hint>
            </div>
          )}

          {conflict && (
            <div className="flex items-center gap-3 border-b bg-card px-4 py-2 text-xs text-mist">
              <TriangleAlertIcon className="size-3.5 shrink-0 text-warn" />
              <span className="flex-1">This file changed on disk while you have unsaved edits.</span>
              <KgButton size="sm" variant="outline" className="h-6 px-2.5 text-xs" onClick={() => void openFile(current!.path, true)}>Load disk version</KgButton>
              <Button size="xs" variant="ghost" onClick={() => setConflict(false)}>Keep mine</Button>
            </div>
          )}

          {current && hasDiff && (
            <div className="flex h-6 shrink-0 items-center border-b font-mono text-[11px] tracking-[0.04em] text-dim uppercase">
              {sideBySide ? (
                <>
                  <span className="truncate border-r px-3 leading-6" style={{ width: beforeWidth || "50%" }}>
                    Before · {change?.status === "A" ? "did not exist" : ws?.pr ? `base (${ws.pr.baseRef ?? "target branch"})` : ws?.isGit ? "last commit" : "snapshot"}
                  </span>
                  <span className="truncate px-3">After · {change?.status === "D" ? "deleted" : dirty ? "your edits" : "on disk"}</span>
                </>
              ) : (
                <span className="truncate px-3">Before and after in one column · red removed, green added</span>
              )}
            </div>
          )}

          <div className="relative min-h-0 flex-1">
            <div ref={hostRef} className="absolute inset-0" />
            {!current && (
              <div className="absolute inset-0 flex items-center justify-center bg-background bg-[radial-gradient(50%_50%_at_50%_40%,var(--hover)_0%,transparent_90%)] px-[8%]">
                {editorError ? (
                  <p className="text-sm text-destructive">{editorError}</p>
                ) : (
                  <div className="flex max-w-xl flex-col items-center gap-10 text-center">
                    <h1 className="text-[clamp(26px,2.6vw,40px)] leading-[1.05] font-[510] tracking-[-0.022em]">
                      {changes.length ? "Review what changed." : "Nothing to review yet."}{" "}
                      <span className="text-muted-foreground">
                        {changes.length
                          ? `${changes.length - doneCount} of ${changes.length} files still need a look. Pick one on the left.`
                          : "Edit files, or let an agent edit them. Changes show up here as they happen."}
                      </span>
                    </h1>
                    <div className="w-full max-w-sm overflow-hidden rounded-xl border bg-card text-left shadow-float">
                      <p className="border-b px-4 py-3 font-mono text-[11px] tracking-[0.06em] text-dim uppercase">Shortcuts</p>
                      <div className="grid gap-2.5 px-4 pt-3 pb-3.5 text-[13px] text-muted-foreground">
                        {[
                          ["Ask AI to change selected code", ["Ctrl", "K"]],
                          ["Next / previous changed file", ["Alt", "↑", "↓"]],
                          ["Save", ["Ctrl", "S"]],
                        ].map(([label, keys]) => (
                          <div key={label as string} className="flex items-center justify-between gap-8">
                            <span>{label as string}</span>
                            <KbdGroup>{(keys as string[]).map((k) => <Kbd key={k}>{k}</Kbd>)}</KbdGroup>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

        {/* ---------- status bar ---------- */}
        <footer className="flex h-7 shrink-0 items-center gap-4 border-t px-4 font-mono text-[11px] text-dim">
          <span className="min-w-0 flex-1 truncate">{ws?.root}</span>
          {changes.length > 0 && <span className="shrink-0 whitespace-nowrap tabular-nums">{doneCount}/{changes.length} reviewed</span>}
          <span className="shrink-0 whitespace-nowrap tabular-nums">{files.length.toLocaleString()} files</span>
        </footer>
      </SidebarInset>

      {/* ---------- AI prompt ---------- */}
      {aiBox && (
        <div
          className="fixed z-40 w-[min(540px,calc(100vw-16px))] overflow-hidden rounded-xl border bg-card shadow-float"
          style={{ top: aiBox.top, left: aiBox.left }}
        >
          <div
            title="Drag to move"
            className="flex cursor-grab touch-none items-center gap-2 border-b px-3 py-2 text-xs select-none active:cursor-grabbing"
            onPointerDown={(e) => {
              if (e.button !== 0) return
              const box = e.currentTarget.parentElement!.getBoundingClientRect()
              const dx = e.clientX - box.left
              const dy = e.clientY - box.top
              const el = e.currentTarget
              el.setPointerCapture(e.pointerId)
              const move = (ev: PointerEvent) => {
                const left = Math.max(0, Math.min(window.innerWidth - box.width, ev.clientX - dx))
                const top = Math.max(0, Math.min(window.innerHeight - box.height, ev.clientY - dy))
                setAiBox((b) => (b ? { ...b, left, top } : b))
              }
              const up = () => {
                el.removeEventListener("pointermove", move)
                el.removeEventListener("pointerup", up)
                el.removeEventListener("pointercancel", up)
              }
              el.addEventListener("pointermove", move)
              el.addEventListener("pointerup", up)
              el.addEventListener("pointercancel", up)
            }}
          >
            <AiIcon className="size-3.5" />
            <span className="font-[510]">Ask kg0 AI</span>
            <span className="inline-flex h-5 items-center rounded-md border border-chip px-2 text-[11px] text-mist">{aiBox.scope}</span>
            <span className="truncate font-mono text-[11px] text-dim">{curName}</span>
            <div
              role="tablist"
              className="ml-auto flex shrink-0 items-center gap-1"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {(["edit", "explain"] as const).map((md) => {
                const props = {
                  type: "button" as const,
                  role: "tab",
                  "aria-selected": aiBox.mode === md,
                  disabled: aiBox.busy,
                  onClick: () => setAiBox((b) => b && { ...b, mode: md, error: "", answer: "" }),
                  children: md === "edit" ? "Edit" : "Explain",
                }
                // The chosen mode is a KGCraft primary button, which uses the opposite theme's colors.
                return aiBox.mode === md
                  ? <KgButton key={md} variant="primary" size="sm" className="h-6 px-2 text-[11px] font-[510]" {...props} />
                  : <button key={md} className="h-6 rounded-md px-2 text-[11px] font-[510] text-mist transition-colors hover:text-foreground" {...props} />
              })}
            </div>
            <button
              type="button"
              aria-label="Close"
              title="Close (Esc)"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => { cancelAi(); modifiedEditor().focus() }}
              className="-mr-1 grid size-6 shrink-0 place-items-center rounded-md text-dim transition-colors hover:bg-accent hover:text-foreground"
            >
              <XIcon className="size-3.5" />
            </button>
          </div>
          <Textarea
            autoFocus
            value={aiInput}
            disabled={aiBox.busy}
            onChange={(e) => setAiInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void runAi() }
              if (e.key === "Escape") { e.preventDefault(); cancelAi(); modifiedEditor().focus() }
            }}
            placeholder={aiBox.mode === "explain"
              ? "Ask about this code, e.g. why was this changed?"
              : "Describe the change, e.g. handle the empty list case"}
            className="min-h-16 resize-none rounded-none border-0 bg-transparent! px-3 py-2.5 text-sm shadow-none focus-visible:ring-0"
          />
          {aiBox.answer && (
            <div className="max-h-72 overflow-y-auto border-t px-3 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap text-foreground/90">
              {aiBox.answer}
            </div>
          )}
          <div className="flex items-center gap-3 border-t px-3 py-2 text-[11px] text-dim">
            {aiBox.busy ? (
              <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-muted-foreground">
                <Loader2Icon className="size-3.5 animate-spin" /> {aiBox.mode === "explain" ? "Reading files and writing the answer" : "Reading files and writing the change"}
              </span>
            ) : aiBox.error ? (
              <span className="flex min-w-0 items-center gap-1.5 text-destructive">
                <TriangleAlertIcon className="size-3.5 shrink-0" /> <span className="truncate" title={aiBox.error}>{aiBox.error}</span>
              </span>
            ) : (
              <>
                <span className="flex shrink-0 items-center gap-1 whitespace-nowrap"><Kbd>Enter</Kbd> {aiBox.mode === "explain" ? "ask" : "run"}</span>
                <span className="flex shrink-0 items-center gap-1 whitespace-nowrap"><Kbd>Shift</Kbd><Kbd>Enter</Kbd> new line</span>
                <span className="flex shrink-0 items-center gap-1 whitespace-nowrap"><Kbd>Esc</Kbd> close</span>
              </>
            )}
            <span className="ml-auto max-w-36 min-w-0 truncate pl-2 font-mono" title={model}>{model}</span>
          </div>
        </div>
      )}

      {aiResult && (
        <div className="fixed right-5 bottom-10 z-40 flex items-center gap-4 rounded-xl border bg-card py-2.5 pr-2.5 pl-4 shadow-float">
          <div>
            <p className="text-[13px] font-[510]">AI change applied</p>
            <p className="text-xs text-muted-foreground" title={aiResult.join("\n")}>
              Read {aiResult.length} related file{aiResult.length === 1 ? "" : "s"} first. Review the diff, then keep or undo.
            </p>
          </div>
          <Button variant="ghost" className="h-7 px-2 text-xs" onClick={() => { modifiedEditor().trigger("revu", "undo", null); setAiResult(null) }}>
            <Undo2Icon /> Undo
          </Button>
          <KgButton size="sm" className="h-7 px-2 text-xs font-[510]" onClick={async () => { await save(); setAiResult(null) }}>
            Keep &amp; save
          </KgButton>
        </div>
      )}

      {settings && (
        <SettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          settings={settings}
          onSave={(s) => { setSettings(s); saveSettings(s); toast.success("AI settings saved") }}
        />
      )}
      {confirmDialog}
      <Toaster />
    </SidebarProvider>
  )
}
