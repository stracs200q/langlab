/* Round chooser: serpentine path of rounds built from the active level's entries. */
import { api } from "../api.js";
import {
  store, ROUND_SIZES, effectiveRoundSize, isAdvancedLevel, savePrefs, refreshStats, syncMarks,
} from "../store.js?v=12";
import { esc, icon, toast } from "../ui.js?v=9";

function columnsFor(width) {
  if (width < 620) return 2;
  if (width < 900) return 3;
  return 4;
}

function starRow(count) {
  return `<span class="round-stars">${[0, 1, 2]
    .map((i) => icon("star", i < count ? "on" : ""))
    .join("")}</span>`;
}

export async function renderRounds(container) {
  /* A2 and above are fixed at 20 words per round; A1 keeps the chooser. */
  const showSizeChooser = !isAdvancedLevel(store.level);
  const size = effectiveRoundSize(store.level);
  const data = await api.rounds(size);
  const cols = columnsFor(window.innerWidth);

  container.innerHTML = `
    <div class="page page--wide">
      <div class="rounds-top">
        <span class="rounds-mode">Type Your Words</span>
      </div>
      <div class="rounds-title">
        <h1>Choose a round</h1>
      </div>
      <p class="lead" style="margin-top:2px">
        ${data.count} rounds × ${size} words · ${store.config?.totalEntries ?? data.fromLast ?? "—"} ${store.config?.languageName ?? ""} entries in original order.
      </p>
      <div class="section-head" style="margin-top:16px;align-items:center">
        ${showSizeChooser
          ? `<div class="chip-row" id="size-row">
               ${ROUND_SIZES.map((n) => `<button class="chip${n === size ? " is-active" : ""}" data-size="${n}">${n} per round</button>`).join("")}
             </div>`
          : ""}
        <div class="rounds-actions">
          <button class="rounds-reset" id="reset-rounds" type="button" data-reset-progress title="Reset progress" aria-label="Reset progress">${icon("refresh")}</button>
        </div>
      </div>

      <div class="rounds-wrap" id="rounds-wrap">
        <svg class="round-path" id="round-path" aria-hidden="true"></svg>
        <div class="rounds-grid" id="rounds-grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">
          ${data.rounds.map((r, i) => {
            const row = Math.floor(i / cols);
            const col = row % 2 === 1 ? cols - 1 - (i % cols) : i % cols;
            const done = r.completed;
            return `<a class="round-card${done ? " round-card--done" : ""}" href="#${store.base}/play?round=${r.round}&size=${size}&level=${store.level}"
              style="grid-column:${col + 1};grid-row:${row + 1}" data-round="${r.round}"
              aria-label="Round ${r.round}: ${esc(r.label)}${done ? ", completed" : ""}">
              ${starRow(r.stars)}
              <span class="round-thumb">
                <span class="round-emoji" aria-hidden="true">${r.emoji}</span>
              </span>
              <span class="round-name">Round ${r.round}</span>
              <span class="round-topic">${esc(r.label)}</span>
              <span class="round-score">${done ? `${r.score} / ${r.count}` : `${r.count} words`}</span>
            </a>`;
          }).join("")}
        </div>
      </div>
    </div>`;

  const wrap = container.querySelector("#rounds-wrap");
  const svg = container.querySelector("#round-path");
  const grid = container.querySelector("#rounds-grid");

  let drawAttempts = 0;
  const draw = () => {
    const box = wrap.getBoundingClientRect();
    if (!box.width && drawAttempts < 20) {
      drawAttempts += 1;
      setTimeout(draw, 60);
      return;
    }

    const thumbs = [...grid.querySelectorAll(".round-thumb")].map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height };
    });
    let d = "";
    for (let i = 0; i < thumbs.length - 1; i += 1) {
      const a = thumbs[i];
      const b = thumbs[i + 1];
      const sameRow = Math.abs(a.y - b.y) < 4;
      if (sameRow) {
        const y = a.y + a.h / 2;
        const x1 = b.x > a.x ? a.x + a.w + 6 : a.x - 6;
        const x2 = b.x > a.x ? b.x - 6 : b.x + b.w + 6;
        d += `M${x1},${y}L${x2},${y}`;
      } else {
        const x1 = a.x + a.w / 2;
        const y1 = a.y + a.h + 6;
        const x2 = b.x + b.w / 2;
        const y2 = b.y - 6;
        d += `M${x1},${y1}L${x1},${y2}L${x2},${y2}`;
      }
    }
    svg.setAttribute("viewBox", `0 0 ${box.width} ${box.height}`);
    svg.innerHTML = `<path d="${d}" />`;
  };

  requestAnimationFrame(draw);
  const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => draw()) : null;
  observer?.observe(wrap);
  const lateDraw = setTimeout(draw, 120);
  const onLoad = () => draw();
  window.addEventListener("load", onLoad);
  const onResize = () => requestAnimationFrame(draw);
  window.addEventListener("resize", onResize);

  container.querySelector("#size-row")?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-size]");
    if (!btn) return;
    const next = Number(btn.dataset.size);
    store.prefs.roundSize = next;
    savePrefs();
    try { await api.setRoundSize(next); } catch { /* ignore */ }
    toast(`Rounds now hold ${next} words`);
    renderRounds(container);
  });

  return () => {
    observer?.disconnect();
    clearTimeout(lateDraw);
    window.removeEventListener("load", onLoad);
    window.removeEventListener("resize", onResize);
  };
}
