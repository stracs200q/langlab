/* Improve Your Vocabulary — browse every word as study cards. */
import { api } from "../api.js";
import { store, refreshStats, toggleMark } from "../store.js?v=11";
import { esc, icon, imageTag, toast } from "../ui.js?v=9";
import { speakWord, speakSentence } from "../speech.js";

export async function renderImprove(container, params) {
  const data = await api.entries({});
  const entries = data.entries;
  const startIndex = Math.min(Math.max(Number(params.i) || 1, 1), entries.length) - 1;
  let index = startIndex;
  let revealed = false;

  container.innerHTML = `
    <div class="play">
      <div class="play-top">
        <a class="circle-btn" href="#${store.base}/games" aria-label="Back">${icon("back")}</a>
        <div class="round-pill-wrap">
          <div class="round-pill">Improve Your Vocabulary · <b id="pos">${index + 1}</b> / <b>${entries.length}</b></div>
          <div class="pill-bar"><i id="bar" style="width:${Math.round(((index + 1) / entries.length) * 100)}%"></i></div>
        </div>
        <a class="ghost-btn" href="#${store.base}/marked">${icon("star")} Marked</a>
      </div>
      <div class="stage" id="stage"></div>
    </div>`;

  const stage = container.querySelector("#stage");
  const bar = container.querySelector("#bar");
  const pos = container.querySelector("#pos");

  function renderCard() {
    const entry = entries[index];
    revealed = false;
    stage.innerHTML = `
      <div class="study-card">
        ${imageTag(entry, "stage-img", entry.word)}
        <div class="stage-caption" style="margin-top:14px">Word ${entry.index} of ${entries.length} · ${esc(entry.imageQuery)}</div>
        <div id="word-slot" style="margin-top:6px">
          <div class="word-big word-big--neutral" style="filter:blur(9px);user-select:none">${esc(entry.word)}</div>
        </div>
        <div class="sentence-big" id="sentence-slot" style="font-size:1.1rem;color:var(--muted);filter:blur(6px);user-select:none">${esc(entry.sentence)}</div>
        <button class="chip" id="speak-sentence" style="margin-top:12px">${icon("speaker")} Hear the sentence</button>
        <div class="study-nav">
          <button class="btn" id="prev" ${index === 0 ? "disabled" : ""}>${icon("back")} Prev</button>
          <button class="btn btn--primary" id="reveal">Show word and sentence</button>
          <button class="btn" id="next">Next ${icon("arrowRight")}</button>
        </div>
        <div class="study-nav" style="justify-content:center;gap:14px">
          <button class="round-btn" id="speak" title="Hear the word">${icon("speaker")}</button>
          <button class="round-btn${store.markedIds.has(entry.index) ? " is-on" : ""}" id="star" title="Mark this word">${icon("star")}</button>
        </div>
      </div>`;
    pos.textContent = String(index + 1);
    bar.style.width = `${Math.round(((index + 1) / entries.length) * 100)}%`;

    const wordSlot = stage.querySelector("#word-slot");
    const sentenceSlot = stage.querySelector("#sentence-slot");
    const revealBtn = stage.querySelector("#reveal");

    revealBtn.addEventListener("click", () => {
      if (revealed) return;
      revealed = true;
      wordSlot.innerHTML = `<div class="word-big">${esc(entry.word)}</div>`;
      sentenceSlot.style.filter = "none";
      sentenceSlot.style.color = "var(--ink-2)";
      revealBtn.textContent = "Revealed";
      revealBtn.disabled = true;
    });

    stage.querySelector("#speak").addEventListener("click", () => {
      if (!speakWord(entry)) toast("Audio is unavailable for this word");
    });
    stage.querySelector("#speak-sentence").addEventListener("click", () => {
      if (!speakSentence(entry)) toast("Audio is unavailable for this sentence");
    });

    const starButton = stage.querySelector("#star");
    starButton.addEventListener("click", async () => {
      const on = await toggleMark(entry.index);
      starButton.classList.toggle("is-on", on);
      toast(on ? "Added to Marked words" : "Removed from Marked words");
    });

    stage.querySelector("#prev").addEventListener("click", () => go(-1));
    stage.querySelector("#next").addEventListener("click", () => go(1));
    refreshStats();
  }

  function go(delta) {
    const next = index + delta;
    if (next < 0 || next >= entries.length) return;
    index = next;
    renderCard();
  }

  const onKey = (event) => {
    if (event.target.matches("input, textarea")) return;
    if (event.key === "ArrowRight") go(1);
    if (event.key === "ArrowLeft") go(-1);
    if (event.key === " " || event.key === "Enter") {
      const btn = stage.querySelector("#reveal");
      if (btn && !btn.disabled) { event.preventDefault(); btn.click(); }
    }
  };
  document.addEventListener("keydown", onKey);

  renderCard();
  return () => document.removeEventListener("keydown", onKey);
}
