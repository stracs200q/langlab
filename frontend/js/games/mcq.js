/* Multiple-choice engine: Word Meaning (images), Little Words, Sentence match. */
import { api } from "../api.js";
import { refreshStats, toggleMark, store } from "../store.js?v=11";
import {
  esc, icon, imageTag, maskSentence, pickDistractors, shuffle, toast,
} from "../ui.js?v=9";
import { speak, speakWord } from "../speech.js";
import { renderSessionSummary } from "./summary.js";

const TITLES = {
  image: "Word Meaning",
  sentence: "Past, Present, Future",
  word: "Little Words",
};

const HINTS = {
  image: () => `Choose the picture that matches the ${store.config.languageName} word.`,
  sentence: () => "Pick the sentence that belongs to this picture.",
  word: () => `Which ${store.config.languageName} word fills the blank?`,
};

export async function renderMcq(container, params) {
  const kind = params.kind || "image";
  const little = Boolean(params.little);
  const title = TITLES[kind] || "Word Meaning";

  const [qRes, pRes] = await Promise.all([
    api.random(10, little ? "little" : "all"),
    api.random(90, little ? "little" : "all"),
  ]);

  let pool = [...pRes.entries, ...qRes.entries];
  let questions = qRes.entries;
  if (kind === "word") {
    questions = questions.filter((e) => e.sentence);
    pool = pool.filter((e) => e.sentence || e.word);
  }

  const items = questions
    .map((q) => {
      let dist = pickDistractors(pool, q, 2);
      if (dist.length < 2) dist = pickDistractors(pool.concat(questions), q, 2);
      return { q, options: shuffle([q, ...dist].slice(0, 3)) };
    })
    .filter((it) => it.options.length === 3);

  if (!items.length) {
    container.innerHTML = `<div class="page"><div class="empty-state"><b>Nothing to practise here</b>
      <p>The dataset does not hold enough matching words for this mode.</p>
      <div class="complete-actions"><a class="btn btn--primary" href="#${store.base}/games">Back to games</a></div></div></div>`;
    return;
  }

  const state = { index: 0, selected: null, checked: false, correctCount: 0, withoutHelp: 0 };

  container.innerHTML = `
    <div class="play">
      <div class="play-top">
        <a class="circle-btn" href="#${store.base}/games" aria-label="Back">${icon("back")}</a>
        <div class="round-pill-wrap">
          <div class="round-pill">${esc(title)} · card <b id="card-pos">1</b> of <b>${items.length}</b></div>
          <div class="pill-bar"><i id="bar" style="width:0%"></i></div>
        </div>
        <button class="ghost-btn" id="restart">${icon("restart")} Restart</button>
      </div>

      <div class="stage" id="stage" style="align-items:stretch;justify-content:safe center;padding-top:8px;padding-bottom:24px"></div>
    </div>`;

  const stage = container.querySelector("#stage");
  const bar = container.querySelector("#bar");

  function speakCurrent(item) {
    if (!speakWord(item.q)) toast("Audio is unavailable for this word");
  }

  function renderCard() {
    const item = items[state.index];
    state.selected = null;
    state.checked = false;
    container.querySelector("#card-pos").textContent = String(state.index + 1);
    bar.style.width = `${Math.round((state.index / items.length) * 100)}%`;

    const masked = kind === "word" ? maskSentence(item.q) : null;

    const head = kind === "image"
      ? `<div class="mcq-head">
          <button class="mcq-audio" id="audio" title="Hear the word">${icon("speaker")}</button>
          <div>
            <div class="mcq-word">${esc(item.q.word)}</div>
            <div class="mcq-sentence">${esc(item.q.sentence)}</div>
          </div>
          <button class="round-btn mcq-star${store.markedIds.has(item.q.index) ? " is-on" : ""}" id="star" title="Mark this word">${icon("star")}</button>
        </div>
        <p class="mcq-note" style="margin:0 0 14px">${esc(HINTS[kind]())}</p>`
      : kind === "sentence"
        ? `<div class="mcq-head">
            ${imageTag(item.q, "stage-img stage-img--small", item.q.word)}
            <div>
              <div class="mcq-word">${esc(item.q.word)}</div>
              <div class="mcq-sentence">${esc(HINTS[kind]())}</div>
            </div>
            <button class="round-btn mcq-star${store.markedIds.has(item.q.index) ? " is-on" : ""}" id="star" title="Mark this word">${icon("star")}</button>
          </div>`
        : `<div class="mcq-head">
            ${imageTag(item.q, "stage-img stage-img--small", item.q.word)}
            <div style="text-align:left">
              <div class="sentence-big" style="margin:0">${masked ? masked.html : esc(item.q.sentence)}</div>
              <div class="mcq-sentence">${esc(HINTS[kind]())}</div>
            </div>
            <button class="round-btn mcq-star${store.markedIds.has(item.q.index) ? " is-on" : ""}" id="star" title="Mark this word">${icon("star")}</button>
          </div>`;

    const options = item.options.map((opt, i) => {
      if (kind === "image") {
        /* Pictures only: no word underneath, so the picture carries the answer. */
        return `<button class="option-card" data-opt="${i}" aria-label="Picture ${i + 1}">
          <span class="option-media">${imageTag(opt, "", `Picture ${i + 1}`)}</span>
          <span class="option-num">${i + 1}</span>
        </button>`;
      }
      const label = kind === "sentence" ? opt.sentence : opt.word;
      return `<button class="option-card option-card--text" data-opt="${i}">
        <span class="option-label" style="font-size:${kind === "sentence" ? "0.95rem" : "1.15rem"};line-height:1.4">${esc(label)}</span>
        <span class="option-num">${i + 1}</span>
      </button>`;
    }).join("");

    stage.innerHTML = `
      ${head}
      <div class="mcq-grid" id="options" style="${kind === "image" ? "" : "max-width:820px;width:100%;margin:0 auto"}">${options}</div>
      <div class="mcq-footer">
        <div class="feedback" id="feedback" aria-live="polite"></div>
        <button class="primary-btn primary-btn--check" id="btn-main" disabled>Check</button>
        <p class="mcq-note">Press <b>1</b>, <b>2</b> or <b>3</b> to choose · Check when ready</p>
      </div>`;

    stage.querySelector("#audio")?.addEventListener("click", () => speakCurrent(item));
    const starButton = stage.querySelector("#star");
    starButton.addEventListener("click", async () => {
      const on = await toggleMark(item.q.index);
      starButton.classList.toggle("is-on", on);
      toast(on ? "Word marked" : "Mark removed");
    });

    stage.querySelector("#options").addEventListener("click", (event) => {
      const btn = event.target.closest("[data-opt]");
      if (!btn || state.checked) return;
      selectOption(Number(btn.dataset.opt));
    });

    document.querySelector("#btn-main");
    stage.querySelector("#btn-main").addEventListener("click", () => {
      if (state.checked) next();
      else check();
    });
  }

  function selectOption(index) {
    state.selected = index;
    stage.querySelectorAll("[data-opt]").forEach((el) => {
      el.classList.toggle("is-selected", Number(el.dataset.opt) === index);
    });
    stage.querySelector("#btn-main").disabled = false;
  }

  async function check() {
    if (state.checked || state.selected === null) return;
    state.checked = true;
    const item = items[state.index];
    const chosen = item.options[state.selected];
    const ok = chosen.index === item.q.index;
    state.correctCount += ok ? 1 : 0;
    state.withoutHelp += ok ? 1 : 0;

    stage.querySelectorAll("[data-opt]").forEach((el) => {
      const opt = item.options[Number(el.dataset.opt)];
      if (opt.index === item.q.index) el.classList.add("is-correct");
      else if (opt === chosen) el.classList.add("is-wrong");
    });

    // Verdict copy and the spoken clip follow the active language.
    const english = store.lang === "en";
    const yes = english ? "Correct!" : "Richtig!";
    const no = english ? "Wrong!" : "Falsch!";
    const answerLabel = english ? "The answer is" : "Die Antwort ist";
    const clip = english
      ? (ok ? "/assets/audio/en/feedback_correct.mp3" : "/assets/audio/en/feedback_wrong.mp3")
      : (ok ? "/assets/audio/feedback_richtig.mp3" : "/assets/audio/feedback_falsch.mp3");

    const feedback = stage.querySelector("#feedback");
    if (ok) {
      feedback.className = "feedback feedback--ok feedback--verdict";
      feedback.innerHTML = `${icon("check")} <b>${yes}</b>`;
    } else {
      feedback.className = "feedback feedback--bad feedback--verdict";
      feedback.innerHTML = `${icon("close")} <b>${no}</b> <span class="feedback-answer">${answerLabel} <b>${esc(kind === "image" ? item.q.word : item.q.sentence)}</b></span>`;
    }

    const spoken = speak(ok ? yes : no, { url: clip, rate: 0.95 });
    if (!spoken) toast("Feedback audio is unavailable here");

    const btn = stage.querySelector("#btn-main");
    btn.textContent = state.index + 1 >= items.length ? "Finish" : "Continue";
    btn.classList.remove("primary-btn--check");
    bar.style.width = `${Math.round(((state.index + 1) / items.length) * 100)}%`;

    try {
      await api.attempt({
        entryId: item.q.index,
        mode: kind === "image" ? "meaning" : kind === "sentence" ? "sentences" : "little",
        correct: ok,
        usedHelp: false,
        round: null,
      });
      await refreshStats();
    } catch {
      /* ignore */
    }
  }

  function next() {
    state.index += 1;
    if (state.index >= items.length) {
      renderSessionSummary(container, {
        title: "Well done!",
        subtitle: title,
        entries: items.map((it) => it.q),
        correct: state.correctCount,
        withoutHelp: state.withoutHelp,
        total: items.length,
        onRestart: () => renderMcq(container, params),
      });
      return;
    }
    renderCard();
  }

  const onKey = (event) => {
    if (event.target.matches("input, textarea")) return;
    if (["1", "2", "3"].includes(event.key) && !state.checked) selectOption(Number(event.key) - 1);
    if (event.key === "Enter" && state.selected !== null) {
      event.preventDefault();
      if (state.checked) next();
      else check();
    }
  };
  document.addEventListener("keydown", onKey);

  container.querySelector("#restart").addEventListener("click", () => {
    state.index = 0;
    state.correctCount = 0;
    state.withoutHelp = 0;
    renderCard();
  });

  renderCard();
  return () => document.removeEventListener("keydown", onKey);
}
