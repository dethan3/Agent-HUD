# Agent HUD

简体中文 · [English](README_en.md)

**当前版本：0.0.2 预览版（Beta）**

适用于 Windows 和 macOS 的桌面命令速查工具。内置 **111 条双语命令**，覆盖 Antigravity 和 Codex CLI。通过主窗口搜索命令，或用桌面浮球快速找到分类，再把命令粘贴到终端、编辑器或对话框。

## 快速开始

在 [GitHub Release v0.0.2](https://github.com/dethan3/Agent-HUD/releases/tag/v0.0.2) 下载 Windows x64 或 macOS Apple Silicon 安装包。你也可以按下方的[本地开发与构建](#本地开发与构建)说明自行构建。

| 平台 | 启动方式 |
| --- | --- |
| Windows x64 | 双击便携版 `agent-hud.exe`，或运行 EXE / MSI 安装包。应用依赖 Microsoft Edge WebView2 Runtime。 |
| macOS Apple Silicon | 打开 `.dmg`，将 Agent HUD 拖到「应用程序」。在「系统设置 → 隐私与安全性 → 辅助功能」中启用 Agent HUD，才可使用自动粘贴。 |

这版 macOS 安装包采用临时签名，未经过 Apple 公证。若首次打开时出现提示，请参照 Apple 的说明。 [Apple 支持](https://support.apple.com/zh-cn/102445)

## 使用方法

1. 先把光标放到要接收命令的输入框。
2. 用 `Alt + Shift + Space`（macOS 上为 `Option + Shift + Space`）呼出主窗口，搜索命令或切换分类。也可以让鼠标划过浮球，再点选分类展开命令卡片。
3. 点选命令自动粘贴，或用卡片上的「复制」按钮手动粘贴。有参数的命令会保留一个末尾空格，方便接着填写。

**悬浮球和托盘。** 按住浮球即可拖动。贴到屏幕左缘或右缘时，浮球和图标都只露出一半。轮盘在鼠标移开后收回，如果没有选择分类，约 3 秒无操作也会收回。浮球位置会在重启后保留。关闭主窗口会将它隐藏到托盘。托盘菜单里的「显示悬浮球」带勾时表示浮球已开启。

**双语搜索。** 可以输入中文、英文、命令或别名。搜索同时匹配参数、双语说明和分类名称。界面、主题和托盘语言默认跟随系统，也可在设置里切换界面语言和主题。

**自动粘贴。** Windows 默认使用 `Ctrl+V`，可按终端的快捷键改用 `Ctrl+Shift+V` 或 `Shift+Insert`。macOS 使用 `Cmd+V`。自动回车默认关闭，标记为高危的命令默认要求二次确认，且始终禁用自动回车。

发出粘贴快捷键后，如果原有剪贴板文本可读，且剪贴板期间未被替换，Agent HUD 会恢复原文本。若快捷键发送失败且命令仍在剪贴板，可手动粘贴。

如果更新本地构建后提示需要授权，请到「系统设置 → 隐私与安全性 → 辅助功能」移除旧的 Agent HUD 条目，再添加「应用程序」中的当前版本。若提示找不到目标，先点目标应用的输入框，再呼出 HUD。

## 快捷键

| 操作 | 快捷键 |
| --- | --- |
| 显示或隐藏主窗口 | `Alt + Shift + Space` |
| 聚焦搜索框 | `/` 或 `Ctrl/Cmd + K` |
| 切换 Antigravity / Codex CLI | `Ctrl + Tab`，焦点在搜索框外时 |
| 切换分类 | `1` 到 `5`，焦点在搜索框外时 |
| 关闭弹窗、清空搜索或隐藏主窗口 | `Esc`，依当前状态执行 |
| 移动主窗口 | 按住顶部栏空白处拖动 |

## 本地开发与构建

浏览器预览需要 Node.js 20+ 和 pnpm 9。桌面开发和打包还需要 Rust 1.92 或更新的稳定版，以及目标平台的 Tauri 构建依赖。Windows 需要 Microsoft C++ Build Tools 和 WebView2，macOS 桌面开发可使用 Xcode Command Line Tools。 [Tauri 环境要求](https://v2.tauri.app/start/prerequisites/)

先在项目根目录安装依赖。

```sh
pnpm install --frozen-lockfile
```

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 用 Vite 快速预览 [主窗口](http://localhost:1420/) 或 [悬浮球](http://localhost:1420/orb.html)。前端改动会自动更新。 |
| `pnpm tauri dev` | 在目标系统上运行桌面开发版，验证窗口拖动、托盘和跨应用粘贴。首次编译后，前端继续热更新。Rust 改动触发增量编译。 |
| `pnpm tauri build` | 构建当前平台的可执行文件及安装包。 |

使用默认目录进行本机构建时，可在以下位置找到产物。

| 产物 | 路径 |
| --- | --- |
| Windows 便携版 | `src-tauri/target/release/agent-hud.exe` |
| Windows 安装包 | `src-tauri/target/release/bundle/nsis/` 或 `src-tauri/target/release/bundle/msi/` |
| macOS DMG | `src-tauri/target/release/bundle/dmg/` |

## 自动构建与发版

日常推送 `main` 不触发打包。需要 Windows 预览包时，推送匹配 `v*` 的标签，或在 **Actions** 中手动运行工作流。产物会上传为 `agent-hud-preview-windows`。 [Windows 构建工作流](.github/workflows/release.yml)

发版前，先同步 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 和 `src-tauri/tauri.conf.json` 的版本号，再提交、打标签并推送标签。Windows 产物从**该标签触发的 Actions 构建**下载。在 Apple Silicon Mac 上，用同一个标签构建临时签名的 DMG。

```sh
git fetch origin --tags
git worktree add --detach ../agent-hud-macos-v0.0.2 v0.0.2
cd ../agent-hud-macos-v0.0.2
pnpm install --frozen-lockfile
APPLE_SIGNING_IDENTITY=- pnpm tauri build --bundles app,dmg -- --locked
```

在 GitHub 上用同一标签创建 Release 草稿，附上 Windows 便携版、EXE 和 MSI 安装包，以及 `src-tauri/target/release/bundle/dmg/` 里的 DMG。两端产物齐全后手动发布。Beta 版本勾选 **This is a pre-release**。 [GitHub Release 说明](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)

## 编辑命令库

[src/commands.json](src/commands.json) 是主窗口和浮球共用的命令库，目前包含 Antigravity 53 条和 Codex CLI 58 条。更新条目时请一并维护简中和英文说明（`zh`、`en`）。用 `args` 标注参数，`aliases` 记录别名，`danger` 和 `autoEnter` 控制确认和回车行为。命令是否可用取决于你安装的 CLI 版本。
