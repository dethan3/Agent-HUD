# Agent HUD

[简体中文](README.md) · English

**A minimalist desktop command palette and floating edge orb for AI coding assistants.**  
Includes **111 bilingual commands** for **Antigravity** and **Codex CLI** — 100% local, offline, and available for Windows & macOS.

> Current version: **v0.0.3** · Download from [GitHub Releases](https://github.com/dethan3/Agent-HUD/releases)

<!-- Paste a GitHub user-attachments video URL here once uploaded to render an inline demo player -->

## Why Agent HUD?

Switching between terminals, editors, and chat windows makes it easy to forget slash commands, flags, and aliases. Agent HUD stays tucked neatly on the edge of your screen so you can search, click, and paste commands straight into your active input without breaking flow.

- **Floating Edge Orb**: Rests half-hidden at the screen edge out of your way. Hover to fan out the radial category wheel, or drag to dock anywhere — your position is remembered across restarts.
- **Cross-Tool Bilingual Search**: Search in English or Chinese by command, alias, or argument. Direct command matches are prioritized with automatic category fallback, and each result card is badged with its source tool (`AGY` / `CDX`).
- **One-Click Auto Paste**: Click any command to paste it right into your last focused terminal or editor. Commands that take arguments automatically include a trailing space so you can keep typing immediately.
- **Offline & Safe by Design**: Runs completely locally with zero network requests. High-risk commands require confirmation by default and never auto-press Enter; your previous clipboard text is restored automatically after pasting.

## Quick Start

### 1. Download & Install

| Platform | How to Install |
| --- | --- |
| **macOS (Apple Silicon)** | Open the `.dmg` and drag **Agent HUD** to Applications. To enable auto-paste, allow **Agent HUD** under **System Settings → Privacy & Security → Accessibility**. |
| **Windows (x64)** | Run the portable `agent-hud.exe`, or install via the EXE / MSI installer (requires Microsoft Edge WebView2 Runtime). |

> The macOS build is ad-hoc signed and not notarized by Apple. If Gatekeeper prompts on first launch, see [Apple Support](https://support.apple.com/en-us/102445). After updating a local build, remove the old entry in **Accessibility** and re-add the current app from Applications.

### 2. Three Steps to Use

1. Place your cursor in the target terminal, editor, or text box.
2. Press `Alt + Shift + Space` (`Option + Shift + Space` on macOS) to open the main HUD, or hover over the floating orb.
3. Search or click a command to paste it automatically — or click **Copy** on any card to paste manually.

### 3. Keyboard Shortcuts

| Action | Shortcut |
| --- | --- |
| Show / hide main window | `Alt + Shift + Space` (macOS: `Option + Shift + Space`) |
| Focus search | `/` or `Ctrl / Cmd + K` |
| Switch Antigravity / Codex CLI | `Ctrl + Tab` (when search is not focused) |
| Jump to category | `1` – `5` (when search is not focused) |
| Close modal / clear search / hide HUD | `Esc` |
| Move main window | Drag the empty area of the top bar |

## Thoughtful Details

- **Follows Your System**: Interface language (English / Simplified Chinese), light/dark theme, and system tray menu match your OS by default and can be customized in Settings.
- **Terminal-Friendly Pasting**: Windows uses `Ctrl + V` by default and supports `Ctrl + Shift + V` or `Shift + Insert` in Settings; macOS uses `Cmd + V`.
- **Clipboard Restoration**: After sending the paste shortcut, Agent HUD restores your previous clipboard text as long as it has not been overwritten in the meantime (non-text items such as images or files are not restored).
- **System Tray**: Closing the main window hides it to the tray, where you can toggle the floating orb or quit anytime.

<details>
<summary><strong>For Developers & Customizing the Command Catalog</strong></summary>

### Editing the Command Catalog

Both the main HUD and floating orb share [src/commands.json](src/commands.json) (53 Antigravity commands and 58 Codex CLI commands). When editing entries, keep both `en` and `zh` descriptions updated and configure `args`, `aliases`, `danger`, and `autoEnter` as needed.

### Local Development & Build

Requires Node.js 20+, pnpm 9, Rust 1.92+, and platform [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
pnpm install --frozen-lockfile
pnpm dev          # Preview frontend in browser (main / orb.html)
pnpm tauri dev    # Run desktop app in dev mode
pnpm tauri build  # Build platform binaries and installers
```

Ad-hoc signed macOS build:

```sh
APPLE_SIGNING_IDENTITY=- pnpm tauri build --bundles app,dmg -- --locked
```

</details>

## License

Licensed under the [MIT License](LICENSE).
