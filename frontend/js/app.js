/* Application bootstrap: router for both languages, chrome behaviour, dialogs. */
import { api } from "./api.js";
import {
  store, loadPrefs, applyPrefs, cycleTheme, cycleFontSize, setLang, setLevel,
  ensureConfig, refreshStats, paintRails, syncMarks, savePrefs, ROUND_SIZES,
  effectiveRoundSize, isAdvancedLevel,
} from "./store.js?v=12";
import { esc, icon, openModal, toast } from "./ui.js?v=9";
import { primeVoices } from "./speech.js";
import { renderLanguages } from "./views/languages.js?v=2";
import { renderHub } from "./views/games.js?v=11";
import { renderRounds } from "./views/rounds.js?v=16";
import { renderLevels } from "./views/levels.js?v=9";
import { renderComplete } from "./views/complete.js?v=3";
import { renderReview } from "./views/review.js?v=4";
import { renderTypingGame } from "./games/typing.js?v=16";
import { renderMcq } from "./games/mcq.js?v=3";
import { renderImprove } from "./games/improve.js?v=3";
import { renderShadow } from "./games/shadow.js?v=3";
import { renderRain } from "./games/rain.js?v=4";
import { renderMatch } from "./games/match.js?v=3";
import { renderSearch } from "./games/search.js?v=3";
import { renderReading } from "./games/reading.js?v=8";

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
  ["/reading", renderReading, ""],
];

const ROUTES = [
  ["/languages", renderLanguages, "languages"],
  ...["de", "en"].flatMap((lang) =>
    LANGUAGE_ROUTES.map(([suffix, render, nav]) => [`/${lang}${suffix}`, render, nav])
  ),
];

const view = document.getElementById("view");
let cleanup = null;
let routeSeq = 0;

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

/* Strict parent-route resolver for the rail Back button: always move up one
   level in the app hierarchy, never step back through history or game state. */
const KNOWN_LANGUAGES = ["de", "en"];

function parentRoute(path, params) {
  if (!path || path === "/" || path === "/languages") return "/languages";
  const segments = path.split("/").filter(Boolean);
  const lang = segments[0];
  const suffix = segments.length > 1 ? `/${segments.slice(1).join("/")}` : "";
  if (!KNOWN_LANGUAGES.includes(lang)) return "/languages";
  /* Games hub, rounds and the language root all sit directly under Levels. */
  if (suffix === "" || suffix === "/games" || suffix === "/rounds") return `/${lang}/levels`;
  if (suffix === "/levels") return "/languages";
  /* Every game, typing, mini-game and marked/mistake screen returns to its hub. */
  const level = params?.level;
  return `/${lang}/games${level ? `?level=${encodeURIComponent(level)}` : ""}`;
}

function goBack() {
  const { path, params } = parseHash();
  const target = parentRoute(path, params);
  if (path === "/languages") {
    if (location.hash !== "#/languages") location.hash = "#/languages";
    return;
  }
  location.hash = `#${target}`;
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
  const token = ++routeSeq;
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
    if (token !== routeSeq) return;
    console.error(error);
    view.innerHTML = errorPanel(error);
    return;
  }
  /* A newer hashchange took over while this route was loading: stop here so
     the stale route cannot render with another route's config. */
  if (token !== routeSeq) return;
  const found = findRoute(path);
  view.innerHTML = "";
  try {
    if (!found) {
      view.innerHTML = `<div class="page"><div class="empty-state"><b>Page not found</b>
        <p>${esc(path)} does not exist.</p>
        <div style="margin-top:14px"><a class="btn" href="#/languages">Choose a language</a></div></div></div>`;
      return;
    }
    const result = await found[1](view, params);
    if (token !== routeSeq) {
      if (typeof result === "function") {
        try { result(); } catch { /* ignore */ }
      }
      return;
    }
    cleanup = result;
  } catch (error) {
    if (token !== routeSeq) return;
    console.error(error);
    view.innerHTML = errorPanel(error);
  }
  if (token !== routeSeq) return;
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
        ${isAdvancedLevel(store.level)
          ? `<span class="chip is-active">20 words per round</span>`
          : sizes.map((n) => `<button class="chip${n === store.prefs.roundSize ? " is-active" : ""}" data-size="${n}">${n} words</button>`).join("")}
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
  const rounds = await api.rounds(effectiveRoundSize(store.level));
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

function openResetModal() {
  openModal("Reset progress", `
    <p class="modal-warning">
      <b>Warning:</b> this wipes your progress back to zero. All levels in all languages
      return to the unstarted, blank state, as if you never entered them. Completed rounds,
      stars, scores and mistake records will be removed. This cannot be undone.
    </p>
    <div class="modal-actions">
      <button class="btn btn--green" id="reset-no" type="button">No</button>
      <button class="btn btn--red" id="reset-yes" type="button">Yes</button>
    </div>
  `, {
    onMount(body, close) {
      body.addEventListener("click", async (event) => {
        const btn = event.target.closest("#reset-yes, #reset-no");
        if (!btn) return;
        if (btn.id === "reset-no") { close(); return; }
        btn.disabled = true;
        try {
          await api.reset();
          await Promise.all([refreshStats(), syncMarks()]);
          close();
          toast("Progress reset to zero");
          paintRails();
          route();
        } catch {
          btn.disabled = false;
          toast("Could not reset progress");
        }
      });
    },
  });
}

function bootChrome() {
  updateThemeButton();
  document.getElementById("reset-progress")?.addEventListener("click", openResetModal);
  document.addEventListener("click", (event) => {
    if (event.target.closest("[data-reset-progress]")) {
      event.preventDefault();
      openResetModal();
    }
  });
  document.getElementById("rail-back")?.addEventListener("click", goBack);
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
