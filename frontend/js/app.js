/* Application bootstrap: router for both languages, chrome behaviour, dialogs. */
import { api } from "./api.js";
import {
  store, loadPrefs, applyPrefs, cycleTheme, cycleFontSize, setLang, setLevel,
  ensureConfig, refreshStats, paintRails, syncMarks, savePrefs, ROUND_SIZES,
} from "./store.js?v=11";
import { esc, icon, openModal, toast } from "./ui.js?v=9";
import { primeVoices } from "./speech.js";
import { renderLanguages } from "./views/languages.js?v=2";
import { renderHub } from "./views/games.js?v=8";
import { renderRounds } from "./views/rounds.js?v=12";
import { renderLevels } from "./views/levels.js?v=8";
import { renderComplete } from "./views/complete.js";
import { renderReview } from "./views/review.js";
import { renderTypingGame } from "./games/typing.js?v=8";
import { renderMcq } from "./games/mcq.js";
import { renderImprove } from "./games/improve.js";
import { renderShadow } from "./games/shadow.js";
import { renderRain } from "./games/rain.js";
import { renderMatch } from "./games/match.js";
import { renderSearch } from "./games/search.js";

/* Every gameplay route exists once per language: /de/... and /en/... */
const LANGUAGE_ROUTES = [
  ["", renderHub, "home"],
  ["/games", renderHub, "games"],
  ["/rounds", renderRounds, "games"],
  ["/levels", renderLevels, ""],
  ["/marked", (v, p) => renderReview(v, { ...p, kind: "marked" }), ""],
  ["/mistakes", (v, p) => renderReview(v, { ...p, kind: "mistake" }), ""],
  ["/complete", renderComplete, ""],
  ["/play", (v, p) => renderTypingGame(v, { ...p, mode: p.mode || "word" }), ""],
  ["/fill", (v, p) => renderTypingGame(v, { ...p, mode: "sentence", session: true }), ""],
  ["/meaning", (v, p) => renderMcq(v, { ...p, kind: "image", session: true }), ""],
  ["/little-words", (v, p) => renderMcq(v, { ...p, kind: "word", session: true, little: true }), ""],
  ["/sentences", (v, p) => renderMcq(v, { ...p, kind: "sentence", session: true }), ""],
  ["/improve", renderImprove, ""],
  ["/shadow", renderShadow, ""],
  ["/rain", renderRain, ""],
  ["/match", renderMatch, ""],
  ["/search", renderSearch, ""],
];

const ROUTES = [
  ["/languages", renderLanguages, "languages"],
  ...["de", "en"].flatMap((lang) =>
    LANGUAGE_ROUTES.map(([suffix, render, nav]) => [`/${lang}${suffix}`, render, nav])
  ),
];

const view = document.getElementById("view");
let cleanup = null;

