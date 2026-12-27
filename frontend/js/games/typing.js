/* Core gameplay: word step -> sentence step, per entry, in dataset order.
   Step A : type the word (faint ghost guide, per-character validation)
   Step B : type the same word inside its own example sentence
   Then the next entry. Audio works on both steps. */
import { api } from "../api.js";
import { store, refreshStats, toggleMark, effectiveRoundSize } from "../store.js?v=12";
import { esc, icon, imageTag, findForm, toast } from "../ui.js?v=9";
import { speakWord, speakSentence, stopAudio, tick } from "../speech.js";
import { createTypeStation } from "./typeslots.js?v=8";
import { renderSessionSummary } from "./summary.js?v=2";

const PAD = ["ä", "ö", "ü", "ß"];

/* CEFR rank: full-sentence typing applies from A2 upward for every language. */
const LEVEL_RANK = { a1: 1, a2: 2, b1: 3, b2: 4, c1: 5, c2: 6 };
const levelRank = (level) => LEVEL_RANK[String(level || "").toLowerCase()] || 1;

/** Umlaut pad — German only. English needs no special-character keys. */
const padHtml = () => (store.lang === "en"
  ? ""
  : `<div class="pad">${PAD.map((c) => `<button class="pad-btn" type="button" data-char="${c}">${c}</button>`).join("")}</div>`);

