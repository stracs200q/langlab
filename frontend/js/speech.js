/* Reliable pronunciation, in priority order:
     1. a local MP3 recorded for the entry (assets/audio[/en]/item_XXX_word|sentence.mp3),
     2. speechSynthesis with a voice for the active language (de-DE / en-GB),
     3. A2 only: a real English/German clip from the local /api/tts cache,
     4. a short Web Audio cue when none is available — never silent.

   English is locked to English voices only and German to German voices only.
   A French or other non-matching voice is never selected.
*/
import { toast } from "./ui.js?v=9";
import { store } from "./store.js?v=11";

const LANG_TAG = { de: "de-DE", en: "en-GB" };
const LANG_FALLBACK_TAG = { de: "de-DE", en: "en-US" };
const LANG_NAME = { de: "German", en: "English" };
const voiceLang = () => LANG_TAG[store.lang] || LANG_TAG.de;
const voiceName = () => LANG_NAME[store.lang] || LANG_NAME.de;

/* Strict language voice lock: normalize BCP-47 separators before matching.
   A voice can only be used for its own language; fr-* is always rejected. */
const normalizeTag = (value) => String(value || "").trim().toLowerCase().replace(/_/g, "-");
const languageCode = (lang) => normalizeTag(lang || store.lang).split("-")[0];
const isEnglishLang = (lang) => languageCode(lang) === "en";
const isGermanLang = (lang) => languageCode(lang) === "de";
const isFrenchVoice = (voice) => {
  const tag = normalizeTag(voice?.lang);
  return tag === "fr" || tag.startsWith("fr-");
};
const isEnglishVoice = (voice) => {
  const tag = normalizeTag(voice?.lang);
  return (tag === "en" || tag.startsWith("en-")) && !isFrenchVoice(voice);
};
const isGermanVoice = (voice) => {
  const tag = normalizeTag(voice?.lang);
  return (tag === "de" || tag.startsWith("de-")) && !isFrenchVoice(voice);
};
const isVoiceForLang = (voice, lang) =>
  languageCode(lang) === "en" ? isEnglishVoice(voice) : isGermanVoice(voice);
const toBcp47 = (tag, fallback = "en-US") => {
  const clean = normalizeTag(tag);
  if (!clean) return fallback;
  const [first, ...rest] = clean.split("-");
  return [first, ...rest.map((part) => part.toUpperCase())].join("-");
};

const ENGLISH_VOICE_PREFERENCES = [
  /google us english/i,
  /google uk english female/i,
  /google uk english male/i,
  /microsoft aria/i,
  /microsoft guy/i,
  /\bsamantha\b/i,
  /\bdaniel\b/i,
  /\b(alex|ava|allison|tom|karen|moira|tessa|victoria|serena|fiona|zira|david|jenny|mark|sonia|ryan)\b/i,
];
const GERMAN_VOICE_PREFERENCES = [
  /google deutsch/i,
  /microsoft katja/i,
  /microsoft hedda/i,
  /microsoft stefan/i,
  /\banna\b/i,
  /\bpetra\b/i,
  /\b(markus|yannick|conrad|christoph|ingrid|klaus|sabine|vicki|amala|oswald|seraphina|killarney|florian|kasper|maja)\b/i,
];

function voiceScore(voice, lang) {
  if (!isVoiceForLang(voice, lang)) return Number.NEGATIVE_INFINITY;
  const code = languageCode(lang) === "en" ? "en" : "de";
  const tag = normalizeTag(voice.lang);
  const name = String(voice.name || "");
  let score = 0;
  if (code === "en") {
    if (tag === "en-us") score += 500;
    else if (tag === "en-gb") score += 480;
    else if (tag.startsWith("en-")) score += 200;
    else score += 100;
  } else {
    if (tag === "de-de") score += 500;
    else if (tag === "de-at" || tag === "de-ch") score += 480;
    else if (tag.startsWith("de-")) score += 200;
    else score += 100;
  }
  const preferences = code === "en" ? ENGLISH_VOICE_PREFERENCES : GERMAN_VOICE_PREFERENCES;
  const preferred = preferences.findIndex((pattern) => pattern.test(name));
  if (preferred >= 0) score += 5000 - preferred * 100;
  if (/natural|neural|premium|enhanced/i.test(name)) score += 40;
  if (voice.localService) score += 2;
  return score;
}

let resolver = null; // optional (entry, kind) => audio url override
let noticeShown = false;
let missingNoticeShown = new Set();
let ttsNoticeShown = new Set();
let synthRequestId = 0;
let voicesRequested = false;
let audioContext = null;
let lastAudio = null;
let lastUtterance = null;

