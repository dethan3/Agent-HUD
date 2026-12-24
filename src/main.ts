import { invoke, isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  AppSettings,
  COMMANDS,
  CommandItem,
  PasteOutcome,
  TOOL_KEYS,
  ToolKey,
  applyTheme,
  copyCommand,
  copyWithFeedback,
  escapeHtml,
  getEffectiveLang,
  loadSettings,
  outerAccentArc,
  pasteFeedback,
  renderDangerConfirmation,
  roundedSectorPath,
  saveSettings,
  showToast,
} from "./shared";
import { UI_TEXT } from "./i18n";

let settings: AppSettings = loadSettings();
let activeCatIdx = 0;
let searchQuery = "";
let composingSearch = false;
let settingsOpen = false;
let pendingDanger: { cmd: string; autoEnter: boolean } | null = null;
let highlightCmd: string | null = null;
let pasteInProgress = false;

function t() {
  return UI_TEXT[getEffectiveLang(settings)];
}

function syncAllWindows() {
  saveSettings(settings);
  applyTheme(settings.theme);
  const lang = getEffectiveLang(settings);
  invoke("update_tray_language", { lang }).catch(() => {});
  emit("settings-updated", settings).catch(() => {});
}

async function pasteFromMain(cmd: string, autoEnter: boolean) {
  if (pasteInProgress) return;
  pasteInProgress = true;
  try {
    const result = isTauri()
      ? await invoke<PasteOutcome>("paste_command", {
          cmd,
          autoEnter,
          pasteMode: settings.pasteMode,
        })
      : await copyCommand(cmd).then(() => "copied" as const);
    showToast(pasteFeedback(result, getEffectiveLang(settings)));
  } catch {
    showToast(t().toastPasteFailed);
  } finally {
    pasteInProgress = false;
  }
}

function executeCommand(rawCmd: string, item: CommandItem, overrideAutoEnter?: boolean) {
  const textToSend = item.args ? `${rawCmd} ` : rawCmd;
  const shouldEnter =
    overrideAutoEnter !== undefined
      ? overrideAutoEnter
      : settings.autoEnter && item.autoEnter && !item.danger;

  if (item.danger && settings.dangerConfirm && overrideAutoEnter === undefined) {
    pendingDanger = { cmd: textToSend, autoEnter: false };
    render();
    return;
  }

  void pasteFromMain(textToSend, shouldEnter);
}

function getSearchResults() {
  const q = searchQuery.trim().toLowerCase();
  if (!q) return [];
  const primary: { tool: ToolKey; catIdx: number; color: string; item: CommandItem }[] = [];
  const categoryMatches: { tool: ToolKey; catIdx: number; color: string; item: CommandItem }[] = [];
  for (const tk of TOOL_KEYS) {
    const toolDef = COMMANDS[tk];
    toolDef.categories.forEach((cat, ci) => {
      const catHay = [cat.zh, cat.en, cat.shortZh, cat.shortEn].join(" ").toLowerCase();
      const catMatched = catHay.includes(q);
      cat.items.forEach((item) => {
        const hay = [item.cmd, item.args, item.zh, item.en, ...item.aliases]
          .join(" ")
          .toLowerCase();
        if (hay.includes(q)) {
          primary.push({ tool: tk, catIdx: ci, color: cat.color, item });
        } else if (catMatched) {
          categoryMatches.push({ tool: tk, catIdx: ci, color: cat.color, item });
        }
      });
    });
  }
  return primary.length > 0 ? primary : categoryMatches;
}

