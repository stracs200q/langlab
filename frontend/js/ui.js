/* Shared UI helpers: DOM building, icons, flags, modal, toast, text utilities. */
import { store } from "./store.js?v=12";

const ICONS = {
  back: '<path d="m14.5 5.5-6.5 6.5 6.5 6.5"/>',
  restart: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.2 4.8v4.4h4.4"/>',
  eye: '<path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.6"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 6.2A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3.1 3.7M6.6 7.6A16.6 16.6 0 0 0 2.5 12s3.5 6 9.5 6a9.4 9.4 0 0 0 4-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  sentence: '<path d="M4 6h16M4 10.5h16M4 15h11M4 19.5h7"/>',
  speaker: '<path d="M11 5 6.6 9H3v6h3.6L11 19z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6M18.4 6.3a8 8 0 0 1 0 11.4"/>',
  star: '<path d="m12 3.6 2.6 5.3 5.9.9-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.8l5.9-.9z"/>',
  check: '<path d="m5 12.5 4.6 4.6L19 7.6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m16.5 16.5 4 4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 2.6 15.4 0 18M12 3c-2.6 2.6-2.6 15.4 0 18"/>',
  play: '<path d="M8 5.5v13l11-6.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M5 5l1.8 1.8M17.2 17.2 19 19M19 5l-1.8 1.8M6.8 17.2 5 19"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.4 9.2a2.7 2.7 0 1 1 3.6 2.5c-.7.3-1 .8-1 1.5v.4M12 17h.01"/>',
  refresh: '<path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1"/><path d="M20.8 4.8v4.4h-4.4"/>',
  trash: '<path d="M4 7h16M9.5 7V4.6h5V7M6.5 7l.8 12.4h9.4L17.5 7"/>',
  image: '<rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 5-4.5 4 3.2 3-2.7 4 4"/>',
  type: '<rect x="2.5" y="7" width="19" height="11" rx="2.6"/><path d="M6.2 10.8h.01M9.6 10.8h.01M13 10.8h.01M16.4 10.8h.01M6.2 14.2h11.6"/>',
  cards: '<rect x="3" y="7" width="11.5" height="14" rx="2.4"/><path d="M8 4h9.6A2.4 2.4 0 0 1 20 6.4v11.4"/><path d="M6.5 12.5h4.5M6.5 16h4.5"/>',
  time: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.3 2"/>',
  picture: '<rect x="3" y="4.8" width="18" height="14.4" rx="3"/><circle cx="8.8" cy="9.8" r="1.7"/><path d="m4.4 17.2 4.9-4.4 3.9 3.2 3-2.8 4.4 4.4"/>',
  letters: '<path d="M5.6 17.5 9.8 6.5l4.2 11"/><path d="M7 13.6h5.6"/><path d="M17 10.4h1.2a2 2 0 0 1 0 4H17V9.2A2.6 2.6 0 0 1 19.6 6.6h.6"/>',
  rain: '<path d="M7.2 14.6a4 4 0 0 1 .5-8 5.6 5.6 0 0 1 10.6 1.6 3.5 3.5 0 0 1-.7 6.9H7.2Z"/><path d="M8.4 18v2.4M12 17.6v3M15.6 18v2.4"/>',
  pencil: '<path d="M4 20h3.6L19.4 8.2a2.4 2.4 0 0 0-3.4-3.4L4 16.4V20Z"/><path d="m14.8 5.6 3.6 3.6"/>',
  headphones: '<path d="M4.4 14.8v-2.4a7.6 7.6 0 0 1 15.2 0v2.4"/><rect x="2.6" y="13.6" width="4.6" height="6.8" rx="2.3"/><rect x="16.8" y="13.6" width="4.6" height="6.8" rx="2.3"/>',
  tiles: '<rect x="3.2" y="4.6" width="7.2" height="7.2" rx="1.8"/><rect x="13.6" y="4.6" width="7.2" height="7.2" rx="1.8"/><rect x="3.2" y="15" width="7.2" height="7.2" rx="1.8"/><rect x="13.6" y="15" width="7.2" height="7.2" rx="1.8"/>',
};