export function setAudioResolver(fn) {
  resolver = typeof fn === "function" ? fn : null;
}

export function speechAvailable() {
  return typeof window !== "undefined" && "speechSynthesis" in window
    && typeof window.SpeechSynthesisUtterance === "function";
}

function synth() {
  return window.speechSynthesis;
}

function loadVoices() {
  try {
    return synth().getVoices() || [];
  } catch {
    return [];
  }
}

/** Kick off voice loading early (Chrome/Edge/Brave load them asynchronously). */
export function primeVoices() {
  if (!speechAvailable()) return;
  if (voicesRequested) return;
  voicesRequested = true;
  loadVoices();
  try {
    synth().addEventListener("voiceschanged", () => loadVoices());
  } catch {
    /* older browsers only expose the property */
  }
  if ("onvoiceschanged" in synth()) {
    const previous = synth().onvoiceschanged;
    synth().onvoiceschanged = (event) => {
      loadVoices();
      if (typeof previous === "function") previous.call(synth(), event);
    };
  }
}

/** Voices whose BCP-47 language matches the requested language (en-* / de-*). */
export function languageVoices(lang = store.lang) {
  const code = isEnglishLang(lang) ? "en" : "de";
  /* Accept only the requested language; fr and every other voice is rejected. */
  return loadVoices().filter((voice) => (code === "en" ? isEnglishVoice(voice) : isGermanVoice(voice)));
}

export function languageVoice(lang = store.lang) {
  const code = isEnglishLang(lang) ? "en" : "de";
  const voices = languageVoices(code);
  if (!voices.length) return null;
  return [...voices].sort((a, b) => voiceScore(b, code) - voiceScore(a, code))[0] || null;
}

/* Backwards-compatible names used by older callers. */
export const germanVoices = languageVoices;
export const germanVoice = languageVoice;

export function voiceSummary() {
  if (!speechAvailable()) return "browser speech unavailable";
  const voices = languageVoices();
  if (!voices.length) {
    return loadVoices().length ? `no ${voiceName()} voice installed` : "loading voices…";
  }
  return languageVoice()?.name || `${voices.length} ${voiceName()} voice(s)`;
}

/* ------------------------------------------------------------ Web Audio */
function context() {
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioContext) {
    try {
      audioContext = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
  return audioContext;
}

function blip(frequency, duration = 0.07, gain = 0.05, type = "sine") {
  const ctx = context();
  if (!ctx) return false;
  try {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    amp.gain.setValueAtTime(gain, ctx.currentTime);
    amp.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    osc.connect(amp).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
    return true;
  } catch {
    return false;
  }
}

export function tick(kind = "ok") {
  if (kind === "bad") return blip(196, 0.11, 0.055, "square");
  if (kind === "step") return blip(660, 0.09, 0.05);
  if (kind === "done") {
    blip(784, 0.1, 0.05);
    setTimeout(() => blip(1046, 0.14, 0.045), 90);
    return true;
  }
  if (kind === "fallback") {
    blip(523, 0.12, 0.05);
    setTimeout(() => blip(659, 0.12, 0.045), 110);
    setTimeout(() => blip(784, 0.16, 0.04), 220);
    return true;
  }
  return blip(880, 0.05, 0.035);
}

function notify(message) {
  if (noticeShown) return;
  noticeShown = true;
  toast(message, 4200);
}

/* --------------------------------------------------------------- audio */
function stopLastAudio() {
  if (lastAudio && typeof lastAudio.pause === "function") {
    try {
      lastAudio.pause();
      lastAudio.currentTime = 0;
    } catch {
      /* ignore */
    }
  }
  lastAudio = null;
}

export function stopAudio() {
  /* Invalidate a pending language voice wait when audio is stopped. */
  synthRequestId += 1;
  stopLastAudio();
  if (speechAvailable()) {
    try {
      synth().cancel();
    } catch {
      /* ignore */
    }
  }
}

function playFile(url, onFail, playbackRate = 1, onStart = null) {
  try {
    stopAudio();
    const audio = new Audio(url);
    audio.preload = "auto";
    audio.crossOrigin = "anonymous";
    if (playbackRate !== 1) {
      audio.preservesPitch = true;
      audio.playbackRate = playbackRate;
    }
    lastAudio = audio;
    let failed = false;
    const fail = () => {
      if (failed) return;
      failed = true;
      onFail?.();
    };
    audio.addEventListener("error", fail, { once: true });
    const started = audio.play();
    if (started && typeof started.then === "function") {
      started.then(() => onStart?.()).catch(fail);
    }
    lastUtterance = audio;
    return true;
  } catch {
    onFail?.();
    return false;
  }
}

function notifyTtsUnavailable(lang) {
  const code = isEnglishLang(lang) ? "en" : "de";
  if (ttsNoticeShown.has(code)) return;
  ttsNoticeShown.add(code);
  try {
    console.info(`[speech] ${LANG_NAME[code]} fallback audio is unavailable right now.`);
  } catch {
    /* ignore */
  }
  toast(`${LANG_NAME[code]} pronunciation audio is unavailable right now — check your connection or add a ${LANG_NAME[code]} voice.`, 5200);
}

/** A2 fallback: real English/German audio from the backend cache (never French). */
function playTtsFallback(lang, text, { onStart = null, token = synthRequestId } = {}) {
  const code = isEnglishLang(lang) ? "en" : "de";
  try {
    if (speechAvailable()) synth().cancel();
  } catch {
    /* ignore */
  }
  stopLastAudio();
  let audio;
  try {
    audio = new Audio(`/api/tts?lang=${code}&text=${encodeURIComponent(text)}`);
  } catch {
    if (token === synthRequestId) notifyTtsUnavailable(code);
    return true;
  }
  audio.preload = "auto";
  lastAudio = audio;
  lastUtterance = audio;
  let started = false;
  const fail = () => {
    if (started || token !== synthRequestId) return;
    if (lastAudio === audio) lastAudio = null;
    tick("fallback");
    notifyTtsUnavailable(code);
  };
  audio.addEventListener("error", fail, { once: true });
  const playback = audio.play();
  if (playback && typeof playback.then === "function") {
    playback.then(() => {
      if (token !== synthRequestId) {
        try {
          audio.pause();
          audio.currentTime = 0;
        } catch {
          /* ignore */
        }
        return;
      }
      started = true;
      onStart?.();
    }).catch((error) => {
      if (error?.name === "NotAllowedError") {
        try {
          console.info("[speech] Playback waits for the first click or key press.");
        } catch {
          /* ignore */
        }
        return;
      }
      fail();
    });
  }
  return true;
}

function waitForVoices(timeout = 900) {
  if (!speechAvailable()) return Promise.resolve(false);
  if (loadVoices().length) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      synth().addEventListener("voiceschanged", () => done(loadVoices().length > 0));
    } catch {
      /* ignore */
    }
    setTimeout(() => done(loadVoices().length > 0), timeout);
  });
}

