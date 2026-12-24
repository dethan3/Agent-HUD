import { invoke, isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import {
  AppSettings,
  COMMANDS,
  CommandItem,
  PasteOutcome,
  TOOL_KEYS,
  applyTheme,
  copyCommand,
  copyWithFeedback,
  escapeHtml,
  getEffectiveLang,
  loadSettings,
  outerAccentArc,
  pasteFeedback as describePasteOutcome,
  renderDangerConfirmation,
  roundedSectorPath,
  saveSettings,
} from "./shared";
import { UI_TEXT } from "./i18n";

const LEAVE_COLLAPSE_MS = 220;
const IDLE_COLLAPSE_MS = 3000;
const HOVER_REOPEN_DELAY_MS = 400;

let settings: AppSettings = loadSettings();
let expanded = false;
let activeCatIdx: number | null = null;
let collapseTimer: number | null = null;
let pendingDanger: string | null = null;
let pasteInProgress = false;
let pasteFeedback: Exclude<PasteOutcome, "shortcut_sent"> | "failed" | null = null;
let hoverTimer: number | null = null;
let viewRequest = 0;
let layout: OrbLayout = { dock: "right", opensLeft: true };
let drag: { id: number; x: number; y: number; moving: boolean; watchMouse: boolean } | null = null;
let movePending: Promise<boolean> | null = null;
let finishingDrag = false;
let hoverBlockedUntil = 0;
let lastDragPollAt = 0;

interface OrbLayout {
  dock: "floating" | "left" | "right";
  opensLeft: boolean;
}

interface OrbDragUpdate extends OrbLayout {
  finished: boolean;
}

function applyLayout(next: OrbLayout) {
  const directionChanged = layout.opensLeft !== next.opensLeft;
  layout = next;
  const root = document.getElementById("orb-app")!;
  root.dataset.dock = layout.dock;
  root.dataset.opens = layout.opensLeft ? "left" : "right";
  if (expanded && directionChanged) render();
}

async function setView(view: "collapsed" | "wheel" | "commands") {
  if (!isTauri()) return;
  const request = ++viewRequest;
  try {
    const next = await invoke<OrbLayout>("set_orb_view", { view });
    if (next && request === viewRequest) applyLayout(next);
  } catch {
    // The existing window layout remains usable if a resize fails.
  }
}

function cancelHover() {
  if (hoverTimer !== null) window.clearTimeout(hoverTimer);
  hoverTimer = null;
}

function cancelCollapse() {
  if (collapseTimer !== null) {
    window.clearTimeout(collapseTimer);
    collapseTimer = null;
  }
}

function expandOrb() {
  if (pasteInProgress || drag || finishingDrag) return;
  cancelHover();
  cancelCollapse();
  if (!expanded) {
    pasteFeedback = null;
    expanded = true;
    void setView("wheel");
    render();
    scheduleCollapse(true);
  }
}

function collapseOrb() {
  cancelHover();
  cancelCollapse();
  expanded = false;
  activeCatIdx = null;
  void setView("collapsed");
  render();
}

function scheduleCollapse(idle = false) {
  cancelCollapse();
  if (!expanded || pendingDanger !== null || drag || finishingDrag) return;
  if (idle && activeCatIdx !== null) return;
  collapseTimer = window.setTimeout(() => {
    if (idle) hoverBlockedUntil = Date.now() + HOVER_REOPEN_DELAY_MS;
    collapseOrb();
  }, idle ? IDLE_COLLAPSE_MS : LEAVE_COLLAPSE_MS);
}

function renderSemiWheel(): string {
  const cats = COMMANDS[settings.activeTool].categories;
  const lang = getEffectiveLang(settings);
  const cx = layout.opensLeft ? 176 : 30;
  const cy = 220;
  const rIn = 52;
  const rOut = 156;
  const totalSpan = 164;
  const startBase = (layout.opensLeft ? 180 : 0) - totalSpan / 2;
  const gap = 3.2;
  const step = totalSpan / cats.length;

  const slices = cats
    .map((cat, idx) => {
      const slot = layout.opensLeft ? idx : cats.length - 1 - idx;
      const s = startBase + slot * step + gap / 2;
      const e = startBase + (slot + 1) * step - gap / 2;
      const mid = ((s + e) / 2) * (Math.PI / 180);
      const isActive = idx === activeCatIdx;
      const offset = isActive ? 10 : 0;
      const tx = (Math.cos(mid) * offset).toFixed(2);
      const ty = (Math.sin(mid) * offset).toFixed(2);

      const d = roundedSectorPath(cx, cy, rIn, rOut, s, e, 7);
      const arc = outerAccentArc(cx, cy, rOut - 3.5, s + 2.5, e - 2.5);
      const labelR = (rIn + rOut) / 2 + 2;
      const lx = (cx + labelR * Math.cos(mid)).toFixed(1);
      const ly = (cy + labelR * Math.sin(mid)).toFixed(1);
      const label = lang === "zh" ? cat.shortZh : cat.shortEn;
      const name = lang === "zh" ? cat.zh : cat.en;

      return `
        <g class="wheel-slice ${isActive ? "active" : ""}" data-idx="${idx}" role="button" tabindex="0"
           aria-label="${escapeHtml(name)}" aria-pressed="${isActive}"
           style="--slice-color:${cat.color}; transform:translate(${tx}px, ${ty}px);">
          <path class="slice-body" d="${d}" />
          <path class="slice-arc" d="${arc}" />
          <text class="slice-num" x="${lx}" y="${Number(ly) - 6}" text-anchor="middle">${escapeHtml(cat.num)}</text>
          <text class="slice-label" x="${lx}" y="${Number(ly) + 9}" text-anchor="middle">${escapeHtml(label)}</text>
        </g>`;
    })
    .join("");

  return `
    <svg class="orb-wheel-svg" viewBox="0 0 206 440">
      ${slices}
    </svg>
  `;
}

async function pasteFromOrb(cmd: string, autoEnter: boolean) {
  if (pasteInProgress) return;
  pasteInProgress = true;
  pasteFeedback = null;
  cancelCollapse();
  pendingDanger = null;
  expanded = false;
  activeCatIdx = null;
  render();
  try {
    const outcome = isTauri()
      ? await invoke<PasteOutcome>("paste_command", {
          cmd,
          autoEnter,
          pasteMode: settings.pasteMode,
        })
      : await copyCommand(cmd).then(() => "copied" as const);
    if (outcome !== "shortcut_sent") pasteFeedback = outcome;
  } catch {
    pasteFeedback = "failed";
    void setView("collapsed");
  } finally {
    pasteInProgress = false;
    render();
  }
}

function selectCommand(item: CommandItem) {
  const cmd = item.args ? `${item.cmd} ` : item.cmd;
  if (item.danger && settings.dangerConfirm) {
    cancelCollapse();
    pendingDanger = cmd;
    render();
    return;
  }
  void pasteFromOrb(cmd, settings.autoEnter && item.autoEnter && !item.danger);
}

function cancelConfirmation() {
  pendingDanger = null;
  render();
  if (!document.getElementById("orb-expanded-wrap")?.matches(":hover")) {
    scheduleCollapse();
  }
}

function bindDrag(button: HTMLElement | null) {
  if (!isTauri()) return;
  button?.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || pasteInProgress || finishingDrag || drag) return;
    cancelHover();
    cancelCollapse();
    drag = {
      id: event.pointerId,
      x: event.screenX,
      y: event.screenY,
      moving: false,
      watchMouse: event.pointerType === "mouse" && /Windows/.test(navigator.userAgent),
    };
    button.setPointerCapture(event.pointerId);
  });
}