function renderSemiWheel(): string {
  const cats = COMMANDS[settings.activeTool].categories;
  const lang = getEffectiveLang(settings);
  const cx = 18;
  const cy = 225;
  const rIn = 62;
  const rOut = 178;
  const totalSpan = 166;
  const startBase = -totalSpan / 2;
  const gap = 3.2;
  const step = totalSpan / cats.length;

  const slices = cats
    .map((cat, idx) => {
      const s = startBase + idx * step + gap / 2;
      const e = startBase + (idx + 1) * step - gap / 2;
      const mid = ((s + e) / 2) * (Math.PI / 180);
      const isActive = idx === activeCatIdx;
      const offset = isActive ? 11 : 0;
      const tx = (Math.cos(mid) * offset).toFixed(2);
      const ty = (Math.sin(mid) * offset).toFixed(2);

      const d = roundedSectorPath(cx, cy, rIn, rOut, s, e, 7);
      const arc = outerAccentArc(cx, cy, rOut - 3.5, s + 2.5, e - 2.5);
      const labelR = (rIn + rOut) / 2 + 2;
      const lx = (cx + labelR * Math.cos(mid)).toFixed(1);
      const ly = (cy + labelR * Math.sin(mid)).toFixed(1);
      const label = lang === "zh" ? cat.shortZh : cat.shortEn;

      return `
        <g class="wheel-slice ${isActive ? "active" : ""}" data-idx="${idx}"
           style="--slice-color:${cat.color}; transform:translate(${tx}px, ${ty}px);">
          <path class="slice-body" d="${d}" />
          <path class="slice-arc" d="${arc}" />
          <text class="slice-num" x="${lx}" y="${Number(ly) - 7}" text-anchor="middle">${escapeHtml(cat.num)}</text>
          <text class="slice-label" x="${lx}" y="${Number(ly) + 9}" text-anchor="middle">${escapeHtml(label)}</text>
        </g>`;
    })
    .join("");

  return `
    <svg class="semi-wheel-svg" viewBox="0 0 218 450" aria-label="Category Wheel">
      <circle class="wheel-track" cx="${cx}" cy="${cy}" r="${rOut + 10}" />
      ${slices}
      <circle class="wheel-hub" cx="${cx}" cy="${cy}" r="${rIn - 12}" />
      <text class="wheel-hub-tag" x="${cx + 12}" y="${cy + 4}" text-anchor="middle">${escapeHtml(COMMANDS[settings.activeTool].tag)}</text>
    </svg>
  `;
}

function renderCard(item: CommandItem, color: string, extraMeta?: { tool: ToolKey; catIdx: number }): string {
  const lang = getEffectiveLang(settings);
  const desc = lang === "zh" ? item.zh : item.en;
  const isHighlighted = highlightCmd === item.cmd;
  const sizeClass = searchQuery.trim() ? "size-std" : `size-${item.size}`;
  const escapedCmd = escapeHtml(item.cmd);
  const aliasesHtml = item.aliases.length
    ? `<div class="alias-row">${item.aliases
        .map((a) => {
          const escapedAlias = escapeHtml(a);
          return `<span class="alias-pill" data-alias="${escapedAlias}" title="${escapedAlias}">${escapedAlias}</span>`;
        })
        .join("")}</div>`
    : "";
  const toolBadgeHtml = extraMeta
    ? `<span class="tool-badge" title="${escapeHtml(COMMANDS[extraMeta.tool].name)}">${escapeHtml(COMMANDS[extraMeta.tool].tag)}</span>`
    : "";

  return `
    <div class="bento-card ${sizeClass} ${item.danger ? "is-danger" : ""} ${isHighlighted ? "is-pulse" : ""}"
         style="--cat-color:${escapeHtml(color)}"
         data-cmd="${escapedCmd}"
         ${extraMeta ? `data-search-tool="${extraMeta.tool}" data-search-cat="${extraMeta.catIdx}"` : ""}>
      <div class="card-head">
        <span class="cmd-name">${escapedCmd}</span>
        ${toolBadgeHtml}
        ${item.danger ? `<span class="danger-tag">${t().dangerBadge}</span>` : ""}
        <button type="button" class="copy-command" aria-label="${t().copyCommand} ${escapedCmd}">${t().copyCommand}</button>
      </div>
      ${item.args ? `<div class="cmd-args">${escapeHtml(item.args)}</div>` : ""}
      <div class="cmd-desc">${escapeHtml(desc)}</div>
      ${aliasesHtml}
    </div>
  `;
}