export function icon(name, cls = "") {
  const body = ICONS[name] || ICONS.help;
  return `<svg viewBox="0 0 24 24" aria-hidden="true" class="${cls}">${body}</svg>`;
}

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

/* ------------------------------------------------------------------ flags */
/* One clean flag per language: 13 stripes + canton, no emblem or lettering. */
const US_FLAG = `
    <rect width="60" height="60" fill="#f7f7f7"/>
    <g fill="#b22234">
      <rect width="60" height="4.62"/><rect y="9.23" width="60" height="4.62"/>
      <rect y="18.46" width="60" height="4.62"/><rect y="27.69" width="60" height="4.62"/>
      <rect y="36.92" width="60" height="4.62"/><rect y="46.15" width="60" height="4.62"/>
      <rect y="55.38" width="60" height="4.62"/>
    </g>
    <rect width="34" height="32.3" fill="#3c3b6e"/>
    <g fill="#fff">
      <circle cx="5" cy="4.8" r="1.15"/><circle cx="11.6" cy="4.8" r="1.15"/>
      <circle cx="18.2" cy="4.8" r="1.15"/><circle cx="24.8" cy="4.8" r="1.15"/>
      <circle cx="31.4" cy="4.8" r="1.15"/>
      <circle cx="8.3" cy="10.6" r="1.15"/><circle cx="14.9" cy="10.6" r="1.15"/>
      <circle cx="21.5" cy="10.6" r="1.15"/><circle cx="28.1" cy="10.6" r="1.15"/>
      <circle cx="5" cy="16.4" r="1.15"/><circle cx="11.6" cy="16.4" r="1.15"/>
      <circle cx="18.2" cy="16.4" r="1.15"/><circle cx="24.8" cy="16.4" r="1.15"/>
      <circle cx="31.4" cy="16.4" r="1.15"/>
      <circle cx="8.3" cy="22.2" r="1.15"/><circle cx="14.9" cy="22.2" r="1.15"/>
      <circle cx="21.5" cy="22.2" r="1.15"/><circle cx="28.1" cy="22.2" r="1.15"/>
      <circle cx="5" cy="28" r="1.15"/><circle cx="11.6" cy="28" r="1.15"/>
      <circle cx="18.2" cy="28" r="1.15"/><circle cx="24.8" cy="28" r="1.15"/>
      <circle cx="31.4" cy="28" r="1.15"/>
    </g>`;

const FLAGS = {
  us: US_FLAG,
  "gb-us": US_FLAG,
  de: `<rect width="60" height="20" fill="#101010"/><rect y="20" width="60" height="20" fill="#dd0000"/><rect y="40" width="60" height="20" fill="#ffce00"/>`,
  it: `<rect width="20" height="60" fill="#008c45"/><rect x="20" width="20" height="60" fill="#f4f4f4"/><rect x="40" width="20" height="60" fill="#cd212a"/>`,
  fr: `<rect width="20" height="60" fill="#1f3f9d"/><rect x="20" width="20" height="60" fill="#f6f6f6"/><rect x="40" width="20" height="60" fill="#e0283a"/>`,
  es: `<rect width="60" height="15" fill="#c60b1e"/><rect y="15" width="60" height="30" fill="#f1bf00"/><rect y="45" width="60" height="15" fill="#c60b1e"/>`,
  pl: `<rect width="60" height="30" fill="#f6f6f6"/><rect y="30" width="60" height="30" fill="#dc143c"/>`,
  ru: `<rect width="60" height="20" fill="#f6f6f6"/><rect y="20" width="60" height="20" fill="#1c3a8b"/><rect y="40" width="60" height="20" fill="#d52b1e"/>`,
  tr: `<rect width="60" height="60" fill="#e30a17"/><circle cx="24" cy="30" r="13" fill="#fff"/><circle cx="28.5" cy="30" r="10.5" fill="#e30a17"/><path d="m41 30 5.6 1.8-3.5 4.6.1-5.9 3.4 4.7z" fill="#fff"/>`,
  ar: `<rect width="60" height="60" fill="#0a7b3e"/><circle cx="26" cy="30" r="12.5" fill="none" stroke="#fff" stroke-width="4.5"/><path d="m40 24 6 4.2-6 4.2 2.2-4.2z" fill="#fff"/><rect x="30" y="40" width="14" height="2.6" rx="1.3" fill="#fff"/>`,
  bs: `<rect width="60" height="60" fill="#002f6c"/><path d="M0 0h30L0 32z" fill="#f7c33c"/><g fill="#fff"><circle cx="11" cy="42" r="1.6"/><circle cx="16" cy="46" r="1.6"/><circle cx="21" cy="50" r="1.6"/><circle cx="26" cy="54" r="1.6"/><circle cx="31" cy="58" r="1.6"/></g>`,
};

