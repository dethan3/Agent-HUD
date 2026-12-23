import { invoke, isTauri } from "@tauri-apps/api/core";
import commandsRaw from "./commands.json";
import { LangSetting, ResolvedLang, UI_TEXT, resolveLang } from "./i18n";

export type ToolKey = keyof typeof commandsRaw;
export type ThemeSetting = "system" | "light" | "dark";
export type PasteMode = "ctrl_shift_v" | "shift_insert" | "ctrl_v";
export type PasteOutcome = "shortcut_sent" | "copied" | "copied_needs_accessibility" | "copied_no_target";

export function pasteFeedback(outcome: PasteOutcome, lang: ResolvedLang): string {
  const text = UI_TEXT[lang];
  switch (outcome) {
    case "shortcut_sent": return text.toastPasteSent;
    case "copied": return text.toastCopied;
    case "copied_needs_accessibility": return text.toastPasteNeedsAccessibility;
    case "copied_no_target": return text.toastPasteNoTarget;
  }
}

export async function copyCommand(cmd: string): Promise<void> {
  if (isTauri()) {
    await invoke("copy_command", { cmd });
  } else {
    await navigator.clipboard.writeText(cmd);
  }
}

let toastTimer: number | undefined;

export function showToast(message: string) {
  let toast = document.getElementById("hud-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "hud-toast";
    toast.className = "hud-toast";
    toast.setAttribute("role", "status");
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 1600);
}

export async function copyWithFeedback(cmd: string, lang: ResolvedLang) {
  const text = UI_TEXT[lang];
  try {
    await copyCommand(cmd);
    showToast(text.toastCopied);
  } catch {
    showToast(text.toastCopyFailed);
  }
}

export interface CommandItem {
  cmd: string;
  args: string;
  aliases: string[];
  zh: string;
  en: string;
  size: "hero" | "wide" | "tall" | "std";
  danger: boolean;
  autoEnter: boolean;
}

export interface CategoryDef {
  id: string;
  num: string;
  color: string;
  zh: string;
  en: string;
  shortZh: string;
  shortEn: string;
  items: CommandItem[];
}

export interface ToolDef {
  name: string;
  tag: string;
  categories: CategoryDef[];
}

export const COMMANDS = commandsRaw as Record<ToolKey, ToolDef>;
export const TOOL_KEYS = Object.keys(COMMANDS) as ToolKey[];

export interface AppSettings {
  theme: ThemeSetting;
  lang: LangSetting;
  orbEnabled: boolean;
  autoEnter: boolean;
  dangerConfirm: boolean;
  pasteMode: PasteMode;
  activeTool: ToolKey;
}

const STORAGE_KEY = "agent-hud-settings-v2";
const LEGACY_STORAGE_KEY = "agent-hud-settings-v1";

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "system",
  lang: "system",
  orbEnabled: true,
  autoEnter: false,
  dangerConfirm: true,
  pasteMode: "ctrl_v",
  activeTool: "antigravity",
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!legacy) return { ...DEFAULT_SETTINGS };
    const migrated: AppSettings = { ...DEFAULT_SETTINGS, ...JSON.parse(legacy) };
    if (migrated.pasteMode === "ctrl_shift_v") migrated.pasteMode = DEFAULT_SETTINGS.pasteMode;
    return migrated;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: AppSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
}

export function applyTheme(theme: ThemeSetting): void {
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const resolved = theme === "system" ? (prefersDark ? "dark" : "light") : theme;
  document.documentElement.setAttribute("data-theme", resolved);
}