function parseHash() {
  const raw = location.hash.replace(/^#/, "") || "/languages";
  const [pathPart, queryPart = ""] = raw.split("?");
  const path = pathPart.replace(/\/+$/, "") || "/languages";
  const params = Object.fromEntries(new URLSearchParams(queryPart));
  return { path, params };
}

function langFromPath(path) {
  if (path === "/en" || path.startsWith("/en/")) return "en";
  if (path === "/de" || path.startsWith("/de/")) return "de";
  return store.lang;
}

function findRoute(path) {
  return ROUTES.find(([route]) => route === path) || null;
}

/* The stats/progress view was removed. Old links (bookmarks, cached shells) are
   sent to the language hub instead of rendering anything. */
const RETIRED_STATS_PATHS = /^\/(?:stats|statistics|progress)$/;

function statsRedirect(path) {
  const localized = path.match(/^\/(de|en)(\/.+)$/);
  if (localized) return RETIRED_STATS_PATHS.test(localized[2]) ? `/${localized[1]}/games` : null;
  return RETIRED_STATS_PATHS.test(path) ? "/languages" : null;
}

function errorPanel(error) {
  return `<div class="page">
    <div class="empty-state">
      <b>Something went wrong</b>
      ${esc(error?.message || String(error))}
      <div style="margin-top:14px"><a class="btn" href="#/languages">Back to languages</a></div>
    </div>
  </div>`;
}

function isLanguagePicker() {
  const path = (location.hash.replace(/^#/, "").split("?")[0] || "/languages").replace(/\/+$/, "");
  return path === "/languages";
}

function updateDocTitle() {
  const cfg = store.config;
  /* No language chosen yet: no language name or word counts in the title. */
  document.title = cfg && !isLanguagePicker()
    ? `Ur LangLab · ${cfg.languageName} ${cfg.totalEntries} words`
    : "Ur LangLab";
  const meta = document.querySelector('meta[name="description"]');
  if (meta && cfg && !isLanguagePicker()) {
    meta.setAttribute(
      "content",
      `Learn ${cfg.totalEntries} ${cfg.languageName} words with pictures, sounds and small challenges.`
    );
  }
  document.documentElement.lang = store.lang;
}

function setActiveNav(path) {
  const nav = path.startsWith(`${store.base}/games`) || path.startsWith(`${store.base}/rounds`) ? "games"
    : path === store.base ? "home"
    : path.startsWith("/languages") ? "languages" : "";
  document.querySelectorAll("[data-nav]").forEach((el) => {
    el.classList.toggle("is-active", el.dataset.nav === nav);
  });
}

/** Switch the whole client to one language and level (config, prefs, stats, chrome links). */
async function applyLanguage(lang, level = null) {
  const langChanged = lang !== store.lang;
  if (langChanged) {
    setLang(lang);
    loadPrefs();
    applyPrefs();
    store.config = null;
  }
  const wanted = level === "a1" || level === "a2" ? level : store.level;
  const levelChanged = wanted !== store.level;
  if (levelChanged) {
    setLevel(wanted);
    savePrefs();
    store.config = null;
  }
  if (langChanged || levelChanged) {
    await Promise.all([refreshStats(), syncMarks()]);
  }
  await ensureConfig();
  paintRails();
  updateDocTitle();
  syncFooter();
}

/** The shell footer shows the version reported by the active language. */
function syncFooter() {
  const el = document.getElementById("footer-version");
  if (!el) return;
  const version = store.config && store.config.version;
  if (version) el.textContent = `Version ${version}`;
}

async function route() {
  if (typeof cleanup === "function") {
    try { cleanup(); } catch { /* ignore */ }
    cleanup = null;
  }
  const { path, params } = parseHash();
  const redirect = statsRedirect(path);
  if (redirect) {
    location.replace(`#${redirect}`);
    return;
  }
  /* The picker runs before a language exists: hide the language-scoped rails
     and text-size button until a language has been chosen. */
  document.documentElement.dataset.hub = path === "/languages" ? "true" : "false";
  try {
    await applyLanguage(langFromPath(path), params.level);
  } catch (error) {
    console.error(error);
    view.innerHTML = errorPanel(error);
    return;
  }
  const found = findRoute(path);
  view.innerHTML = "";
  try {
    if (!found) {
      view.innerHTML = `<div class="page"><div class="empty-state"><b>Page not found</b>
        <p>${esc(path)} does not exist.</p>
        <div style="margin-top:14px"><a class="btn" href="#/languages">Choose a language</a></div></div></div>`;
      return;
    }
    cleanup = await found[1](view, params);
  } catch (error) {
    console.error(error);
    view.innerHTML = errorPanel(error);
  }
  setActiveNav(path);
  window.scrollTo({ top: 0, behavior: "instant" in document.documentElement.style ? "instant" : "auto" });
}

/* --------------------------------------------------------------- chrome */
function updateThemeButton() {
  const btn = document.getElementById("theme-toggle");
  if (btn) {
    btn.innerHTML = icon(store.prefs.theme === "dark" ? "sun" : "moon");
    btn.title = store.prefs.theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  }
}

function openSettings() {
  const sizes = ROUND_SIZES;
  openModal("Settings", `
    <div class="field">
      <label>Words per round</label>
      <div class="chip-row" id="size-chips">
        ${sizes.map((n) => `<button class="chip${n === store.prefs.roundSize ? " is-active" : ""}" data-size="${n}">${n} words</button>`).join("")}
      </div>
    </div>
    <div class="field">
      <label>Appearance</label>
      <div class="chip-row" id="theme-chips">
        <button class="chip${store.prefs.theme === "light" ? " is-active" : ""}" data-theme="light">Light</button>
        <button class="chip${store.prefs.theme === "dark" ? " is-active" : ""}" data-theme="dark">Dark</button>
      </div>
    </div>
    <div class="field">
      <label>Text size</label>
      <div class="chip-row" id="font-chips">
        ${[1, 2, 3].map((n) => `<button class="chip${n === store.prefs.fontSize ? " is-active" : ""}" data-font="${n}">${["Small", "Default", "Large"][n - 1]}</button>`).join("")}
      </div>
    </div>
    <div class="field">
      <label>Your lists</label>
      <div class="chip-row">
        <a class="chip" href="#${store.base}/marked">Marked words (${store.stats.marked})</a>
        <a class="chip" href="#${store.base}/mistakes">Mistake words (${store.stats.mistakes})</a>
      </div>
    </div>
  `, {
    onMount(body, close) {
      body.querySelector("#size-chips").addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-size]");
        if (!btn) return;
        const size = Number(btn.dataset.size);
        store.prefs.roundSize = size;
        savePrefs();
        try { await api.setRoundSize(size); } catch { /* ignore */ }
        body.querySelectorAll("#size-chips .chip").forEach((c) => c.classList.toggle("is-active", c === btn));
        toast(`Rounds now hold ${size} words`);
      });
      body.querySelector("#theme-chips").addEventListener("click", (e) => {
        const btn = e.target.closest("[data-theme]");
        if (!btn) return;
        store.prefs.theme = btn.dataset.theme;
        localStorage.setItem(prefStorageKey(), JSON.stringify(store.prefs));
        applyPrefs();
        updateThemeButton();
        body.querySelectorAll("#theme-chips .chip").forEach((c) => c.classList.toggle("is-active", c === btn));
      });
      body.querySelector("#font-chips").addEventListener("click", (e) => {
        const btn = e.target.closest("[data-font]");
        if (!btn) return;
        store.prefs.fontSize = Number(btn.dataset.font);
        localStorage.setItem(prefStorageKey(), JSON.stringify(store.prefs));
        applyPrefs();
        body.querySelectorAll("#font-chips .chip").forEach((c) => c.classList.toggle("is-active", c === btn));
      });
    },
  });
}

