// Loads Monaco from /vs (served by the Revu server from node_modules/monaco-editor).
import type * as Monaco from "monaco-editor"

export type MonacoApi = typeof Monaco

type AmdRequire = {
  (deps: string[], onLoad: () => void, onError: (err: unknown) => void): void
  config(cfg: { paths: Record<string, string> }): void
}

let loading: Promise<MonacoApi> | null = null

export function loadMonaco(): Promise<MonacoApi> {
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement("script")
      script.src = "/vs/loader.js"
      script.onload = () => {
        const req = (window as unknown as { require: AmdRequire }).require
        req.config({ paths: { vs: "/vs" } })
        req(["vs/editor/editor.main"], () => resolve((window as unknown as { monaco: MonacoApi }).monaco), reject)
      }
      script.onerror = () => reject(new Error("Could not load the code editor"))
      document.body.appendChild(script)
    })
  }
  return loading
}

export function defineRevuTheme(monaco: MonacoApi) {
  monaco.editor.defineTheme("revu-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#08090a",
      "editor.foreground": "#d0d6e0",
      "editorGutter.background": "#08090a",
      "editor.lineHighlightBackground": "#ffffff06",
      "editor.lineHighlightBorder": "#00000000",
      "editor.selectionBackground": "#7170ff40",
      "editor.inactiveSelectionBackground": "#7170ff22",
      "editorCursor.foreground": "#f7f8f8",
      "editorLineNumber.foreground": "#3a3d42",
      "editorLineNumber.activeForeground": "#8a8f98",
      "editorIndentGuide.background1": "#1b1c1d",
      "editorIndentGuide.activeBackground1": "#2e2e32",
      "diffEditor.insertedTextBackground": "#4cb78226",
      "diffEditor.removedTextBackground": "#eb575730",
      "diffEditor.insertedLineBackground": "#4cb78212",
      "diffEditor.removedLineBackground": "#eb575714",
      "diffEditorGutter.insertedLineBackground": "#4cb7821f",
      "diffEditorGutter.removedLineBackground": "#eb575722",
      "diffEditor.diagonalFill": "#ffffff08",
      "diffEditor.border": "#1b1c1d",
      "diffEditor.unchangedRegionBackground": "#101112",
      "diffEditor.unchangedRegionForeground": "#62666d",
      "editorOverviewRuler.border": "#00000000",
      "scrollbar.shadow": "#00000000",
      "scrollbarSlider.background": "#ffffff10",
      "scrollbarSlider.hoverBackground": "#ffffff1c",
      "scrollbarSlider.activeBackground": "#ffffff24",
      "editorWidget.background": "#101112",
      "editorWidget.border": "#1b1c1d",
      "editorHoverWidget.background": "#101112",
      "editorHoverWidget.border": "#1b1c1d",
      "editorSuggestWidget.background": "#101112",
      "editorSuggestWidget.border": "#1b1c1d",
      "menu.background": "#101112",
      "menu.border": "#1b1c1d",
    },
  })
  monaco.editor.defineTheme("revu-light", {
    base: "vs",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": "#fcfcfd",
      "editor.foreground": "#1b1c1f",
      "editorGutter.background": "#fcfcfd",
      "editor.lineHighlightBackground": "#0000000a",
      "editor.lineHighlightBorder": "#00000000",
      "editor.selectionBackground": "#5e6ad233",
      "editor.inactiveSelectionBackground": "#5e6ad21f",
      "editorCursor.foreground": "#1b1c1f",
      "editorLineNumber.foreground": "#c4c6cc",
      "editorLineNumber.activeForeground": "#6b6f76",
      "editorIndentGuide.background1": "#ececf0",
      "editorIndentGuide.activeBackground1": "#dfe0e4",
      "diffEditor.insertedTextBackground": "#2f9e6a2e",
      "diffEditor.removedTextBackground": "#d93f3f2e",
      "diffEditor.insertedLineBackground": "#2f9e6a14",
      "diffEditor.removedLineBackground": "#d93f3f12",
      "diffEditorGutter.insertedLineBackground": "#2f9e6a24",
      "diffEditorGutter.removedLineBackground": "#d93f3f20",
      "diffEditor.diagonalFill": "#0000000a",
      "diffEditor.border": "#e8e8ec",
      "diffEditor.unchangedRegionBackground": "#f3f3f5",
      "diffEditor.unchangedRegionForeground": "#8a8f98",
      "editorOverviewRuler.border": "#00000000",
      "scrollbar.shadow": "#00000000",
      "scrollbarSlider.background": "#00000014",
      "scrollbarSlider.hoverBackground": "#00000022",
      "scrollbarSlider.activeBackground": "#0000002a",
      "editorWidget.background": "#ffffff",
      "editorWidget.border": "#e8e8ec",
      "editorHoverWidget.background": "#ffffff",
      "editorHoverWidget.border": "#e8e8ec",
      "editorSuggestWidget.background": "#ffffff",
      "editorSuggestWidget.border": "#e8e8ec",
      "menu.background": "#ffffff",
      "menu.border": "#e8e8ec",
    },
  })
}

export function languageFor(monaco: MonacoApi, path: string) {
  const name = (path.split("/").pop() ?? "").toLowerCase()
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".")) : ""
  for (const l of monaco.languages.getLanguages()) {
    if ((l.filenames ?? []).map((x) => x.toLowerCase()).includes(name)) return l.id
    if (ext && (l.extensions ?? []).includes(ext)) return l.id
  }
  return "plaintext"
}