function moveOrb() {
  if (!drag?.moving || movePending) return;
  const { id, watchMouse } = drag;
  lastDragPollAt = performance.now();
  movePending = invoke<OrbDragUpdate>("drag_orb", { finished: false, watchMouse })
    .then((next) => {
      if (!next) return false;
      applyLayout(next);
      if (next.finished && drag?.id === id) drag = null;
      return next.finished;
    })
    .catch(() => false)
    .finally(() => {
      movePending = null;
      // A nonactivating Windows window may stop receiving pointer events outside its bounds.
      if (watchMouse && drag?.id === id) {
        const wait = 16 - (performance.now() - lastDragPollAt);
        if (wait > 0) {
          window.setTimeout(() => {
            if (drag?.id === id) moveOrb();
          }, wait);
        } else {
          window.requestAnimationFrame(moveOrb);
        }
      }
    });
}

window.addEventListener("pointermove", (event) => {
  if (!drag || drag.id !== event.pointerId) return;
  if (!drag.moving) {
    if (Math.hypot(event.screenX - drag.x, event.screenY - drag.y) < 4) return;
    document.getElementById("orb-app")?.setPointerCapture(event.pointerId);
    drag.moving = true;
    ++viewRequest;
    expanded = false;
    activeCatIdx = null;
    pasteFeedback = null;
    render();
  }
  moveOrb();
});