export function getEffectiveLang(s: AppSettings): ResolvedLang {
  return resolveLang(s.lang);
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderDangerConfirmation(cmd: string, lang: ResolvedLang): string {
  const txt = UI_TEXT[lang];
  return `
    <div class="modal-backdrop" id="danger-backdrop">
      <div class="modal-card modal-sm" role="dialog" aria-modal="true" aria-labelledby="danger-title">
        <div class="modal-title danger-title" id="danger-title">${txt.dangerTitle}</div>
        <p class="danger-body">${txt.dangerBodyPrefix} <code>${escapeHtml(cmd.trim())}</code></p>
        <div class="modal-footer">
          <button class="btn-ghost" id="btn-danger-cancel">${txt.dangerCancel}</button>
          <button class="btn-danger" id="btn-danger-confirm">${txt.dangerProceed}</button>
        </div>
      </div>
    </div>
  `;
}

/**
 * Generate an SVG path for a rounded annular sector (optical arc slice).
 * Angles are in degrees, 0 deg = right (3 o'clock), clockwise positive.
 */
export function roundedSectorPath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number,
  cornerR = 7
): string {
  const rad = (d: number) => (d * Math.PI) / 180;
  const a1 = rad(startDeg);
  const a2 = rad(endDeg);
  const dOuter = cornerR / rOuter;
  const dInner = cornerR / rInner;

  const p1x = cx + (rInner + cornerR) * Math.cos(a1);
  const p1y = cy + (rInner + cornerR) * Math.sin(a1);
  const p2x = cx + (rOuter - cornerR) * Math.cos(a1);
  const p2y = cy + (rOuter - cornerR) * Math.sin(a1);

  const p3x = cx + rOuter * Math.cos(a1 + dOuter);
  const p3y = cy + rOuter * Math.sin(a1 + dOuter);
  const p4x = cx + rOuter * Math.cos(a2 - dOuter);
  const p4y = cy + rOuter * Math.sin(a2 - dOuter);

  const p5x = cx + (rOuter - cornerR) * Math.cos(a2);
  const p5y = cy + (rOuter - cornerR) * Math.sin(a2);
  const p6x = cx + (rInner + cornerR) * Math.cos(a2);
  const p6y = cy + (rInner + cornerR) * Math.sin(a2);

  const p7x = cx + rInner * Math.cos(a2 - dInner);
  const p7y = cy + rInner * Math.sin(a2 - dInner);
  const p8x = cx + rInner * Math.cos(a1 + dInner);
  const p8y = cy + rInner * Math.sin(a1 + dInner);

  const c1x = cx + rOuter * Math.cos(a1);
  const c1y = cy + rOuter * Math.sin(a1);
  const c2x = cx + rOuter * Math.cos(a2);
  const c2y = cy + rOuter * Math.sin(a2);
  const c3x = cx + rInner * Math.cos(a2);
  const c3y = cy + rInner * Math.sin(a2);
  const c4x = cx + rInner * Math.cos(a1);
  const c4y = cy + rInner * Math.sin(a1);

  return [
    `M ${p1x.toFixed(2)} ${p1y.toFixed(2)}`,
    `L ${p2x.toFixed(2)} ${p2y.toFixed(2)}`,
    `Q ${c1x.toFixed(2)} ${c1y.toFixed(2)} ${p3x.toFixed(2)} ${p3y.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 0 1 ${p4x.toFixed(2)} ${p4y.toFixed(2)}`,
    `Q ${c2x.toFixed(2)} ${c2y.toFixed(2)} ${p5x.toFixed(2)} ${p5y.toFixed(2)}`,
    `L ${p6x.toFixed(2)} ${p6y.toFixed(2)}`,
    `Q ${c3x.toFixed(2)} ${c3y.toFixed(2)} ${p7x.toFixed(2)} ${p7y.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 0 0 ${p8x.toFixed(2)} ${p8y.toFixed(2)}`,
    `Q ${c4x.toFixed(2)} ${c4y.toFixed(2)} ${p1x.toFixed(2)} ${p1y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export function outerAccentArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number
): string {
  const rad = (d: number) => (d * Math.PI) / 180;
  const x1 = cx + r * Math.cos(rad(startDeg));
  const y1 = cy + r * Math.sin(rad(startDeg));
  const x2 = cx + r * Math.cos(rad(endDeg));
  const y2 = cy + r * Math.sin(rad(endDeg));
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}
