"use client"

// VS Code-style explorer tree: chevrons for folders, Seti icons for files,
// indent guides, and an inline box for new files and folders.

import * as React from "react"
import {
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemIndicator,
  TreeItemLabel,
  treeFromPaths,
  type TreeItemData,
} from "@ui-sdk/react/tree"
import { ChevronRightIcon, FolderIcon } from "lucide-react"

import { FileIcon } from "@/components/revu/file-icon"
import { StatusMark } from "@/components/revu/status-mark"
import { type Change, type ChangeStatus } from "@/lib/revu"

const INDENT = 12 // px per level
const PAD = 8 // px before level 1

const rowClass =
  "group/row flex h-[22px] cursor-pointer items-center gap-1.5 pr-2 text-[13px] text-sidebar-foreground outline-none select-none hover:bg-hover focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-brand data-selected:bg-selected data-selected:text-foreground"

export type Creating = { kind: "file" | "folder"; base: string }

function Items({
  items,
  level,
  statusOf,
}: {
  items: TreeItemData[]
  level: number
  statusOf: Map<string, ChangeStatus>
}) {
  return items.map((item) => {
    const branch = Array.isArray(item.children)
    return (
      <TreeItem key={item.value} value={item.value}>
        <TreeItemLabel
          className={rowClass}
          style={{ paddingLeft: PAD + (level - 1) * INDENT }}
          title={item.value}
        >
          {branch ? (
            <TreeItemIndicator className="flex size-4 shrink-0 items-center justify-center text-muted-foreground transition-transform duration-150 data-expanded:rotate-90">
              <ChevronRightIcon className="size-4" aria-hidden="true" />
            </TreeItemIndicator>
          ) : (
            <FileIcon name={String(item.label)} />
          )}
          <span className="min-w-0 flex-1 truncate">{String(item.label)}</span>
          {!branch && <StatusMark status={statusOf.get(item.value)} />}
        </TreeItemLabel>
        {branch && (
          <TreeGroup
            className="relative before:pointer-events-none before:absolute before:inset-y-0 before:left-(--guide) before:w-px before:bg-border"
            style={{ "--guide": `${PAD + (level - 1) * INDENT + 7}px` } as React.CSSProperties}
          >
            <Items items={item.children!} level={level + 1} statusOf={statusOf} />
          </TreeGroup>
        )}
      </TreeItem>
    )
  })
}

function NewEntry({
  creating,
  onSubmit,
  onCancel,
}: {
  creating: Creating
  onSubmit: (path: string) => Promise<void>
  onCancel: () => void
}) {
  const prefix = creating.base ? `${creating.base}/` : ""
  const [value, setValue] = React.useState(prefix)
  const [error, setError] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const name = value.split("/").pop() || ""

  const submit = async () => {
    const path = value.trim().replace(/^\/+|\/+$/g, "")
    if (!path || path === creating.base) { onCancel(); return }
    setBusy(true)
    try { await onSubmit(path) } catch (e) { setError((e as Error).message); setBusy(false) }
  }

  return (
    <div className="px-2 py-0.5">
      <div className="flex h-[22px] items-center gap-1.5 pl-0.5">
        {creating.kind === "folder" ? (
          <FolderIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : (
          <FileIcon name={name || "file"} />
        )}
        <input
          autoFocus
          value={value}
          disabled={busy}
          onChange={(e) => { setValue(e.target.value); setError("") }}
          onFocus={(e) => e.currentTarget.setSelectionRange(prefix.length, e.currentTarget.value.length)}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); void submit() }
            if (e.key === "Escape") { e.preventDefault(); onCancel() }
          }}
          onBlur={() => { if (!busy && !error) onCancel() }}
          aria-label={creating.kind === "folder" ? "New folder path" : "New file path"}
          placeholder={creating.kind === "folder" ? "Folder name" : "File name"}
          spellCheck={false}
          className="h-[22px] min-w-0 flex-1 border border-brand bg-background px-1 font-mono text-xs text-foreground outline-none"
        />
      </div>
      {error && <p className="mt-0.5 ml-6 border border-destructive bg-background px-1.5 py-1 text-xs text-destructive">{error}</p>}
    </div>
  )
}

export function FileTree({
  files,
  emptyDirs,
  changes,
  current,
  expanded,
  onExpandedChange,
  onOpen,
  creating,
  onCreate,
  onCancelCreate,
}: {
  files: string[]
  emptyDirs: string[]
  changes: Change[]
  current: string | null
  expanded: string[]
  onExpandedChange: (expanded: string[]) => void
  onOpen: (path: string) => void
  creating: Creating | null
  onCreate: (path: string) => Promise<void>
  onCancelCreate: () => void
}) {
  const items = React.useMemo(() => treeFromPaths([...files, ...emptyDirs]), [files, emptyDirs])
  const fileSet = React.useMemo(() => new Set(files), [files])
  const statusOf = React.useMemo(() => new Map(changes.map((c) => [c.path, c.status])), [changes])

  return (
    <div className="pb-2">
      {creating && <NewEntry key={`${creating.kind}:${creating.base}`} creating={creating} onSubmit={onCreate} onCancel={onCancelCreate} />}
      {files.length || emptyDirs.length ? (
        <Tree
          aria-label="Files"
          items={items}
          value={current && fileSet.has(current) ? current : null}
          onValueChange={(value) => {
            if (typeof value === "string" && fileSet.has(value)) onOpen(value)
          }}
          expanded={expanded}
          onExpandedChange={(next) => onExpandedChange(next as string[])}
        >
          <Items items={items} level={1} statusOf={statusOf} />
        </Tree>
      ) : (
        <p className="px-5 py-2 text-xs text-muted-foreground">This folder is empty.</p>
      )}
    </div>
  )
}