async function finishDrag(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId) return;
  const { moving } = drag;
  if (event.type === "pointercancel" && moving && drag.watchMouse) return;
  drag = null;
  if (!moving) {
    if (activeCatIdx === null) scheduleCollapse(true);
    return;
  }
  finishingDrag = true;
  try {
    if (await movePending) return;
    const next = await invoke<OrbDragUpdate>("drag_orb", { finished: true, watchMouse: false });
    if (next) applyLayout(next);
  } catch {
    // A tray toggle may hide the orb while a drag is in progress.
  } finally {
    finishingDrag = false;
  }
}

window.addEventListener("pointerup", finishDrag);
window.addEventListener("pointercancel", finishDrag);

function render() {
  const root = document.getElementById("orb-app")!;
  const lang = getEffectiveLang(settings);
  const txt = UI_TEXT[lang];
  const toolDef = COMMANDS[settings.activeTool];
  const activeCat = activeCatIdx === null ? undefined : toolDef.categories[activeCatIdx];

  if (!expanded) {
    const title = pasteFeedback === "failed" ? txt.toastPasteFailed
      : pasteFeedback ? describePasteOutcome(pasteFeedback, lang) : txt.openOrb;
    root.innerHTML = `
      <div class="orb-dock-zone">
        <button class="orb-pill" id="orb-trigger" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">
          ${pasteFeedback ? `<span aria-hidden="true">${pasteFeedback === "failed" ? "!" : "⎘"}</span>` : `
          <svg class="orb-spark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"/>
          </svg>`}
        </button>
      </div>
    `;
    const trigger = document.getElementById("orb-trigger");
    trigger?.addEventListener("mouseenter", () => {
      if (drag || finishingDrag || Date.now() < hoverBlockedUntil) return;
      cancelHover();
      hoverTimer = window.setTimeout(expandOrb, 180);
    });
    trigger?.addEventListener("mouseleave", cancelHover);
    trigger?.addEventListener("click", () => {
      expandOrb();
      document.querySelector<SVGGElement>(".orb-wheel-svg .wheel-slice")?.focus();
    });
    bindDrag(trigger);
    return;
  }

  root.innerHTML = `
    <div class="orb-expanded-wrap" id="orb-expanded-wrap">
      ${activeCat ? `<div class="orb-bento-panel" ${pendingDanger !== null ? "inert" : ""}>
        <div class="orb-panel-head">
          <span class="orb-cat-title" style="color:${activeCat.color}">
            ${escapeHtml(lang === "zh" ? activeCat.zh : activeCat.en)}
          </span>
        </div>

        <div class="orb-bento-grid">
          ${activeCat.items
            .map((item) => {
              const desc = lang === "zh" ? item.zh : item.en;
              return `
                <div class="orb-card-wrap ${item.size === "hero" || item.size === "wide" ? "orb-span-2" : ""}">
                <button type="button" class="orb-card ${item.danger ? "is-danger" : ""}"
                        style="--cat-color:${escapeHtml(activeCat.color)}"
                        data-cmd="${escapeHtml(item.cmd)}">
                  <div class="card-head">
                    <span class="cmd-name">${escapeHtml(item.cmd)}</span>
                    ${item.danger ? `<span class="danger-tag">${txt.dangerBadge}</span>` : ""}
                  </div>
                  ${item.args ? `<div class="cmd-args">${escapeHtml(item.args)}</div>` : ""}
                  <div class="cmd-desc">${escapeHtml(desc)}</div>
                </button>
                <button type="button" class="copy-command" data-copy="${escapeHtml(item.cmd)}"
                        aria-label="${txt.copyCommand} ${escapeHtml(item.cmd)}">${txt.copyCommand}</button>
                </div>`;
            })
            .join("")}
        </div>
      </div>` : ""}

      <div class="orb-wheel-col" ${pendingDanger !== null ? "inert" : ""}>
        <div class="orb-tool-switch">
          ${TOOL_KEYS.map(
            (k) => `<button class="orb-tab ${k === settings.activeTool ? "active" : ""}" data-tool="${k}"
               aria-label="${COMMANDS[k].name}" aria-pressed="${k === settings.activeTool}">
              ${COMMANDS[k].tag}
            </button>`
          ).join("")}
        </div>
        ${renderSemiWheel()}
        <button class="orb-center-btn" id="orb-center-btn" title="${txt.openMain}">
          <svg class="orb-spark" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"/>
          </svg>
        </button>
      </div>
      ${pendingDanger !== null ? renderDangerConfirmation(pendingDanger, lang) : ""}
    </div>
  `;

  const wrap = document.getElementById("orb-expanded-wrap")!;
  wrap.addEventListener("pointermove", () => {
    if (activeCatIdx === null) scheduleCollapse(true);
  });

  if (pendingDanger !== null) {
    document.getElementById("danger-backdrop")?.addEventListener("click", (event) => {
      if (event.target === event.currentTarget) cancelConfirmation();
    });
    const cancel = document.getElementById("btn-danger-cancel");
    cancel?.addEventListener("click", cancelConfirmation);
    cancel?.focus();
    document.getElementById("btn-danger-confirm")?.addEventListener("click", () => {
      if (pendingDanger !== null) void pasteFromOrb(pendingDanger, false);
    });
    return;
  }

  const center = document.getElementById("orb-center-btn");
  bindDrag(center);
  center?.addEventListener("click", () => {
    collapseOrb();
    invoke("show_main_window").catch(() => {});
  });

  document.querySelectorAll<HTMLButtonElement>(".orb-tab").forEach((btn) => {
    btn.onclick = (event) => {
      const tool = btn.dataset.tool as AppSettings["activeTool"];
      if (settings.activeTool === tool) return;
      if (activeCatIdx !== null) void setView("wheel");
      settings.activeTool = tool;
      activeCatIdx = null;
      saveSettings(settings);
      emit("settings-updated", settings).catch(() => {});
      render();
      scheduleCollapse(true);
      if (event.detail === 0) {
        document.querySelector<HTMLButtonElement>(".orb-tab.active")?.focus();
      }
    };
  });

  document.querySelectorAll<SVGGElement>(".wheel-slice").forEach((slice) => {
    const idx = Number(slice.dataset.idx);
    const select = (keyboard: boolean) => {
      if (activeCatIdx === idx) return;
      cancelCollapse();
      if (activeCatIdx === null) void setView("commands");
      activeCatIdx = idx;
      render();
      if (keyboard) {
        document.querySelector<SVGGElement>(".orb-wheel-svg .wheel-slice.active")?.focus();
      }
    };
    slice.addEventListener("click", () => select(false));
    slice.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      select(true);
    });
  });

  document.querySelectorAll<HTMLButtonElement>(".orb-card").forEach((btn) => {
    btn.onclick = () => {
      const item = activeCat?.items.find((i) => i.cmd === btn.dataset.cmd);
      if (item) selectCommand(item);
    };
  });
  document.querySelectorAll<HTMLButtonElement>(".orb-card-wrap .copy-command").forEach((button) => {
    button.onclick = () => {
      const item = activeCat?.items.find((entry) => entry.cmd === button.dataset.copy);
      if (item) void copyWithFeedback(item.args ? `${item.cmd} ` : item.cmd, lang);
    };
  });
}

