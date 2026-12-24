/* Core gameplay: word step -> sentence step, per entry, in dataset order.
   Step A : type the word (faint ghost guide, per-character validation)
   Step B : type the same word inside its own example sentence
   Then the next entry. Audio works on both steps. */
import { api } from "../api.js";
import { store, refreshStats, toggleMark, normalizeRoundSize } from "../store.js?v=11";
import { esc, icon, imageTag, findForm, toast } from "../ui.js?v=9";
import { speakWord, speakSentence, stopAudio, tick } from "../speech.js";
import { createTypeStation } from "./typeslots.js?v=7";
import { renderSessionSummary } from "./summary.js";

const PAD = ["ä", "ö", "ü", "ß"];

/** Umlaut pad — German only. English needs no special-character keys. */
const padHtml = () => (store.lang === "en"
  ? ""
  : `<div class="pad">${PAD.map((c) => `<button class="pad-btn" type="button" data-char="${c}">${c}</button>`).join("")}</div>`);

export async function renderTypingGame(container, params) {
  const mode = params.mode === "sentence" ? "sentence" : "word";
  const size = normalizeRoundSize(Number(params.size) || store.prefs.roundSize);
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
    container.innerHTML = `<div class="page"><div class="empty-state"><b>No words to practise</b>
      <p>Start a round instead.</p>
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
  };

  container.innerHTML = `
    <div class="play">
      <div class="play-top">
        <a class="circle-btn" href="${isRound ? `#${store.base}/rounds` : `#${store.base}/games`}" aria-label="Back">${icon("back")}</a>
        <div class="round-pill-wrap">
          <div class="round-pill">
            ${roundInfo
              ? `Round <b>${roundInfo.round}</b> of <b>${roundInfo.of}</b>`
              : `<b>${esc(title)}</b> · card <b id="card-pos">1</b> of <b>${entries.length}</b>`}
          </div>
          <div class="pill-bar"><i id="bar" style="width:0%"></i></div>
        </div>
        <button class="ghost-btn" id="restart">${icon("restart")} Restart</button>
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
  const footStep = container.querySelector("#foot-step");

  let station = null;
  let advancing = false;
  let currentStep = "word";
  let currentTarget = "";
  let audioStarted = false;
  let gestureArmed = false;
  let gestureRetry = null;

  const entryNow = () => entries[state.entry];

  function stepTarget(entry, kind) {
    if (kind !== "sentence") return { target: entry.word, form: null };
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
    const { target, form } = stepTarget(entry, kind);
    currentTarget = target;
    state.solved = false;

    const stepLabel = mode === "sentence"
      ? "Type the word inside the sentence"
      : kind === "word"
        ? "Step 1 of 2 · Type the word"
        : "Step 2 of 2 · Type the word in the sentence";

    footStep.textContent = mode === "sentence"
      ? "Sentence step"
      : kind === "word" ? "Step 1 of 2" : "Step 2 of 2";

    const pos = container.querySelector("#card-pos");
    if (pos) pos.textContent = String(state.entry + 1);

    if (kind === "word") {
      stage.innerHTML = `
        <div class="step-badge">${esc(stepLabel)}</div>
        ${imageTag(entry, "stage-img", entry.word)}
        <div class="stage-caption">What is this in ${esc(store.config.languageName)}?</div>
        <div class="type-mount type-mount--big" id="type-mount"></div>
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
             <div class="stage-caption">Type the word that belongs to this sentence:</div>
             <div class="type-mount type-mount--big" id="type-mount"></div>`}
        ${padHtml()}
        <div class="feedback" id="feedback" aria-live="polite"></div>`;
    }

    const mount = stage.querySelector("#type-mount");
    station = createTypeStation({
      target,
      variant: kind === "word" || !form ? "block" : "inline",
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

  speakBtn.addEventListener("click", () => {
    const entry = entryNow();
    if (currentStep === "word") speakWord(entry);
    else speakSentence(entry);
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

  container.querySelector("#restart").addEventListener("click", () => {
    stopAudio();
    disarmGestureFallback();
    advancing = false;
    state.entry = 0;
    state.step = 0;
    state.hints = 0;
    state.mistakes = 0;
    state.correctCount = 0;
    state.withoutHelp = 0;
    renderStep();
  });

  renderStep();

  return () => {
    stopAudio();
    disarmGestureFallback();
    station?.destroy?.();
    station = null;
    window.removeEventListener("keydown", onWindowKey);
  };
}