function renderStage(): string {
  const lang = getEffectiveLang(settings);
  const txt = t();
  const { categories } = COMMANDS[settings.activeTool];
  const activeCat = categories[activeCatIdx] || categories[0];
  const isSearching = searchQuery.trim().length > 0;
  const searchResults = isSearching ? getSearchResults() : [];

  return `
    <div class="stage-head">
      <div class="stage-title">
        <span class="stage-dot" style="background:${isSearching ? "var(--text-primary)" : activeCat.color}"></span>
        <span>${escapeHtml(isSearching ? txt.searchResultTitle : lang === "zh" ? activeCat.zh : activeCat.en)}</span>
      </div>
      <span class="stage-count">
        ${isSearching ? searchResults.length : activeCat.items.length} ${txt.itemsUnit}
      </span>
    </div>

    <div class="bento-grid">
      ${
        isSearching
          ? searchResults.length
            ? searchResults.map((r) => renderCard(r.item, r.color, { tool: r.tool, catIdx: r.catIdx })).join("")
            : `<div class="empty-state">${txt.searchEmpty}</div>`
          : activeCat.items.map((item) => renderCard(item, activeCat.color)).join("")
      }
    </div>
  `;
}

function render() {
  composingSearch = false;
  const app = document.getElementById("app")!;
  const lang = getEffectiveLang(settings);
  const txt = t();

  app.innerHTML = `
    <div class="hud-window">
      <header class="hud-nav">
        <div class="nav-left">
          <div class="tool-tabs">
            ${TOOL_KEYS.map(
              (k) => `<button class="tool-tab ${k === settings.activeTool ? "active" : ""}" data-tool="${k}">
                ${escapeHtml(COMMANDS[k].name)}
              </button>`
            ).join("")}
          </div>
        </div>

        <div class="nav-center">
          <div class="search-box">
            <svg class="search-ico" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8">
              <circle cx="9" cy="9" r="6"/><path d="M13.5 13.5L17 17" stroke-linecap="round"/>
            </svg>
            <input id="search-input" type="text" value="${escapeHtml(searchQuery)}" placeholder="${txt.searchPlaceholder}" autocomplete="off" />
            <button class="search-clear" id="search-clear" ${searchQuery.trim() ? "" : "hidden"}>×</button>
          </div>
        </div>

        <div class="nav-right">
          <button class="icon-btn" id="btn-settings" title="${txt.settings}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
              <path d="M10 3h4l.7 2.4 1.6.9 2.4-.6 2 3.5L19 11v2l1.7 1.8-2 3.5-2.4-.6-1.6.9L14 21h-4l-.7-2.4-1.6-.9-2.4.6-2-3.5L5 13v-2L3.3 9.2l2-3.5 2.4.6 1.6-.9Z"/>
              <circle cx="12" cy="12" r="3"/>
            </svg>
          </button>
          <button class="icon-btn" id="btn-close" title="${txt.closeToTray}">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8">
              <path d="M5 5l10 10M15 5L5 15" stroke-linecap="round"/>
            </svg>
          </button>
        </div>
      </header>

      <div class="hud-body">
        <aside class="wheel-rail">
          ${renderSemiWheel()}
        </aside>

        <main class="bento-stage">${renderStage()}</main>
      </div>

      ${
        settingsOpen
          ? `
        <div class="modal-backdrop" id="settings-backdrop">
          <div class="modal-card">
            <div class="modal-title">${txt.settings}</div>

            <div class="setting-row">
              <div class="setting-info">
                <div class="setting-name">${txt.themeLabel}</div>
              </div>
              <div class="seg-control">
                <button class="seg-btn ${settings.theme === "system" ? "active" : ""}" data-theme-set="system">${txt.themeSystem}</button>
                <button class="seg-btn ${settings.theme === "light" ? "active" : ""}" data-theme-set="light">${txt.themeLight}</button>
                <button class="seg-btn ${settings.theme === "dark" ? "active" : ""}" data-theme-set="dark">${txt.themeDark}</button>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-info">
                <div class="setting-name">${txt.langLabel}</div>
              </div>
              <div class="seg-control">
                <button class="seg-btn ${settings.lang === "system" ? "active" : ""}" data-lang-set="system">${txt.langSystem}</button>
                <button class="seg-btn ${settings.lang === "zh" ? "active" : ""}" data-lang-set="zh">${txt.langZh}</button>
                <button class="seg-btn ${settings.lang === "en" ? "active" : ""}" data-lang-set="en">${txt.langEn}</button>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-info">
                <div class="setting-name">${txt.orbLabel}</div>
                <div class="setting-desc">${txt.orbDesc}</div>
              </div>
              <input type="checkbox" class="toggle" id="chk-orb" ${settings.orbEnabled ? "checked" : ""} />
            </div>

            <div class="setting-row">
              <div class="setting-info">
                <div class="setting-name">${txt.autoEnterLabel}</div>
                <div class="setting-desc">${txt.autoEnterDesc}</div>
              </div>
              <input type="checkbox" class="toggle" id="chk-auto-enter" ${settings.autoEnter ? "checked" : ""} />
            </div>

            <div class="setting-row">
              <div class="setting-info">
                <div class="setting-name">${txt.dangerConfirmLabel}</div>
                <div class="setting-desc">${txt.dangerConfirmDesc}</div>
              </div>
              <input type="checkbox" class="toggle" id="chk-danger" ${settings.dangerConfirm ? "checked" : ""} />
            </div>

            <div class="setting-row">
              <div class="setting-info">
                <div class="setting-name">${txt.pasteModeLabel}</div>
                <div class="setting-desc">${txt.pasteModeDesc}</div>
              </div>
              <div class="seg-control">
                <button class="seg-btn ${settings.pasteMode === "ctrl_v" ? "active" : ""}" data-paste-set="ctrl_v">Ctrl+V</button>
                <button class="seg-btn ${settings.pasteMode === "ctrl_shift_v" ? "active" : ""}" data-paste-set="ctrl_shift_v">Ctrl+Shift+V</button>
                <button class="seg-btn ${settings.pasteMode === "shift_insert" ? "active" : ""}" data-paste-set="shift_insert">Shift+Ins</button>
              </div>
            </div>

            <div class="modal-footer">
              <button class="btn-danger-ghost" id="btn-quit">${txt.quitApp}</button>
              <button class="btn-primary" id="btn-settings-done">${txt.done}</button>
            </div>
          </div>
        </div>`
          : ""
      }

      ${pendingDanger ? renderDangerConfirmation(pendingDanger.cmd, lang) : ""}
    </div>
  `;

  bindEvents();
}