function notifyMissingVoice(lang) {
  const code = isEnglishLang(lang) ? "en" : "de";
  if (missingNoticeShown.has(code)) return;
  missingNoticeShown.add(code);
  const name = LANG_NAME[code];
  const message = code === "en"
    ? "No English speech voice is installed — English pronunciation is unavailable until an English voice is added."
    : "No German speech voice is installed — German pronunciation is unavailable on this device until a German voice is added.";
  try {
    console.info(`[speech] No ${name} TTS voice is available on this device.`);
  } catch {
    /* ignore */
  }
  toast(message, 5200);
}

function waitForLanguageVoices(lang, timeout = 1600) {
  if (!speechAvailable()) return Promise.resolve(false);
  const code = isEnglishLang(lang) ? "en" : "de";
  if (languageVoices(code).length) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const done = (value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try { synth().removeEventListener("voiceschanged", onChange); } catch { /* ignore */ }
      resolve(value);
    };
    const onChange = () => {
      if (languageVoices(code).length) done(true);
    };
    try { synth().addEventListener("voiceschanged", onChange); } catch { /* ignore */ }
    timer = setTimeout(() => done(languageVoices(code).length > 0), timeout);
  });
}

/** No voice for the active language: keep the language tag and never use a fallback voice. */
function voiceMissing(lang, text, { rate = 0.92, pitch = 1, onStart = null } = {}) {
  const code = isEnglishLang(lang) ? "en" : "de";
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = LANG_FALLBACK_TAG[code];
  utterance.rate = rate;
  utterance.pitch = pitch;
  utterance.volume = 1;
  lastUtterance = utterance;
  notifyMissingVoice(code);
  tick("fallback");
  onStart?.();
  return true;
}

