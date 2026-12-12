"use client"

import * as React from "react"
import { Loader2Icon, RefreshCwIcon, ShieldCheckIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Button as KgButton } from "@/components/ui/kgcraft-button"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PROVIDERS, api, type AiSettings, type ModelInfo, type Provider, type ProviderConfig } from "@/lib/revu"

function formatContext(n?: number) {
  if (!n) return ""
  return n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : `${Math.round(n / 1000)}K`
}

function formatPrice(p?: ModelInfo["price"]) {
  if (!p || !Number.isFinite(p.input)) return ""
  if (p.input === 0 && p.output === 0) return "free"
  const f = (x: number) => (x < 1 ? x.toFixed(2) : x < 10 ? x.toFixed(1) : Math.round(x).toString())
  return `$${f(p.input)} / $${f(p.output)}`
}

// Searchable list of the models the provider offers, loaded live. Any typed name is accepted too.
function ModelPicker({
  provider,
  config,
  value,
  onChange,
}: {
  provider: Provider
  config: ProviderConfig
  value: string
  onChange: (model: string) => void
}) {
  const [models, setModels] = React.useState<ModelInfo[]>([])
  const [state, setState] = React.useState<{ loading: boolean; error: string }>({ loading: false, error: "" })
  const needsKey = provider !== "openrouter" && provider !== "compatible"
  const canLoad = (!needsKey || config.key) && (provider !== "compatible" || config.baseUrl)

  const load = React.useCallback(async () => {
    if (!canLoad) { setModels([]); return }
    setState({ loading: true, error: "" })
    try {
      const r = await api<{ models: ModelInfo[] }>("/api/ai/models", {
        method: "POST",
        body: { provider, apiKey: config.key, baseUrl: config.baseUrl },
      })
      setModels(r.models.sort((a, b) => a.id.localeCompare(b.id)))
      setState({ loading: false, error: "" })
    } catch (e) {
      setModels([])
      setState({ loading: false, error: (e as Error).message })
    }
  }, [canLoad, provider, config.key, config.baseUrl])

  React.useEffect(() => {
    const t = setTimeout(load, 400)
    return () => clearTimeout(t)
  }, [load])

  const items = React.useMemo(
    () => models.map((m) => ({ value: m.id, label: m.id, keywords: m.name ? [m.name] : [] })),
    [models]
  )

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between">
        <Label>Model</Label>
        <span className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
          {state.loading ? (
            <><Loader2Icon className="size-3 animate-spin" /> loading</>
          ) : models.length ? (
            `${models.length} available`
          ) : null}
          {canLoad && !state.loading && (
            <button type="button" onClick={load} className="rounded-xl p-0.5 hover:text-foreground" aria-label="Reload models">
              <RefreshCwIcon className="size-3" />
            </button>
          )}
        </span>
      </div>
      <Combobox
        items={items}
        allowCustomValue
        value={value || null}
        onValueChange={(next) => onChange(typeof next === "string" ? next : "")}
      >
        <ComboboxInput
          placeholder={models.length ? "Search models" : "Type a model name"}
          spellCheck={false}
          className="w-full font-mono [&_input]:text-[13px]"
        />
        <ComboboxContent className="max-h-72">
          <ComboboxEmpty>
            {(s: { query?: string }) => (s.query ? `Press Enter to use “${s.query}”` : "Type a model name")}
          </ComboboxEmpty>
          <ComboboxList>
            {models.map((m) => (
              <ComboboxItem key={m.id} value={m.id} className="py-1.5">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-mono text-[12.5px]">{m.id}</span>
                  {(m.name && m.name !== m.id) || m.context || m.price ? (
                    <span className="flex gap-2 truncate text-[11px] text-muted-foreground">
                      {m.name && m.name !== m.id && <span className="truncate">{m.name}</span>}
                      {m.context ? <span className="shrink-0 font-mono">{formatContext(m.context)} ctx</span> : null}
                      {m.price ? <span className="shrink-0 font-mono">{formatPrice(m.price)}</span> : null}
                    </span>
                  ) : null}
                </div>
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      {state.error ? (
        <p className="text-xs text-destructive">Couldn’t load models: {state.error}</p>
      ) : needsKey && !config.key ? (
        <p className="text-xs text-muted-foreground">Add your key to see the models you can use.</p>
      ) : provider === "openrouter" ? (
        <p className="text-xs text-muted-foreground">Models from many providers through one OpenRouter key. Prices per million tokens, in / out.</p>
      ) : null}
    </div>
  )
}

export function SettingsDialog({
  open,
  onOpenChange,
  settings,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: AiSettings
  onSave: (s: AiSettings) => void
}) {
  const [draft, setDraft] = React.useState(settings)
  React.useEffect(() => { if (open) setDraft(settings) }, [open, settings])

  const p = draft[draft.provider]
  const info = PROVIDERS.find((x) => x.value === draft.provider)!
  const update = (patch: Partial<ProviderConfig>) => setDraft({ ...draft, [draft.provider]: { ...p, ...patch } })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>AI settings</DialogTitle>
          <DialogDescription>Bring your own key. Used only when you ask the AI to change code.</DialogDescription>
        </DialogHeader>

        <form
          id="ai-settings"
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            onSave(draft)
            onOpenChange(false)
          }}
        >
          <div className="grid gap-2">
            <Label>Provider</Label>
            <Select value={draft.provider} onValueChange={(v) => v && setDraft({ ...draft, provider: v as Provider })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROVIDERS.map((x) => (
                  <SelectItem key={x.value} value={x.value}>{x.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {draft.provider === "compatible" && (
            <div className="grid gap-2">
              <Label htmlFor="ai-base">Base URL</Label>
              <Input
                id="ai-base"
                value={p.baseUrl}
                onChange={(e) => update({ baseUrl: e.target.value })}
                placeholder="http://localhost:11434/v1"
                spellCheck={false}
                className="font-mono text-[13px]"
              />
              <p className="text-xs text-muted-foreground">Groq, Together, DeepSeek, Mistral, Ollama, LM Studio and others.</p>
            </div>
          )}

          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="ai-key">API key</Label>
              {info.keyUrl && (
                <a href={info.keyUrl} target="_blank" rel="noreferrer" className="text-[11px] text-muted-foreground hover:text-foreground">
                  Get a key
                </a>
              )}
            </div>
            <Input
              id="ai-key"
              type="password"
              value={p.key}
              onChange={(e) => update({ key: e.target.value })}
              placeholder={draft.provider === "compatible" ? "Optional for local servers" : "Paste your key"}
              autoComplete="off"
              spellCheck={false}
              className="font-mono text-[13px]"
            />
          </div>

          <ModelPicker
            key={draft.provider}
            provider={draft.provider}
            config={p}
            value={p.model}
            onChange={(model) => update({ model })}
          />

          <p className="flex gap-2 rounded-lg border bg-card p-3 text-xs leading-relaxed text-muted-foreground">
            <ShieldCheckIcon className="mt-0.5 size-3.5 shrink-0" />
            Your key stays in this browser. It goes only to the Revu server on your computer, which passes it to the
            provider. It is never written to disk.
          </p>
        </form>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <KgButton type="submit" size="sm" form="ai-settings">Save</KgButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