function bindEvents() {
  document.querySelector<HTMLElement>(".hud-nav")?.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || !isTauri() || !(event.target instanceof Element)) return;
    if (event.target.closest("button, input, a, select, textarea, [contenteditable]")) return;
    event.preventDefault();
    void getCurrentWindow().startDragging().catch(console.error);
  });

  document.querySelectorAll<HTMLButtonElement>(".tool-tab").forEach((btn) => {
    btn.onclick = () => {
      settings.activeTool = btn.dataset.tool as ToolKey;
      activeCatIdx = 0;
      syncAllWindows();
      render();
    };
  });

  const searchInput = document.querySelector<HTMLInputElement>("#search-input");
  const clearBtn = document.getElementById("search-clear");
  const stage = document.querySelector<HTMLElement>(".bento-stage");
  const rail = document.querySelector<HTMLElement>(".wheel-rail");
  if (searchInput && clearBtn && stage) {
    const updateSearch = () => {
      if (searchQuery === searchInput.value) return;
      searchQuery = searchInput.value;
      clearBtn.hidden = !searchQuery.trim();
      stage.innerHTML = renderStage();
      stage.scrollTop = 0;
      bindCards();
    };
    searchInput.addEventListener("compositionstart", () => { composingSearch = true; });
    searchInput.addEventListener("compositionend", () => {
      composingSearch = false;
      updateSearch();
    });
    searchInput.addEventListener("input", (event) => {
      if (!composingSearch && !(event as InputEvent).isComposing) updateSearch();
    });
    clearBtn.onclick = () => {
      searchInput.value = "";
      updateSearch();
      searchInput.focus();
    };
  }

  document.getElementById("btn-settings")?.addEventListener("click", () => {
    settingsOpen = true;
    render();
  });

  document.getElementById("btn-close")?.addEventListener("click", () => {
    if (isTauri()) void getCurrentWindow().hide();
  });

  // Hover switches categories during normal browsing; while searching, require an explicit click so passing the pointer over the wheel does not clear the query.
  rail?.addEventListener("mouseover", (event) => {
    if (composingSearch || searchQuery.trim()) return;
    const slice = event.target instanceof Element
      ? event.target.closest<SVGGElement>(".wheel-slice")
      : null;
    if (!slice || (event.relatedTarget instanceof Node && slice.contains(event.relatedTarget))) return;
    const idx = Number(slice.dataset.idx);
    if (activeCatIdx !== idx) {
      activeCatIdx = idx;
      render();
    }
  });

  rail?.addEventListener("click", (event) => {
    const slice = event.target instanceof Element
      ? event.target.closest<SVGGElement>(".wheel-slice")
      : null;
    if (!slice) return;
    const idx = Number(slice.dataset.idx);
    if (activeCatIdx !== idx || searchQuery) {
      activeCatIdx = idx;
      searchQuery = "";
      render();
    }
  });

  bindCards();

  // Settings modal bindings
  document.getElementById("settings-backdrop")?.addEventListener("click", (event) => {
    if (event.target !== event.currentTarget) return;
    settingsOpen = false;
    render();
  });
  document.getElementById("btn-settings-done")?.addEventListener("click", () => {
    settingsOpen = false;
    render();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-theme-set]").forEach((b) => {
    b.onclick = () => {
      settings.theme = b.dataset.themeSet as AppSettings["theme"];
      syncAllWindows();
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>("[data-lang-set]").forEach((b) => {
    b.onclick = () => {
      settings.lang = b.dataset.langSet as AppSettings["lang"];
      syncAllWindows();
      render();
    };
  });
  document.querySelectorAll<HTMLButtonElement>("[data-paste-set]").forEach((b) => {
    b.onclick = () => {
      settings.pasteMode = b.dataset.pasteSet as AppSettings["pasteMode"];
      syncAllWindows();
      render();
    };
  });
  document.getElementById("chk-orb")?.addEventListener("change", (e) => {
    settings.orbEnabled = (e.target as HTMLInputElement).checked;
    invoke("set_orb_visible", { visible: settings.orbEnabled }).catch(() => {});
    syncAllWindows();
  });
  document.getElementById("chk-auto-enter")?.addEventListener("change", (e) => {
    settings.autoEnter = (e.target as HTMLInputElement).checked;
    syncAllWindows();
  });
  document.getElementById("chk-danger")?.addEventListener("change", (e) => {
    settings.dangerConfirm = (e.target as HTMLInputElement).checked;
    syncAllWindows();
  });
  document.getElementById("btn-quit")?.addEventListener("click", () => {
    invoke("quit_app").catch(() => {});
  });

  // Danger modal bindings
  document.getElementById("danger-backdrop")?.addEventListener("click", (event) => {
    if (event.target !== event.currentTarget) return;
    pendingDanger = null;
    render();
  });
  document.getElementById("btn-danger-cancel")?.addEventListener("click", () => {
    pendingDanger = null;
    render();
  });
  document.getElementById("btn-danger-confirm")?.addEventListener("click", () => {
    if (!pendingDanger) return;
    const { cmd, autoEnter } = pendingDanger;
    pendingDanger = null;
    render();
    void pasteFromMain(cmd, autoEnter);
  });
}

function bindCards() {
  document.querySelectorAll<HTMLDivElement>(".bento-card").forEach((card) => {
    const cmdStr = card.dataset.cmd!;
    const searchTool = card.dataset.searchTool as ToolKey | undefined;
    const searchCat = card.dataset.searchCat !== undefined ? Number(card.dataset.searchCat) : undefined;



    card.addEventListener("click", (e) => {
      const target = e.target as HTMLElement;
      const aliasEl = target.closest<HTMLElement>(".alias-pill");
      const toolKey = searchTool || settings.activeTool;
      const catIdx = searchCat !== undefined ? searchCat : activeCatIdx;
      const item = COMMANDS[toolKey].categories[catIdx].items.find((i) => i.cmd === cmdStr);
      if (!item) return;

      if (target.closest(".copy-command")) {
        void copyWithFeedback(item.args ? `${item.cmd} ` : item.cmd, getEffectiveLang(settings));
        return;
      }

      if (aliasEl && aliasEl.dataset.alias) {
        executeCommand(aliasEl.dataset.alias, item);
        return;
      }

      if (searchTool !== undefined && searchCat !== undefined) {
        settings.activeTool = searchTool;
        activeCatIdx = searchCat;
        highlightCmd = item.cmd;
        window.setTimeout(() => {
          highlightCmd = null;
        }, 900);
      }

      executeCommand(item.cmd, item);
    });
  });
}

// Global keyboard shortcuts inside main window
window.addEventListener("keydown", (e) => {
  if (composingSearch || e.isComposing || e.keyCode === 229) return;
  const activeTag = document.activeElement?.tagName;
  if (e.key === "Escape") {
    if (pendingDanger) {
      pendingDanger = null;
      render();
    } else if (settingsOpen) {
      settingsOpen = false;
      render();
    } else if (searchQuery) {
      searchQuery = "";
      render();
    } else if (isTauri()) {
      void getCurrentWindow().hide();
    }
    return;
  }

  if (pendingDanger || settingsOpen) return;

  if ((e.key === "/" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) && activeTag !== "INPUT") {
    e.preventDefault();
    document.getElementById("search-input")?.focus();
    return;
  }

  if (e.key === "Tab" && e.ctrlKey && activeTag !== "INPUT") {
    e.preventDefault();
    const idx = TOOL_KEYS.indexOf(settings.activeTool);
    settings.activeTool = TOOL_KEYS[(idx + 1) % TOOL_KEYS.length];
    activeCatIdx = 0;
    syncAllWindows();
    render();
    return;
  }

  if (activeTag !== "INPUT" && ["1", "2", "3", "4", "5"].includes(e.key)) {
    const idx = Number(e.key) - 1;
    if (idx < COMMANDS[settings.activeTool].categories.length) {
      activeCatIdx = idx;
      render();
    }
  }
});

// Listen to system theme & cross-window settings sync
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (settings.theme === "system") applyTheme("system");
});

if (isTauri()) {
  void listen<AppSettings>("settings-updated", (ev) => {
    settings = { ...settings, ...ev.payload };
    applyTheme(settings.theme);
    render();
  });

  void listen<boolean>("orb-toggled", (ev) => {
    settings.orbEnabled = ev.payload;
    saveSettings(settings);
    if (settingsOpen) render();
  });
  void invoke("update_tray_language", { lang: getEffectiveLang(settings) }).catch(() => {});
  void invoke("set_orb_visible", { visible: settings.orbEnabled }).catch(() => {});
}

applyTheme(settings.theme);
render();