function speakLockedNow(lang, text, { rate = 0.92, pitch = 1, onStart = null } = {}, voice, fallback = null, token = synthRequestId) {
  const code = isEnglishLang(lang) ? "en" : "de";
  if (!voice || !isVoiceForLang(voice, code)) {
    if (fallback) return fallback();
    return voiceMissing(code, text, { rate, pitch, onStart });
  }
  const engine = synth();
  try {
    engine.cancel();
  } catch {
    /* ignore */
  }

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = toBcp47(voice.lang, LANG_FALLBACK_TAG[code]);
  utterance.rate = rate;
  utterance.pitch = pitch;
  utterance.volume = 1;

  let started = false;
  /* Online voices can take several seconds to download/start. Do not cancel
     them at the short local-voice timeout, or they end as "interrupted". */
  const startTimeout = voice.localService === false ? 7000 : 1600;
  const guard = setTimeout(() => {
    if (started || token !== synthRequestId) return;
    try { engine.cancel(); } catch { /* ignore */ }
    if (fallback) {
      fallback();
      return;
    }
    tick("fallback");
    notify(`Speech did not start — check system volume and install a ${LANG_NAME[code]} voice.`);
  }, startTimeout);

  utterance.onstart = () => {
    if (token !== synthRequestId) {
      try { engine.cancel(); } catch { /* ignore */ }
      return;
    }
    started = true;
    clearTimeout(guard);
    onStart?.();
  };
  utterance.onerror = (event) => {
    clearTimeout(guard);
    if (started || token !== synthRequestId) return;
    const reason = String(event?.error || "");
    if (reason === "canceled" || reason === "interrupted") return;
    if (fallback) {
      fallback();
      return;
    }
    tick("fallback");
    if (reason === "not-allowed") {
      notify("Your browser blocked speech until you interact with the page — click the speaker again.");
    } else if (reason === "language-unavailable" || reason === "voice-unavailable") {
      notifyMissingVoice(code);
    } else {
      notify(`${LANG_NAME[code]} pronunciation audio is unavailable here — playing a cue instead.`);
    }
  };

  lastUtterance = utterance;
  try {
    engine.speak(utterance);
    if (engine.paused) engine.resume();
  } catch {
    clearTimeout(guard);
    if (fallback) {
      fallback();
      return true;
    }
    tick("fallback");
    notify(`${LANG_NAME[code]} pronunciation audio could not start — playing a cue instead.`);
    return true;
  }
  return true;
}

function speakSynth(text, { rate = 0.92, pitch = 1, onStart = null } = {}) {
  const a2 = store.level === "a2";
  const code = isEnglishLang(store.lang) ? "en" : "de";
  if (!speechAvailable()) {
    if (a2) {
      const token = ++synthRequestId;
      stopLastAudio();
      return playTtsFallback(code, text, { onStart, token });
    }
    tick("fallback");
    notify("No speech engine here — playing a short cue instead.");
    return false;
  }

  primeVoices();
  const token = ++synthRequestId;
  if (a2) {
    stopLastAudio();
    try { synth().cancel(); } catch { /* ignore */ }
  }
  let fellBack = false;
  const fallback = a2
    ? () => {
        if (fellBack || token !== synthRequestId) return;
        fellBack = true;
        playTtsFallback(code, text, { onStart, token });
      }
    : null;
  const voice = languageVoice(code);
  if (voice) {
    return speakLockedNow(code, text, { rate, pitch, onStart }, voice, fallback, token);
  }

  /* Voices can load asynchronously (or only non-matching voices can be listed
     first). Wait for voiceschanged before deciding that no voice exists. */
  waitForLanguageVoices(code, 1600).then(() => {
    if (token !== synthRequestId) return;
    const ready = languageVoice(code);
    if (ready) {
      speakLockedNow(code, text, { rate, pitch, onStart }, ready, fallback, token);
    } else if (fallback) {
      fallback();
    } else {
      voiceMissing(code, text, { rate, pitch, onStart });
    }
  });
  return true;
}

/**
 * Speak text in the active language. Prefers the entry's own local recording,
 * then the browser voice, then a cue. Returns true when playback started.
 */
export function speak(text, { rate = 0.92, pitch = 1, entry = null, kind = "word", slow = false, url = null, onStart = null } = {}) {
  const value = String(text || "").trim();
  if (!value) return false;

  const override = resolver && entry ? resolver(entry, kind) : null;
  const localUrl = url || override
    || (entry ? (kind === "sentence" ? entry.audioSentence : entry.audioWord) : null);
  const synthRate = slow ? 0.6 : rate;

  if (localUrl) {
    const started = playFile(
      localUrl,
      () => speakSynth(value, { rate: synthRate, pitch, onStart }),
      slow ? 0.7 : 1,
      onStart,
    );
    if (started) return true;
  }

  return speakSynth(value, { rate: synthRate, pitch, onStart });
}

export function speakWord(entry, options = {}) {
  return speak(entry?.word || "", { ...options, entry, kind: "word" });
}

export function speakSentence(entry, options = {}) {
  return speak(entry?.sentence || entry?.word || "", { rate: 0.9, ...options, entry, kind: "sentence" });
}

export async function speakWhenReady(text, options = {}) {
  await waitForVoices();
  return speak(text, options);
}

export function stopSpeaking() {
  stopAudio();
}