window.addEventListener("keydown", (event) => {
  if (!expanded) return;
  if (event.key !== "Escape") {
    if (activeCatIdx === null) scheduleCollapse(true);
    return;
  }
  if (pendingDanger !== null) {
    cancelConfirmation();
  } else {
    collapseOrb();
  }
});

window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (settings.theme === "system") applyTheme("system");
});

if (isTauri()) {
  void listen<AppSettings>("settings-updated", (ev) => {
    const toolChanged = settings.activeTool !== ev.payload.activeTool;
    settings = { ...settings, ...ev.payload };
    if (!settings.orbEnabled) {
      drag = null;
      cancelHover();
      cancelCollapse();
      pendingDanger = null;
      expanded = false;
      activeCatIdx = null;
    } else if (toolChanged && activeCatIdx !== null) {
      pendingDanger = null;
      activeCatIdx = null;
      void setView("wheel");
      scheduleCollapse(true);
    }
    applyTheme(settings.theme);
    render();
  });

  void listen<boolean>("orb-toggled", (ev) => {
    settings.orbEnabled = ev.payload;
    if (!ev.payload) drag = null;
    hoverBlockedUntil = 0;
    cancelHover();
    cancelCollapse();
    pendingDanger = null;
    expanded = false;
    activeCatIdx = null;
    render();
    if (ev.payload) void setView("collapsed");
  });
}

applyTheme(settings.theme);
const orbRoot = document.getElementById("orb-app")!;
orbRoot.addEventListener("mouseenter", () => {
  if (expanded) scheduleCollapse(true);
});
orbRoot.addEventListener("mouseleave", () => scheduleCollapse());
applyLayout(layout);
render();
void setView("collapsed");