export async function renderTypingGame(container, params) {
  const mode = params.mode === "sentence" ? "sentence" : "word";
  const sentenceModeAvailable = levelRank(store.level || store.config?.level) >= 2;
  /* A2 and above always run 20-word rounds, even from an old size link. */
  const size = effectiveRoundSize(store.level, Number(params.size) || store.prefs.roundSize);
  const isRound = Boolean(params.round);
  const title = params.title
    ? decodeURIComponent(params.title)
    : mode === "sentence" ? "Sentence Builder" : "Type Your Words";

  let entries = [];
  let roundInfo = null;

  if (isRound) {
    const data = await api.round(Number(params.round), size);
    entries = data.entries;
    roundInfo = { round: Number(params.round), of: data.of };
  } else if (params.marked) {
    /* Only the words starred in the active language + level database. */
    const data = await api.review("marked");
    entries = data.entries;
  } else if (params.ids) {
    const maxIndex = store.config?.totalEntries || 578;
    const ids = params.ids.split(",").map(Number).filter((n) => n >= 1 && n <= maxIndex);
    const fetched = await Promise.all(ids.slice(0, 60).map((id) => api.entry(id).catch(() => null)));
    entries = fetched.filter(Boolean);
  } else {
    const data = await api.random(10, "all");
    entries = data.entries;
  }

  if (!entries.length) {
    const markedEmpty = Boolean(params.marked);
    const levelLabel = String(store.level || "a1").toUpperCase();
    const langName = store.config?.languageName || (store.lang === "en" ? "English" : "German");
    container.innerHTML = `<div class="page"><div class="empty-state"><b>${markedEmpty ? "No marked words yet" : "No words to practise"}</b>
      <p>${markedEmpty
        ? `Star a word in ${esc(langName)} ${esc(levelLabel)} and it will appear here.`
        : "Start a round instead."}</p>
      <div class="complete-actions"><a class="btn btn--primary" href="#${store.base}/rounds">Choose a round</a></div></div></div>`;
    return;
  }

  const steps = mode === "sentence" ? ["sentence"] : ["word", "sentence"];
  const state = {
    entry: 0,
    step: 0,
    solved: false,
    hints: 0,
    mistakes: 0,
    correctCount: 0,
    withoutHelp: 0,
    fullSentence: false,
    hideSentence: false,
  };

  container.innerHTML = `
    <div class="play">
      <div class="play-top">
        <div class="round-pill-wrap">
          <div class="round-pill">
            ${roundInfo
              ? `Round <b>${roundInfo.round}</b> of <b>${roundInfo.of}</b>`
              : `<b>${esc(title)}</b> · card <b id="card-pos">1</b> of <b>${entries.length}</b>`}
          </div>
          <div class="pill-bar"><i id="bar" style="width:0%"></i></div>
        </div>
      </div>

      <div class="stage stage--typing" id="stage"></div>

      <div class="play-foot">
        <div class="foot-left">
          <span class="key-chip">↵</span> next
          <span class="key-chip">⌫</span> fix
          ${store.lang === "en"
            ? `<span class="key-chip">A–Z</span> letters`
            : `<span class="key-chip">ä ö ü ß</span> special letters`}
          <span id="foot-step">Step 1 of 2</span>
        </div>
        <div class="foot-center">
          ${sentenceModeAvailable ? `
          <button class="round-btn" id="btn-full" type="button" title="Type the full sentence" aria-pressed="false" hidden>${icon("sentence")}</button>
          <button class="round-btn" id="btn-sentence-audio" type="button" title="Replay the sentence" hidden>${icon("speaker")}</button>
          <button class="round-btn" id="btn-hide" type="button" title="Hide the sentence text" aria-pressed="false" hidden>${icon("eyeOff")}</button>
          <button class="round-btn" id="btn-hint" type="button" title="Show the first letter of this word" hidden>${icon("letters")}</button>
          ` : ""}
          <button class="round-btn" id="btn-eye" title="Show the answer">${icon("eye")}</button>
          <button class="round-btn" id="btn-speak" title="Hear it in ${esc(store.config.languageName)}">${icon("speaker")}</button>
          <button class="round-btn" id="btn-star" title="Mark this word">${icon("star")}</button>
        </div>
        <button class="primary-btn" id="btn-main" disabled>Continue</button>
      </div>
    </div>`;

  const stage = container.querySelector("#stage");
  const bar = container.querySelector("#bar");
  const mainBtn = container.querySelector("#btn-main");
  const starBtn = container.querySelector("#btn-star");
  const eyeBtn = container.querySelector("#btn-eye");
  const speakBtn = container.querySelector("#btn-speak");
  const fullBtn = container.querySelector("#btn-full");
  const sentenceAudioBtn = container.querySelector("#btn-sentence-audio");
  const hideBtn = container.querySelector("#btn-hide");
  const hintBtn = container.querySelector("#btn-hint");
  const footStep = container.querySelector("#foot-step");

  let station = null;
  let hintFlashTimer = null;
  let advancing = false;
  let currentStep = "word";
  let currentTarget = "";
  let audioStarted = false;
  let gestureArmed = false;
  let gestureRetry = null;

  const entryNow = () => entries[state.entry];

  const clearHintFlash = () => {
    if (hintFlashTimer) {
      clearTimeout(hintFlashTimer);
      hintFlashTimer = null;
    }
    hintBtn?.classList.remove("is-flash");
  };

  const flashHintButton = () => {
    if (!hintBtn) return;
    clearHintFlash();
    hintBtn.classList.add("is-flash");
    hintFlashTimer = setTimeout(() => {
      hintBtn.classList.remove("is-flash");
      hintFlashTimer = null;
    }, 2000);
  };

  function stepTarget(entry, kind, fullSentenceMode = false) {
    if (kind !== "sentence") return { target: entry.word, form: null };
    if (fullSentenceMode) {
      return { target: String(entry.sentence || entry.word || "").trim(), form: null };
    }
    const form = findForm(entry);
    return { target: form?.token || entry.word, form };
  }

  function setProgress() {
    const stepsTotal = entries.length * steps.length;
    const done = state.entry * steps.length + state.step + (state.solved ? 1 : 0);
    bar.style.width = `${Math.round((done / stepsTotal) * 100)}%`;
  }

  function feedback(text, tone = "") {
    const el = stage.querySelector("#feedback");
    if (!el) return;
    el.className = `feedback${tone ? ` feedback--${tone}` : ""}`;
    el.innerHTML = text;
  }

  function renderStep() {
    // Leaving the previous step must silence its recording before the next one speaks.
    stopAudio();
    disarmGestureFallback();
    station?.destroy?.();
    station = null;
    const entry = entryNow();
    const kind = steps[state.step];
    currentStep = kind;
    const fullSentenceMode = kind === "sentence" && sentenceModeAvailable
      && (state.fullSentence || state.hideSentence);
    const hideMode = fullSentenceMode && state.hideSentence;
    const { target, form } = stepTarget(entry, kind, fullSentenceMode);
    currentTarget = target;
    state.solved = false;

    /* Strict step badge: only the position, never extra wording. */
    const stepLabel = mode === "sentence"
      ? "1 of 1"
      : kind === "word" ? "1 of 2" : "2 of 2";
    footStep.textContent = stepLabel;

    const pos = container.querySelector("#card-pos");
    if (pos) pos.textContent = String(state.entry + 1);

    /* Sentence tools exist from A2 upward; A1 keeps its original controls. */
    const sentenceTools = sentenceModeAvailable && kind === "sentence";
    if (fullBtn) {
      fullBtn.hidden = !sentenceTools;
      fullBtn.classList.toggle("is-on", fullSentenceMode);
      fullBtn.setAttribute("aria-pressed", String(fullSentenceMode));
      fullBtn.title = fullSentenceMode ? "Type the word in the sentence" : "Type the full sentence";
    }
    if (sentenceAudioBtn) sentenceAudioBtn.hidden = !sentenceTools;
    if (hideBtn) {
      /* Dictation toggle appears only once full-sentence typing is active. */
      hideBtn.hidden = !fullSentenceMode;
      hideBtn.classList.toggle("is-on", hideMode);
      hideBtn.setAttribute("aria-pressed", String(hideMode));
      hideBtn.title = hideMode ? "Show the sentence text" : "Hide the sentence text";
    }
    /* First-letter hint appears only once hide-text dictation mode is active. */
    if (hintBtn) {
      hintBtn.hidden = !hideMode;
      if (!hideMode) clearHintFlash();
    }
    /* A2+ sentence step has no reveal button; A1 and word steps keep it. */
    if (eyeBtn) {
      if (sentenceTools) {
        eyeBtn.remove();
      } else if (!eyeBtn.isConnected && speakBtn?.parentNode) {
        speakBtn.parentNode.insertBefore(eyeBtn, speakBtn);
      }
    }
    if (speakBtn) speakBtn.hidden = sentenceTools;

    if (kind === "word") {
      stage.innerHTML = `
        <div class="step-badge">${esc(stepLabel)}</div>
        ${imageTag(entry, "stage-img", entry.word)}
        ${padHtml()}
        <div class="type-mount type-mount--big" id="type-mount"></div>
        <div class="feedback" id="feedback" aria-live="polite"></div>`;
    } else if (fullSentenceMode) {
      /* No caption and no dotted preview line: only the typing slots remain. */
      stage.innerHTML = `
        <div class="step-badge">${esc(stepLabel)}</div>
        ${imageTag(entry, "stage-img stage-img--small", entry.word)}
        <div class="type-mount type-mount--big type-mount--sentence" id="type-mount"></div>
        ${padHtml()}
        <div class="feedback" id="feedback" aria-live="polite"></div>`;
    } else {
      const sentenceHtml = form
        ? `${esc(form.prefix)}<span class="blank-slot" id="type-mount"></span>${esc(form.suffix)}`
        : `<span id="sentence-plain">${esc(entry.sentence)}</span>`;
      stage.innerHTML = `
        <div class="step-badge">${esc(stepLabel)}</div>
        ${imageTag(entry, "stage-img stage-img--small", entry.word)}
        ${form
          ? `<div class="sentence-type" id="sentence-line">${sentenceHtml}</div>`
          : `<div class="sentence-type">${sentenceHtml}</div>
             <div class="type-mount type-mount--big" id="type-mount"></div>`}
        ${padHtml()}
        <div class="feedback" id="feedback" aria-live="polite"></div>`;
    }

    const mount = stage.querySelector("#type-mount");
    station = createTypeStation({
      target,
      variant: kind === "word" || !form ? "block" : "inline",
      maskGhost: hideMode,
      skipPunctuation: fullSentenceMode,
      ariaLabel: fullSentenceMode ? "Type the full sentence" : "Type the word",
      onWrong: ({ expected }) => {
        state.mistakes += 1;
        // The wrong key is never written into the word — just say what is needed.
        feedback(`${icon("close")} Not that key — type “${esc(expected)}”`, "bad");
      },
      onComplete: () => onStepComplete(),
      onProgress: () => {
        if (!state.solved) feedback("");
      },
      onBackspace: () => {
        if (!state.solved) feedback("");
      },
      onEnter: () => {
        if (state.solved) advance();
      },
    });
    mount.replaceWith(station.el);
    station.el.id = "type-mount";

    stage.querySelector(".pad")?.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-char]");
      if (!btn || !station) return;
      station.input(btn.dataset.char);
      station.focus();
    });

    setProgress();
    /* Star marks the word on Step 1 only; the sentence step has no star. */
    starBtn.hidden = kind !== "word";
    starBtn.classList.toggle("is-on", store.markedIds.has(entry.index));
    mainBtn.disabled = true;
    mainBtn.textContent = "Continue";

    station.focus();
    requestAnimationFrame(() => station?.focus());
    // Every step pronounces itself the moment it appears — no click required.
    speakStepOnLoad();
  }

  function speakStepOnLoad() {
    const entry = entryNow();
    audioStarted = false;
    const options = { onStart: () => { audioStarted = true; } };
    if (currentStep === "word") speakWord(entry, options);
    else speakSentence(entry, options);
    armGestureFallback();
  }

  /**
   * Browsers can block the very first ungesture-initiated clip. Keep one
   * capture-phase listener that retries the current step on the first real
   * pointer/key gesture; it removes itself either way.
   */
  function armGestureFallback() {
    if (gestureArmed) return;
    gestureArmed = true;
    gestureRetry = () => {
      disarmGestureFallback();
      if (!audioStarted && !state.solved) speakStepOnLoad();
    };
    window.addEventListener("pointerdown", gestureRetry, true);
    window.addEventListener("keydown", gestureRetry, true);
  }

  function disarmGestureFallback() {
    if (gestureRetry) {
      window.removeEventListener("pointerdown", gestureRetry, true);
      window.removeEventListener("keydown", gestureRetry, true);
    }
    gestureRetry = null;
    gestureArmed = false;
  }

  function onStepComplete() {
    if (state.solved) return;
    state.solved = true;
    tick("done");
    feedback(`${icon("check")} Correct!`, "ok");
    mainBtn.disabled = false;
    mainBtn.textContent = state.entry + 1 >= entries.length && state.step + 1 >= steps.length
      ? "Finish" : "Continue";
    setProgress();
    // No automatic advance: the learner clicks Continue or presses Enter.
  }

  async function recordEntry() {
    const entry = entryNow();
    const clean = state.hints === 0 && state.mistakes === 0;
    state.correctCount += 1;
    if (clean) state.withoutHelp += 1;
    try {
      await api.attempt({
        entryId: entry.index,
        mode: mode === "sentence" ? "fill" : "easiest",
        correct: true,
        usedHelp: !clean,
        round: roundInfo?.round ?? null,
      });
      await refreshStats();
    } catch {
      /* progress is best effort */
    }
  }

  async function advance() {
    // Continue and Enter can fire back to back; only the first call may record
    // the entry and move on.
    if (!state.solved || advancing) return;
    advancing = true;
    try {
      if (state.step + 1 < steps.length) {
        state.step += 1;
        renderStep();
        return;
      }

      await recordEntry();
      state.hints = 0;
      state.mistakes = 0;
      state.step = 0;
      state.entry += 1;
      if (state.entry >= entries.length) {
        await finish();
        return;
      }
      renderStep();
    } finally {
      advancing = false;
    }
  }

  async function finish() {
    stopAudio();
    disarmGestureFallback();
    const total = entries.length;
    if (roundInfo) {
      try {
        await api.completeRound({
          round: roundInfo.round,
          size,
          score: state.correctCount,
          total,
          withoutHelp: state.withoutHelp,
        });
      } catch {
        /* still show the summary */
      }
      location.hash = `#${store.base}/complete?round=${roundInfo.round}&size=${size}`;
      return;
    }
    renderSessionSummary(container, {
      title: "Well done!",
      subtitle: esc(title),
      entries,
      correct: state.correctCount,
      withoutHelp: state.withoutHelp,
      total,
      onRestart: () => renderTypingGame(container, params),
    });
  }

  mainBtn.addEventListener("click", () => {
    if (state.solved) advance();
  });

  eyeBtn.addEventListener("click", () => {
    if (!station || state.solved) return;
    state.hints += 1;
    station.reveal();
  });

  hintBtn?.addEventListener("click", () => {
    if (!station || state.solved || hintBtn.hidden) return;
    /* Reveal only the first letter of the word under the cursor. */
    if (station.hintFirstLetter()) state.hints += 1;
    flashHintButton();
    station.focus();
  });

  speakBtn.addEventListener("click", () => {
    const entry = entryNow();
    if (currentStep === "word") speakWord(entry);
    else speakSentence(entry);
  });

  fullBtn?.addEventListener("click", () => {
    if (currentStep !== "sentence") return;
    const next = !(state.fullSentence || state.hideSentence);
    state.fullSentence = next;
    if (!next && state.hideSentence) state.hideSentence = false;
    renderStep();
  });

  hideBtn?.addEventListener("click", () => {
    if (currentStep !== "sentence") return;
    state.hideSentence = !state.hideSentence;
    if (state.hideSentence) state.fullSentence = true;
    renderStep();
  });

  sentenceAudioBtn?.addEventListener("click", () => {
    const entry = entryNow();
    if (currentStep === "sentence") speakSentence(entry);
    else speakWord(entry);
  });

  starBtn.addEventListener("click", async () => {
    const on = await toggleMark(entryNow().index);
    starBtn.classList.toggle("is-on", on);
    toast(on ? "Word marked" : "Mark removed");
  });

  // Keyboard fallback: keystrokes always reach the active typing step, even
  // when the hidden capture input does not hold focus (e.g. after a click).
  const onWindowKey = (event) => {
    if (!station) return;
    const modal = document.getElementById("modal-root");
    if (modal && !modal.hidden) return;
    const target = event.target;
    if (target && target.closest && target.closest(".type-station")) return;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || "")) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    if (event.key === "Enter") {
      event.preventDefault();
      if (state.solved) advance();
      return;
    }
    if (state.solved) return;
    if (event.key === "Backspace") {
      event.preventDefault();
      station.backspace();
      station.focus();
      return;
    }
    if ([...String(event.key || "")].length === 1) {
      event.preventDefault();
      station.input(event.key);
      station.focus();
    }
  };
  window.addEventListener("keydown", onWindowKey);

  renderStep();

  return () => {
    stopAudio();
    disarmGestureFallback();
    clearHintFlash();
    station?.destroy?.();
    station = null;
    window.removeEventListener("keydown", onWindowKey);
  };
}
