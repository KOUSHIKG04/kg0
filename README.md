# kg0

A small local IDE for **reviewing code after it changes**, inspired by px0 (MIT) but limited to review plus AI edits.

**Website:** https://kg0.kousshiikg.workers.dev

- **VS Code-style layout.** A row of small icons at the top of the sidebar switches between views. Ctrl+B hides the sidebar; drag its edge to resize it.
  - **Explorer** (Ctrl+Shift+E): the folder as a tree with Seti file icons and indent guides. New File, New Folder, Refresh and Collapse All work like in VS Code.
  - **Search** (Ctrl+Shift+F): search every file's text, with match case, whole word and regex. Click a result to jump to it.
  - **Source Control** (Ctrl+Shift+G): the changed files to review, with a count badge on the icon.
  - **AI**: provider logos to switch provider, key status, model and the Ctrl+K shortcut.
  - **History**: recently opened files and folders.
  - Light and dark themes; switch with the sun/moon icon in the sidebar's top row.
- **Before and after, side by side.** The left pane is the file before the change, the right pane is after, with labels on top. The layout button in the file bar switches to one column.
- **See what changed, like in an IDE.** Every changed file is listed (A added, M modified, D deleted, R renamed) and opens in a side-by-side or inline diff.
  - In a git repo, files are compared to the **last commit**.
  - In a folder without git, files are compared to a **snapshot taken when you opened it**. Use **Reset baseline** to start a new review round.
- **Live.** When an agent, git or another editor changes files, the list and the open diff update by themselves.
- **Review flow.** Tick **Reviewed** on a file and kg0 jumps to the next unreviewed one. If the file changes again, the tick clears. Alt+Up / Alt+Down move between changed files. **Fold unchanged** hides untouched lines. You can revert single blocks from the diff margin, or a whole file.
- **Edit by hand.** The right-hand side of the diff is a normal editor: Ctrl+S saves.
- **Edit with AI (bring your own key).** Select code, press **Ctrl+K**, type what to change, press Enter. The change lands in the editor as a diff you can keep (saves it) or undo. With nothing selected, the instruction applies to the whole file.
  - Before editing, the AI is given the project's file list, its README, the files the current file imports, and the files that define or use the names in your selection. That way it edits in line with the rest of the codebase.
  - Providers: Anthropic (Claude), OpenAI, Google Gemini API, OpenRouter (hundreds of models from many providers with one key), and any other OpenAI-compatible API (Groq, Ollama, LM Studio…). Set them under **AI settings**.
  - The model list is loaded live from the provider and is searchable. OpenRouter shows context size and price per model. You can also type any model name.
  - Your key is kept in your browser's local storage and sent only to the kg0 server on your computer, which passes it to the provider. It is never written to disk.
  - With Claude models that support it, kg0 turns on Anthropic's server-side fallback, so a request the model declines is retried on another model.

The review itself never uses AI. AI runs only when you ask it to change code.

## Install

Requires Node.js 20 or newer, and git if you want the git mode.

Run it without installing:

```
npx @koushikg04/kg0
```

Or install the `kg0` command with npm:

```
npm install -g @koushikg04/kg0
```

Or with the install script, which checks your Node.js version and then runs the same npm command.

macOS and Linux:

```
curl -fsSL https://raw.githubusercontent.com/KOUSHIKG04/kg0/main/install.sh | sh
```

Windows (PowerShell):

```
irm https://raw.githubusercontent.com/KOUSHIKG04/kg0/main/install.ps1 | iex
```

## Run from source

```
npm run setup      # installs the server and UI dependencies
npm run build      # builds the UI into web/out
node server.js D:\path\to\your\project
```

Then open http://127.0.0.1:4777. Use `--port 5000` to change the port.

Run `npm link` once to get a `kg0` command:

| Command | Opens |
| --- | --- |
| `kg0` | the current folder |
| `kg0 <dir>` | a local folder or repo |
| `kg0 <pr-url>` | a GitHub pull request, e.g. `https://github.com/owner/repo/pull/12` |

The box at the top takes a folder path or a pull request URL too.

### Pull request review

kg0 fetches the pull request into its own git worktree under `~/.kg0/prs/<owner>/<repo>/pr-<number>` and compares it with the point where it branched off its target branch, so you see exactly the PR's changes. The clone is cached per repository and file contents are downloaded only when needed. Opening the same PR again moves it to the latest head, unless you edited files in it.

PR details come from the `gh` CLI when it is installed and signed in, which also covers private repos. Without it, kg0 uses GitHub's public API, with `GITHUB_TOKEN` if set.

## How it's built

- `server.js` and `lib/`: a small Node server. It reads the folder, runs git, watches for changes and calls the AI provider.
- `web/`: the UI, built with Next.js, React, Tailwind CSS and [shadcn/ui](https://ui.shadcn.com) on its [UI SDK](https://ui-sdk.dev) base. The file explorer uses UI SDK's Tree component. The code and diff view is Monaco, the editor from VS Code. After changing anything in `web/`, run `npm run build` again.

## Security

kg0 listens on 127.0.0.1 only. It rejects requests addressed to other host names or coming from other sites, and it never reads or writes outside the opened folder. Anyone who can use your computer's browser can still edit files in the opened folder.
