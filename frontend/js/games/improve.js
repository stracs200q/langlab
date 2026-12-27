/* Improve Your Vocabulary — hear a word, then pick it from 4 choices. */
import { api } from "../api.js";
import { refreshStats, store } from "../store.js?v=12";
import {
  esc, icon, pickDistractors, shuffle, toast,
} from "../ui.js?v=9";
import { speak, speakWord } from "../speech.js";
import { renderSessionSummary } from "./summary.js?v=2";

const OPTION_COUNT = 4;

export async function renderImprove(container) {
  const [qRes, pRes] = await Promise.all([
    api.random(10, "all"),
    api.random(90, "all"),
  ]);

  const questions = qRes.entries;
  const pool = [...pRes.entries, ...questions];
  const items = questions
    .map((q) => {
      let dist = pickDistractors(pool, q, OPTION_COUNT - 1);
      if (dist.length < OPTION_COUNT - 1) {
        dist = pickDistractors(pool.concat(questions), q, OPTION_COUNT - 1);
      }
      return { q, options: shuffle([q, ...dist].slice(0, OPTION_COUNT)) };
    })
    .filter((it) => it.options.length === OPTION_COUNT);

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
        <div class="round-pill-wrap">
          <div class="round-pill">Improve Your Vocabulary · card <b id="card-pos">1</b> of <b>${items.length}</b></div>
          <div class="pill-bar"><i id="bar" style="width:0%"></i></div>
        </div>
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

    const options = item.options.map((opt, i) => `
      <button class="option-card option-card--text" data-opt="${i}">
        <span class="option-label" style="font-size:1.15rem;line-height:1.4">${esc(opt.word)}</span>
        <span class="option-num">${i + 1}</span>
      </button>`).join("");

    stage.innerHTML = `
      <div class="mcq-head" style="justify-content:center;margin-bottom:20px">
        <button class="mcq-audio" id="audio" title="Replay the word" aria-label="Replay the word">${icon("speaker")}</button>
        <div class="mcq-word" style="font-size:1.1rem;font-weight:700;color:var(--ink-2)">Listen and choose the word</div>
      </div>
      <div class="mcq-grid improve-grid" id="options">${options}</div>
      <div class="mcq-footer">
        <div class="feedback" id="feedback" aria-live="polite"></div>
        <button class="primary-btn primary-btn--check" id="btn-main" disabled>Check</button>
        <p class="mcq-note">Press <b>1</b>–<b>4</b> to choose · Check when ready</p>
      </div>`;

    stage.querySelector("#audio").addEventListener("click", () => speakCurrent(item));
    stage.querySelector("#options").addEventListener("click", (event) => {
      const btn = event.target.closest("[data-opt]");
      if (!btn || state.checked) return;
      selectOption(Number(btn.dataset.opt));
    });
    stage.querySelector("#btn-main").addEventListener("click", () => {
      if (state.checked) next();
      else check();
    });

    /* Audio-first: play the target word as soon as the card appears. */
    speakCurrent(item);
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
      feedback.innerHTML = `${icon("close")} <b>${no}</b> <span class="feedback-answer">${answerLabel} <b>${esc(item.q.word)}</b></span>`;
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
        mode: "improve",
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
        subtitle: "Improve Your Vocabulary",
        entries: items.map((it) => it.q),
        correct: state.correctCount,
        withoutHelp: state.withoutHelp,
        total: items.length,
        onRestart: () => renderImprove(container),
      });
      return;
    }
    renderCard();
  }

  const onKey = (event) => {
    if (event.target.matches("input, textarea")) return;
    if (["1", "2", "3", "4"].includes(event.key) && !state.checked) selectOption(Number(event.key) - 1);
    if (event.key === "Enter" && state.selected !== null) {
      event.preventDefault();
      if (state.checked) next();
      else check();
    }
  };
  document.addEventListener("keydown", onKey);

  renderCard();
  return () => document.removeEventListener("keydown", onKey);
}
