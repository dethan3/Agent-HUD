# Agent HUD

[简体中文](README.md) · English

**Current version: 0.0.1 Beta**

A desktop command reference for Windows and macOS. Agent HUD includes **111 commands with Chinese and English descriptions** for Antigravity and Codex CLI. Search from the main window or browse by category from the floating orb, then paste a command into your terminal, editor, or chat input.

## Getting started

Download the build for your platform from **Artifacts** at the bottom of a successful GitHub Actions run. You can also [build from source](#development-and-builds).

| Platform | How to launch |
| --- | --- |
| Windows | Double-click the portable `agent-hud.exe` or run the NSIS or MSI installer. The app uses Microsoft Edge WebView2 Runtime. |
| macOS | Open the `.dmg` and drag Agent HUD into Applications. For automatic pasting, enable Agent HUD under **System Settings → Privacy & Security → Accessibility**. |

If macOS blocks an unsigned build from a source you trust, follow Apple's guidance for the first launch. [Apple Support](https://support.apple.com/en-us/102445)

## Using Agent HUD

1. Place the cursor in the input field where you want the command.
2. Press `Alt + Shift + Space` to open the main window, then search or switch categories. You can also hover over the orb and select a category to reveal its command cards.
3. Click a command to paste it. Commands with arguments include a trailing space so you can fill in the arguments.

**Floating orb and system tray.** Drag the orb to move it. At either horizontal screen edge, the orb and its icon are both half visible. The wheel retracts when the pointer leaves or after about three idle seconds without a category selected. Agent HUD remembers the position across restarts. Closing the main window hides it to the tray. A check mark beside **Show Floating Orb** means the orb is enabled.

**Bilingual search.** Search in Chinese or English, or type a command or alias. Search also matches arguments, descriptions, and category names. The interface language, theme, and tray menu follow your system settings by default. You can choose a language and theme in Settings.

**Automatic paste.** Windows uses `Ctrl+V` by default. Choose `Ctrl+Shift+V` or `Shift+Insert` if your terminal uses a different shortcut. macOS uses `Cmd+V`. Automatic Enter is off by default. Commands marked as high risk ask for confirmation by default and never send Enter automatically.

After sending the paste shortcut, Agent HUD restores the previous clipboard text if it could read that text and the clipboard has not changed in the meantime. If the shortcut fails and the command is still on the clipboard, you can paste it manually.

## Shortcuts

| Action | Shortcut |
| --- | --- |
| Show or hide the main window | `Alt + Shift + Space` |
| Focus search | `/` or `Ctrl/Cmd + K` |
| Switch between Antigravity and Codex CLI | `Tab` when the search field is unfocused |
| Switch categories | `1` through `5` when the search field is unfocused |
| Dismiss a dialog, clear search, or hide the main window | `Esc`, depending on the current state |
| Move the main window | Drag an empty area of the top bar |

## Development and builds

The browser preview requires Node.js 20+ and pnpm 9. Desktop development and packaging also require stable Rust and the platform-specific Tauri prerequisites. Windows needs Microsoft C++ Build Tools and WebView2. The Xcode Command Line Tools are sufficient for macOS desktop development. [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

Install dependencies from the project root.

```sh
pnpm install --frozen-lockfile
```

| Command | What it does |
| --- | --- |
| `pnpm dev` | Previews the [main window](http://localhost:1420/) and [orb](http://localhost:1420/orb.html) in Vite. Frontend changes update automatically. |
| `pnpm tauri dev` | Runs the desktop app on the target platform so you can test window dragging, the tray, and cross-app paste. Frontend changes hot-reload after the first build. Rust changes trigger an incremental build. |
| `pnpm tauri build` | Builds the executable and installers for the current platform. |

Native builds using the default output directories produce these files.

| Artifact | Location |
| --- | --- |
| Portable Windows executable | `src-tauri/target/release/agent-hud.exe` |
| Windows installers | `src-tauri/target/release/bundle/nsis/` or `src-tauri/target/release/bundle/msi/` |
| macOS DMG | `src-tauri/target/release/bundle/dmg/` |

## GitHub Actions

GitHub Actions builds Windows and macOS previews on every push to `main`, including the first. You can also run the workflow manually or push a tag matching `v*`. After a successful run, download the builds with the `agent-hud-preview` prefix from **Artifacts** on the run page. [Build workflow](.github/workflows/release.yml)

## Editing the command catalog

The main window and orb share [src/commands.json](src/commands.json). It contains 53 Antigravity and 58 Codex CLI commands. Update both descriptions (`zh` and `en`) when editing a command. Use `args` to describe arguments, `aliases` for alternate names, and `danger` and `autoEnter` to control confirmation and Enter behavior. Command availability depends on your installed CLI version.
