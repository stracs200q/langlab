/* Shared word card used by the completion screen and the review lists.
   Each card can pronounce the word and the example sentence. */
import { esc, icon, imageTag } from "../ui.js?v=9";
import { speakWord, speakSentence } from "../speech.js";

export function wordCardHtml(entry, { showSentence = true } = {}) {
  return `<div class="word-card" data-index="${entry.index}">
    <button class="wc-audio" data-speak-word="${entry.index}" title="Hear ${esc(entry.word)}" aria-label="Hear ${esc(entry.word)}">${icon("speaker")}</button>
    ${imageTag(entry, "", entry.word)}
    <span class="wc-word">${esc(entry.word)}</span>
    ${showSentence
      ? `<button class="wc-sentence" data-speak-sentence="${entry.index}" title="Hear the example sentence">
           <span class="wc-sentence-text">${esc(entry.sentence)}</span>
           <span class="wc-audio-mini">${icon("speaker")}</span>
         </button>`
      : ""}
  </div>`;
}

/** Bind audio buttons inside any container holding word cards. */
export function bindWordCards(root, entries) {
  const byIndex = new Map(entries.map((e) => [e.index, e]));
  root.addEventListener("click", (event) => {
    const wordBtn = event.target.closest("[data-speak-word], [data-speak]");
    if (wordBtn) {
      event.preventDefault();
      const entry = byIndex.get(Number(wordBtn.dataset.speakWord || wordBtn.dataset.speak));
      if (entry) speakWord(entry);
      return;
    }
    const sentenceBtn = event.target.closest("[data-speak-sentence]");
    if (sentenceBtn) {
      event.preventDefault();
      const entry = byIndex.get(Number(sentenceBtn.dataset.speakSentence));
      if (entry) speakSentence(entry);
    }
  });
}