function prefStorageKey() {
  return store.lang === "en" ? "ev.prefs.en.v1" : "ev.prefs.v1";
}

async function showProfile() {
  const stats = await api.stats();
  store.stats = stats;
  paintRails();
  const rounds = await api.rounds(store.prefs.roundSize);
  const done = rounds.rounds.filter((r) => r.completed);
  const cfg = store.config;
  openModal("Your profile", `
    <div class="stat-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
      <div class="stat-card stat-card--green"><span>Without help</span><b>${stats.withoutHelp}</b></div>
      <div class="stat-card"><span>Answers given</span><b>${stats.attempts}</b></div>
      <div class="stat-card"><span>Words seen</span><b>${stats.seen} / ${cfg.totalEntries}</b></div>
      <div class="stat-card stat-card--red"><span>Mistake words</span><b>${stats.mistakes}</b></div>
    </div>
    <div class="field">
      <label>${esc(cfg.languageName)} · rounds completed</label>
      <div class="modal-row"><span>${done.length} of ${rounds.count} rounds</span>
        <a class="chip" href="#${store.base}/rounds">Choose a round</a></div>
    </div>
    <div class="field">
      <label>Your lists</label>
      <div class="chip-row">
        <a class="chip" href="#${store.base}/marked">Marked words (${stats.marked})</a>
        <a class="chip" href="#${store.base}/mistakes">Mistake words (${stats.mistakes})</a>
      </div>
    </div>
          <p class="lead" style="font-size:0.8rem">Progress is stored locally in
      <code>data/${esc(cfg.progressFile || (store.lang === "en" ? "progress_en.db" : "progress.db"))}</code> by the Python backend,
      separately for each language and level.</p>
  `, { onMount: (body, close) => body.addEventListener("click", (e) => {
    if (e.target.closest("a[href^='#']")) close();
  }) });
}

function bootChrome() {
  updateThemeButton();
  document.getElementById("theme-toggle").addEventListener("click", () => {
    cycleTheme();
    updateThemeButton();
  });
  document.getElementById("fontsize-toggle").addEventListener("click", () => {
    const level = cycleFontSize();
    toast(`Text size ${["small", "default", "large"][level - 1]}`);
  });
  document.getElementById("open-settings").addEventListener("click", openSettings);
  document.getElementById("open-profile").addEventListener("click", () => {
    showProfile().catch(() => toast("Could not load your profile"));
  });

  document.addEventListener("keydown", (e) => {
    if (e.target.matches("input, textarea")) return;
    if (e.key === "+" || e.key === "=") { cycleFontSize(); }
  });
}

async function boot() {
  const { path, params } = parseHash();
  setLang(langFromPath(path));
  loadPrefs();
  applyPrefs();
  primeVoices();
  bootChrome();
  try {
    await applyLanguage(store.lang, params.level);
  } catch (error) {
    view.innerHTML = errorPanel(error);
    return;
  }
  await Promise.all([refreshStats(), syncMarks()]);
  paintRails();
  window.addEventListener("hashchange", route);
  await route();
}

window.addEventListener("DOMContentLoaded", boot);
