# Agent HUD

简体中文 · [English](README_en.md)

**专为 AI 编程助手打造的桌面命令速查面板与边缘悬浮球。**  
内置 **111 条中英双语命令**，覆盖 **Antigravity** 与 **Codex CLI**，纯本地离线运行，支持 Windows 与 macOS。

> 当前版本：**v0.0.3** · 前往 [GitHub Releases](https://github.com/dethan3/Agent-HUD/releases) 下载安装包

<!-- 后续上传演示视频到 GitHub 后，将生成的 user-attachments 链接直接粘贴在此处，即可在页面内原生播放 -->

## 为什么使用 Agent HUD？

在终端、IDE 和聊天框之间频繁切换时，记住上百条斜杠命令、参数格式与别名并不轻松。Agent HUD 常驻在屏幕边缘，随时一键呼出、即搜即用、点选自动粘贴，让你的思路不被打断。

- **边缘悬浮球，随手呼出**：日常贴边半隐藏不占空间，鼠标划过即可展开扇形分类轮盘，拖动可停靠在屏幕任意位置并自动记忆。
- **跨工具双语搜索**：输入中文、英文、命令名、别名或参数即可跨工具检索；优先精准匹配命令与说明，无直接命中时自动回退匹配分类，并用 `AGY` / `CDX` 徽标清晰标注来源。
- **一键自动粘贴**：点击命令即可自动粘贴到刚才所在的终端、编辑器或输入框；带参数的命令会自动补一个末尾空格，方便直接继续输入。
- **纯本地、零联网、安全可控**：完全离线运行，不收集也不上传任何数据；高危命令默认要求二次确认且永不自动回车；粘贴后会自动恢复你原有的剪贴板文本。

## 快速上手

### 1. 下载安装

| 平台 | 安装方式 |
| --- | --- |
| **macOS (Apple Silicon)** | 打开 `.dmg`，将 **Agent HUD** 拖入「应用程序」。首次使用自动粘贴时，在「系统设置 → 隐私与安全性 → 辅助功能」中勾选启用 **Agent HUD** 即可。 |
| **Windows (x64)** | 直接运行便携版 `agent-hud.exe`，或使用 EXE / MSI 安装包（需系统内置 Microsoft Edge WebView2 Runtime）。 |

> macOS 安装包采用临时签名、未经过 Apple 公证，首次打开如遇系统提示，可参考 [Apple 官方说明](https://support.apple.com/zh-cn/102445) 允许打开。本地更新版本后如提示重新授权，请先在「辅助功能」中移除旧条目再重新添加当前版本。

### 2. 三步使用

1. 将光标停留在目标终端、编辑器或输入框中。
2. 按 `Alt + Shift + Space`（macOS 为 `Option + Shift + Space`）呼出主面板，或让鼠标划过屏幕边缘的悬浮球。
3. 搜索或点选命令即可自动粘贴；如需手动粘贴，也可以点击卡片右上角的「复制」。

### 3. 常用快捷键

| 操作 | 快捷键 |
| --- | --- |
| 显示 / 隐藏主窗口 | `Alt + Shift + Space`（macOS：`Option + Shift + Space`） |
| 聚焦搜索框 | `/` 或 `Ctrl / Cmd + K` |
| 切换 Antigravity / Codex CLI | `Ctrl + Tab`（搜索框未聚焦时） |
| 快速切换分类 | 数字键 `1` ~ `5`（搜索框未聚焦时） |
| 关闭弹窗 / 清空搜索 / 隐藏窗口 | `Esc` |
| 移动主窗口 | 按住顶部栏空白处拖动 |

## 贴心细节

- **跟随系统习惯**：界面语言（简中/英文）、浅色/深色主题与系统托盘菜单默认跟随系统，也可在设置中手动指定。
- **兼容多种终端**：Windows 默认使用 `Ctrl + V` 粘贴，可在设置中切换为 `Ctrl + Shift + V` 或 `Shift + Insert`；macOS 使用 `Cmd + V`。
- **保护原剪贴板**：发出粘贴快捷键后，若原剪贴板为文本且期间未被改写，会自动恢复原文本（图片或文件等非文本内容不会被恢复）。
- **常驻托盘**：关闭主窗口会自动隐藏到系统托盘，可在托盘菜单中随时开关悬浮球或退出应用。

<details>
<summary><strong>开发者与自定义命令库说明</strong></summary>

### 自定义命令库

主窗口与悬浮球共用 [src/commands.json](src/commands.json)（当前内置 Antigravity 53 条、Codex CLI 58 条）。新增或修改命令时，请同步维护 `zh` / `en` 双语说明，并按需配置 `args`、`aliases`、`danger` 和 `autoEnter`。

### 本地开发与构建

环境要求：Node.js 20+、pnpm 9、Rust 1.92+ 及对应平台的 [Tauri 构建依赖](https://v2.tauri.app/start/prerequisites/)。

```sh
pnpm install --frozen-lockfile
pnpm dev          # 浏览器预览前端（主窗口 / orb.html）
pnpm tauri dev    # 启动桌面开发版
pnpm tauri build  # 构建当前平台安装包
```

macOS 临时签名打包命令：

```sh
APPLE_SIGNING_IDENTITY=- pnpm tauri build --bundles app,dmg -- --locked
```

</details>

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
