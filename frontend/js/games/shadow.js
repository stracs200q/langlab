/* Shadowing — listen, repeat out loud, move on. */
import { api } from "../api.js";
import { refreshStats, toggleMark, store } from "../store.js?v=11";
import { esc, icon, imageTag, toast } from "../ui.js?v=9";
import { speakSentence } from "../speech.js";
import { renderSessionSummary } from "./summary.js";

export async function renderShadow(container) {
  const data = await api.random(8, "all");
  const entries = data.entries;
  const state = { index: 0, repeated: 0 };

  container.innerHTML = `
    <div class="play">
      <div class="play-top">
        <a class="circle-btn" href="#${store.base}/games" aria-label="Back">${icon("back")}</a>
        <div class="round-pill-wrap">
          <div class="round-pill">Shadowing · card <b id="pos">1</b> of <b>${entries.length}</b></div>
          <div class="pill-bar"><i id="bar" style="width:0%"></i></div>
        </div>
        <button class="ghost-btn" id="restart">${icon("restart")} Restart</button>
      </div>
      <div class="stage" id="stage"></div>
    </div>`;

  const stage = container.querySelector("#stage");
  const bar = container.querySelector("#bar");
  const pos = container.querySelector("#pos");

  function current() { return entries[state.index]; }

  function renderCard() {
    const entry = current();
    pos.textContent = String(state.index + 1);
    bar.style.width = `${Math.round((state.index / entries.length) * 100)}%`;
    stage.innerHTML = `
      ${imageTag(entry, "stage-img stage-img--small", entry.word)}
      <div class="word-big">${esc(entry.word)}</div>
      <div class="sentence-big" style="font-size:1.35rem;font-weight:600">${esc(entry.sentence)}</div>
      <div class="pad" style="margin-top:22px">
        <button class="pad-btn" id="hear" style="padding:0 18px">${icon("speaker")} Hear it</button>
        <button class="pad-btn" id="slow" style="padding:0 18px">Slowly</button>
        <button class="round-btn${store.markedIds.has(entry.index) ? " is-on" : ""}" id="star" title="Mark this word">${icon("star")}</button>
      </div>
      <div class="feedback" id="feedback" style="color:var(--muted);font-weight:600">
        Listen, then say the sentence out loud.
      </div>
      <div class="complete-actions" style="margin-top:14px">
        <button class="btn" id="again">${icon("restart")} Again</button>
        <button class="btn btn--primary" id="done">I said it ${icon("arrowRight")}</button>
      </div>`;

    stage.querySelector("#hear").addEventListener("click", () => play(0.95));
    stage.querySelector("#slow").addEventListener("click", () => play(0.62));
    stage.querySelector("#again").addEventListener("click", () => play(0.95));
    const starButton = stage.querySelector("#star");
    starButton.addEventListener("click", async () => {
      const on = await toggleMark(entry.index);
      starButton.classList.toggle("is-on", on);
    });
    stage.querySelector("#done").addEventListener("click", () => finishCard(true));
  }

  function play(rate) {
    const entry = current();
    if (!speakSentence(entry, { slow: rate < 0.8 })) {
      toast("Audio is unavailable for this sentence");
    }
  }

  function finishCard(markRepeated) {
    if (markRepeated) state.repeated += 1;
    state.index += 1;
    if (state.index >= entries.length) {
      renderSessionSummary(container, {
        title: "Well done!",
        subtitle: "Shadowing session",
        entries,
        correct: state.repeated,
        withoutHelp: state.repeated,
        total: entries.length,
        restartLabel: "Shadow again",
        onRestart: () => renderShadow(container),
      });
      refreshStats();
      return;
    }
    renderCard();
  }

  container.querySelector("#restart").addEventListener("click", () => {
    state.index = 0;
    state.repeated = 0;
    renderCard();
  });

  renderCard();
}
