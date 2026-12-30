# Open In

Open a project's or session's folder in a desktop code editor — Devin Desktop, Devin Desktop Next, VS Code, VS Code Insiders, Cursor, Zed, Antigravity, Windsurf, or any custom app/binary you add — from Pi Roam.

## What it adds

- **Session header split control**: a compact ghost **Open In** button (with the default editor's real app icon) that directly opens the active conversation's working folder in your default editor and briefly shows `Opened in <label>` (errors appear beside it). A separate borderless chevron next to it opens the editor menu: every built-in editor (real app icon, marked `Default` when it is your default, disabled with a `Not detected` hint when missing) and every custom app you added in settings (with its `Installed` / `Not found` state). The menu shows the folder being opened, a small pill for `Default`, and a footer link to **Manage application paths…** (Your preferences → Open In).
- **Session `+` menu pane ("Open In")**: pick an editor — built-ins plus your custom apps, each with `Installed` / `Not detected` (or `Not found`) and its resolved app/CLI path — and open the current session's folder.
- **Command palette**: `Open In pane`, `Open in Devin Desktop`, `Open in Devin Desktop Next`, `Open in VS Code`, `Open in VS Code Insiders`, `Open in Cursor`, `Open in Zed`, `Open in Antigravity`, `Open in Windsurf`, and `Open in Custom Editor` (your first custom app, else your default editor).
- **Coding rail row menu**: right-click any Project or Session in the sidebar → **Open in default editor** (resolves to your default editor, including a custom app).
- **Preferences** (under **Your preferences → Open In**):
  - **Default editor**: `Devin Desktop` (the default), `Devin Desktop Next`, `VS Code`, `VS Code Insiders`, `Cursor`, `Zed`, `Antigravity`, `Windsurf`, or any custom app you added
  - **Custom apps**: add multiple app bundles or binaries by optional name and path (a leading `~` is expanded). Each entry shows `Installed` / `Not found` (checked on the Pi host), can be removed, and appears in the header menu, side pane, and Default editor choices. Paths are validated on Add and duplicate paths are refused.

## Detection

Editors are detected on the Pi host when the plugin loads:

- macOS app bundles are searched in `/Applications`, `/Applications/AI Tools`, `~/Applications`, and `~/Applications/AI Tools`.
- CLI launchers are searched inside the detected app bundle (`Contents/Resources/app/bin/*`, `Zed.app/Contents/MacOS/cli`), in `~/.local/bin`, `~/.codeium/windsurf/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, and `/usr/bin`.
- Custom app paths are checked on the Pi host (`checkPath`): a `.app` bundle directory is `app`, an existing file is `binary`, anything else is `missing`.
- App icons are extracted on the Pi host from each `.app` bundle (`Contents/Info.plist` → `CFBundleIconFile` / `CFBundleIconName` or the first `*.icns` in `Contents/Resources`, converted to a 64×64 PNG with `sips` via `execFile` and cached by path + mtime). Paths without a literal `.app` segment (e.g. a symlinked CLI) fall back to the plugin's icon.
- Launching uses `execFile` with an argument list (never a shell): the CLI launcher when found (`<cli> <folder>`), otherwise `open -a <app> <folder>` on macOS. Linux uses the CLI binary; Windows uses `cmd /c start`.
- The folder is validated to exist and be a directory before anything is launched. Custom app feedback labels come from the path's basename without `.app` (e.g. `/Applications/AI Tools/OpenCode.app` → `OpenCode`).

## Development

```bash
npm install --ignore-scripts
npm run format
npm run check
npm test
```