export function flagSvg(code) {
  const key = String(code || "").toLowerCase();
  return `<svg viewBox="0 0 60 60" aria-hidden="true">${FLAGS[key] || FLAGS.de}</svg>`;
}

/* ------------------------------------------------------------------ toast */
let toastTimer = null;
export function toast(message, ms = 2200) {
  const box = document.getElementById("toast");
  if (!box) return;
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, ms);
}

/* ------------------------------------------------------------------ modal */
export function openModal(title, bodyHtml, { wide = false, onMount } = {}) {
  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-card${wide ? " modal-card--wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head">
        <h2>${esc(title)}</h2>
        <button class="modal-close" data-close aria-label="Close">${icon("close")}</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
    </div>`;
  root.hidden = false;
  const close = () => { root.hidden = true; root.innerHTML = ""; document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  root.addEventListener("click", (e) => {
    if (e.target === root || e.target.closest("[data-close]")) close();
  });
  document.addEventListener("keydown", onKey);
  onMount?.(root.querySelector(".modal-body"), close);
  return close;
}

export function closeModal() {
  const root = document.getElementById("modal-root");
  if (root) { root.hidden = true; root.innerHTML = ""; }
}

/* ------------------------------------------------------------ text helpers */
const ARTICLES = {
  de: ["der ", "die ", "das ", "den ", "dem ", "des ", "ein ", "eine ", "einen ", "einem ", "einer "],
  en: ["the ", "a ", "an "],
};

const ARTICLES_SET = {
  de: new Set(["der", "die", "das", "den", "dem", "des", "ein", "eine", "einen", "einem", "einer"]),
  en: new Set(["the", "a", "an"]),
};

/** Strip the article (and the English infinitive "to") so the core word remains. */
export function coreWord(word, lang = store.lang) {
  let w = String(word).trim();
  if (lang === "en") {
    w = w.replace(/^to\s+/i, "").trim();
  }
  const lower = w.toLowerCase();
  for (const a of (ARTICLES[lang] || ARTICLES.de)) {
    if (lower.startsWith(a)) { w = w.slice(a.length); break; }
  }
  return w.trim();
}

export function normalizeAnswer(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.!?,;:]+$/, "");
}

/* Irregular English forms that suffix rules cannot derive. */
const EN_IRREGULAR = {
  be: ["am", "is", "are", "was", "were", "been", "being"],
  become: ["became"],
  begin: ["began", "begun"],
  break: ["broke", "broken"],
  bring: ["brought"],
  build: ["built"],
  buy: ["bought"],
  catch: ["caught"],
  child: ["children"],
  choose: ["chose", "chosen"],
  come: ["came"],
  do: ["does", "did", "done"],
  drink: ["drank", "drunk"],
  drive: ["drove", "driven"],
  eat: ["ate", "eaten"],
  fall: ["fell", "fallen"],
  feel: ["felt"],
  find: ["found"],
  fly: ["flew", "flown"],
  foot: ["feet"],
  forget: ["forgot", "forgotten"],
  get: ["got", "gotten"],
  give: ["gave", "given"],
  go: ["went", "gone", "goes"],
  have: ["has", "had"],
  hear: ["heard"],
  keep: ["kept"],
  know: ["knew", "known"],
  leaf: ["leaves"],
  leave: ["left"],
  life: ["lives"],
  lose: ["lost"],
  make: ["made"],
  man: ["men"],
  mean: ["meant"],
  meet: ["met"],
  mouse: ["mice"],
  pay: ["paid"],
  person: ["people"],
  put: ["put"],
  read: ["read"],
  ride: ["rode", "ridden"],
  run: ["ran"],
  say: ["said"],
  see: ["saw", "seen"],
  sell: ["sold"],
  send: ["sent"],
  sing: ["sang", "sung"],
  sit: ["sat"],
  sleep: ["slept"],
  speak: ["spoke", "spoken"],
  spend: ["spent"],
  stand: ["stood"],
  swim: ["swam"],
  take: ["took", "taken"],
  teach: ["taught"],
  tell: ["told"],
  think: ["thought"],
  tooth: ["teeth"],
  understand: ["understood"],
  wake: ["woke"],
  wear: ["wore", "worn"],
  wife: ["wives"],
  win: ["won"],
  woman: ["women"],
  write: ["wrote", "written"],
};

const isVowel = (c) => "aeiou".includes(c);

/** All plausible English inflections of one word, as a Set of lowercase forms. */
function enForms(base) {
  const out = new Set([base]);
  const last = base.slice(-1);
  const prev = base.slice(-2, -1);
  out.add(`${base}s`);
  out.add(`${base}es`);
  out.add(`${base}ed`);
  out.add(`${base}ing`);
  out.add(`${base}er`);
  out.add(`${base}est`);
  if (base.endsWith("e")) {
    const stem = base.slice(0, -1);
    out.add(`${stem}ing`);
    out.add(`${base}d`);
    out.add(`${stem}er`);
    out.add(`${stem}est`);
  }
  if (base.endsWith("y") && prev && !isVowel(prev)) {
    const stem = base.slice(0, -1);
    out.add(`${stem}ies`);
    out.add(`${stem}ied`);
    out.add(`${stem}ier`);
    out.add(`${stem}iest`);
  }
  if (base.length >= 3 && prev && isVowel(prev) && !isVowel(last)) {
    out.add(`${base}${last}ing`);
    out.add(`${base}${last}ed`);
    out.add(`${base}${last}er`);
    out.add(`${base}${last}est`);
  }
  (EN_IRREGULAR[base] || []).forEach((form) => out.add(form));
  return out;
}

/** Locate the target word (or an inflected form of it) inside its example sentence. */
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Locate the entry's word (or the form it takes) inside its own example
 * sentence. Handles articles, parenthetical duplicates in the source
 * ("das fisch (der Fisch)"), slashed alternatives ("ab / an / auf"),
 * reflexive verbs ("sich freuen" -> "freue") and multi-word entries
 * ("Pommes frites"), then falls back to a verb-stem prefix match.
 */
export function findForm(entry, lang = store.lang) {
  const sentence = entry.sentence || "";
  if (!sentence) return null;
  const tokens = [...sentence.matchAll(/[\p{L}][\p{L}'’-]*/gu)];
  if (!tokens.length) return null;

  const tidy = (value) => String(value || "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/^sich\s+/i, "")
    // Strip quotation marks but keep apostrophes: "o'clock" is one word.
    .replace(/[„“”"]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const phrases = new Set();
  const addPhrase = (value) => {
    let candidate = coreWord(tidy(value), lang);
    candidate = tidy(candidate);
    // A slashed headword ("fall / autumn") is not a phrase to mask; its
    // alternatives are added separately and matched on their own.
    if (candidate && !candidate.includes("/")) phrases.add(candidate.toLowerCase());
  };

  const raw = String(entry.word);
  addPhrase(raw);
  raw.split(/[\/,]/).forEach((part) => addPhrase(part));
  if (lang === "en") {
    // "fall / autumn" and "to get" must also match their plain forms.
    [...phrases].forEach((phrase) => phrases.add(phrase.replace(/^to\s+/i, "")));
  }

  // Multi-word entries first, so the whole phrase is masked rather than one token.
  const ordered = [...phrases].sort((a, b) => b.length - a.length);
  for (const phrase of ordered) {
    if (!phrase.includes(" ")) continue;
    // English phrases inflect at the end too ("video game" -> "video games").
    const variants = [phrase];
    if (lang === "en") {
      variants.push(`${phrase}s`, `${phrase}es`);
      if (phrase.endsWith("y")) variants.push(`${phrase.slice(0, -1)}ies`);
    }
    for (const variant of variants) {
      const body = escapeRegex(variant).replace(/ /g, "\\s+");
      const pattern = new RegExp(`(^|[^\\p{L}])(${body})(?=$|[^\\p{L}])`, "iu");
      const match = pattern.exec(sentence);
      if (!match) continue;
      const start = match.index + match[1].length;
      const token = match[2];
      return { token, prefix: sentence.slice(0, start), suffix: sentence.slice(start + token.length) };
    }
  }

  const singles = new Set(ordered.filter((p) => !p.includes(" ")));
  const articles = ARTICLES_SET[lang] || ARTICLES_SET.de;

  if (lang === "en") {
    const forms = new Map();
    singles.forEach((single) => {
      enForms(single).forEach((form) => {
        if (!forms.has(form)) forms.set(form, single);
      });
    });
    let best = null;
    for (const match of tokens) {
      const lower = match[0].toLowerCase();
      if (articles.has(lower)) continue;
      if (forms.has(lower)) { best = match; break; }
    }
    if (!best) return null;
    return {
      token: best[0],
      prefix: sentence.slice(0, best.index),
      suffix: sentence.slice(best.index + best[0].length),
    };
  }

  const stems = new Set();
  singles.forEach((single) => {
    if (single.length > 4) stems.add(single.replace(/(en|ern|eln|n)$/u, ""));
  });

  let best = null;
  for (const match of tokens) {
    const lower = match[0].toLowerCase();
    if (articles.has(lower)) continue;
    if (singles.has(lower)) { best = match; break; }
  }
  if (!best) {
    for (const match of tokens) {
      const lower = match[0].toLowerCase();
      if (articles.has(lower)) continue;
      for (const stem of stems) {
        if (stem.length >= 3 && lower.startsWith(stem)) { best = match; break; }
      }
      if (best) break;
    }
  }
  if (!best) return null;
  return {
    token: best[0],
    prefix: sentence.slice(0, best.index),
    suffix: sentence.slice(best.index + best[0].length),
  };
}

export function maskSentence(entry) {
  const form = findForm(entry);
  if (!form) return null;
  const blanks = "_".repeat(Math.max(form.token.length, 4));
  return {
    answer: form.token,
    html: `${esc(form.prefix)}<span class="blank">${blanks}</span>${esc(form.suffix)}`,
    plain: `${form.prefix}${blanks}${form.suffix}`,
  };
}

export function shuffle(list, seed) {
  const arr = [...list];
  let s = seed ?? Math.floor(Math.random() * 1e9);
  const rand = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function pickDistractors(pool, correct, count) {
  const candidates = pool.filter((e) =>
    e.index !== correct.index &&
    e.word !== correct.word &&
    (e.sentence || "") !== (correct.sentence || "")
  );
  return shuffle(candidates).slice(0, count);
}

export function snakeCase(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

export function imageTag(entry, cls = "", alt = "") {
  const src = entry?.image || "";
  const label = alt || entry?.word || "";
  if (!src) {
    /* No filename match in the languages folder: keep the slot empty. */
    return `<span class="${esc(cls)} img-slot img-slot--empty" aria-hidden="true"></span>`;
  }
  return `<img src="${esc(src)}" alt="${esc(label)}" class="${cls}" loading="lazy" decoding="async"
    onerror="this.onerror=null;this.classList.add('img-fallback');this.replaceWith(window.__imageFallback('${esc(label)}'))" />`;
}

/* A clean inline placeholder used when an image file cannot be decoded. */
window.__imageFallback = function (label) {
  const div = document.createElement("div");
  div.className = "img-fallback-box";
  div.textContent = label;
  div.style.cssText =
    "display:grid;place-items:center;width:100%;height:100%;min-height:80px;border-radius:12px;" +
    "background:var(--bg-soft);border:1px dashed var(--line-strong);color:var(--muted);" +
    "font-weight:700;font-size:0.8rem;padding:8px;text-align:center;";
  return div;
};
