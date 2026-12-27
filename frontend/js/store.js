/* Client state: active language, config, preferences, live stats. */
import { api } from "./api.js";
import { flagSvg } from "./ui.js?v=9";

const PREF_KEYS = { de: "ev.prefs.v1", en: "ev.prefs.en.v1" };

/* Rounds ship in two sizes only: 5-word rounds were retired. */
export const ROUND_SIZES = [10, 20];
export const DEFAULT_ROUND_SIZE = 10;
/* A2 and above always use 20-word rounds; the size chooser is A1 only. */
export const ADVANCED_ROUND_SIZE = 20;
const LEVEL_RANK = { a1: 1, a2: 2, b1: 3, b2: 4, c1: 5, c2: 6 };

export function isAdvancedLevel(level = store?.level) {
  return (LEVEL_RANK[String(level || "").toLowerCase()] || 1) >= 2;
}

/** Effective round size for a level: 20 for A2+, the saved choice for A1. */
export function effectiveRoundSize(level = store?.level, requested = null) {
  if (isAdvancedLevel(level)) return ADVANCED_ROUND_SIZE;
  return normalizeRoundSize(requested ?? store?.prefs?.roundSize);
}

/** Coerce any saved/URL size (e.g. a stale 5) to a supported one. */
export function normalizeRoundSize(value) {
  const size = Number(value);
  return ROUND_SIZES.includes(size) ? size : DEFAULT_ROUND_SIZE;
}

export const store = {
  lang: "de",
  base: "/de",
  level: "a1",
  config: null,
  stats: { attempts: 0, correct: 0, helped: 0, withoutHelp: 0, marked: 0, mistakes: 0, seen: 0, roundsCompleted: 0 },
  prefs: { theme: "light", fontSize: 2, roundSize: 10, autoSpeak: false, level: "a1" },
  markedIds: new Set(),
  mistakeIds: new Set(),
};

export function prefKey(lang = store.lang) {
  return PREF_KEYS[lang] || PREF_KEYS.de;
}

/** Point the client at one language. Called by the router from the URL. */
export function setLang(lang) {
  store.lang = lang === "en" ? "en" : "de";
  store.base = `/${store.lang}`;
  api.setLang(store.lang);
}

/** Point the client at one CEFR level (A1 or A2) for the active language. */
export function setLevel(level) {
  store.level = level === "a2" ? "a2" : "a1";
  store.prefs.level = store.level;
  api.setLevel(store.level);
}

export function loadPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem(prefKey()) || "{}");
    store.prefs = { ...store.prefs, ...saved };
  } catch {
    /* ignore corrupt storage */
  }
  if (store.prefs.theme !== "dark" && store.prefs.theme !== "light") store.prefs.theme = "light";
  if (![1, 2, 3].includes(Number(store.prefs.fontSize))) store.prefs.fontSize = 2;
  if (store.prefs.level !== "a1" && store.prefs.level !== "a2") store.prefs.level = "a1";
  store.level = store.prefs.level;
  api.setLevel(store.level);
  // A retired 5-word round must not survive: fall back to 10 and persist it.
  const roundSize = normalizeRoundSize(store.prefs.roundSize);
  const staleRoundSize = roundSize !== Number(store.prefs.roundSize);
  store.prefs.roundSize = roundSize;
  store.prefs.fontSize = Number(store.prefs.fontSize);
  if (staleRoundSize) savePrefs();
}

export function savePrefs() {
  localStorage.setItem(prefKey(), JSON.stringify(store.prefs));
}

export function applyPrefs() {
  document.documentElement.dataset.theme = store.prefs.theme;
  document.documentElement.dataset.fontsize = String(store.prefs.fontSize);
}

export function cycleTheme() {
  store.prefs.theme = store.prefs.theme === "dark" ? "light" : "dark";
  savePrefs();
  applyPrefs();
  return store.prefs.theme;
}

export function cycleFontSize() {
  store.prefs.fontSize = store.prefs.fontSize >= 3 ? 1 : store.prefs.fontSize + 1;
  savePrefs();
  applyPrefs();
  return store.prefs.fontSize;
}

/** Load the config for the active language (only when it is not cached). */
export async function ensureConfig() {
  api.setLang(store.lang);
  api.setLevel(store.level);
  if (store.config && store.config.language === store.lang && store.config.level === store.level) {
    return store.config;
  }
  store.config = await api.config();
  store.prefs.roundSize = normalizeRoundSize(store.prefs.roundSize);
  return store.config;
}

export async function refreshStats() {
  try {
    store.stats = await api.stats();
  } catch {
    /* offline: keep the previous numbers */
  }
  paintRails();
}

export function paintRails() {
  const good = document.getElementById("rail-good");
  const bad = document.getElementById("rail-bad");
  const flag = document.getElementById("rail-flag");
  if (good) {
    good.title = `${store.stats.withoutHelp} answers without help`;
    good.dataset.value = store.stats.withoutHelp;
    good.classList.toggle("is-active", store.stats.withoutHelp > 0);
  }
  if (bad) {
    bad.title = `${store.stats.mistakes} mistake word${store.stats.mistakes === 1 ? "" : "s"}`;
    bad.dataset.value = store.stats.mistakes;
    bad.classList.toggle("is-active", store.stats.mistakes > 0);
  }
  if (flag) {
    const label = store.config?.languageName || (store.lang === "en" ? "English" : "German");
    const code = store.lang === "en" ? "us" : "de";
    flag.title = `Language: ${label}`;
    flag.setAttribute("aria-label", `Language: ${label}`);
    if (flag.dataset.flag !== code) {
      flag.innerHTML = flagSvg(code);
      flag.dataset.flag = code;
    }
  }
  paintChromeLinks();
}

/** The static shell links always point at the active language. */
export function paintChromeLinks() {
  const links = {
    good: document.getElementById("rail-good"),
    bad: document.getElementById("rail-bad"),
    levels: document.getElementById("rail-levels"),
  };
  const targets = {
    good: `${store.base}/games`,
    bad: `${store.base}/mistakes`,
    levels: `${store.base}/levels`,
  };
  Object.entries(links).forEach(([key, el]) => {
    if (el && targets[key]) el.setAttribute("href", `#${targets[key]}`);
  });
}

export async function syncMarks() {
  try {
    const marks = await api.marks();
    store.markedIds = new Set(marks.marked.map((e) => e.index));
    store.mistakeIds = new Set(marks.mistakes.map((e) => e.index));
  } catch {
    /* ignore */
  }
}

export async function toggleMark(entryId) {
  const next = !store.markedIds.has(entryId);
  if (next) store.markedIds.add(entryId); else store.markedIds.delete(entryId);
  try {
    await api.mark(entryId, next);
    await refreshStats();
  } catch {
    /* optimistic UI already applied */
  }
  return next;
}
