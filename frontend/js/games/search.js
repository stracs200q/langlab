/* Word Search — find words hidden in a letter grid. */
import { api } from "../api.js";
import { esc, icon, imageTag, shuffle, toast } from "../ui.js?v=9";
import { renderSessionSummary } from "./summary.js";
import { refreshStats, store } from "../store.js?v=11";

const GRID = 10;
const LETTERS = () => (store.lang === "en"
  ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
  : "ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÜ");

function candidateWords(entries) {
  const out = [];
  const seen = new Set();
  for (const entry of entries) {
    const word = entry.word.trim();
    if (/\s|\/|,|\.|„|“|"/.test(word)) continue;
    if (!/^[\p{L}ÄÖÜäöüß-]+$/u.test(word)) continue;
    const upper = word.toUpperCase();
    if (upper.length < 3 || upper.length > 9) continue;
    if (seen.has(upper)) continue;
    seen.add(upper);
    out.push({ entry, display: word, grid: [...upper] });
    if (out.length >= 5) break;
  }
  return out;
}

function buildGrid(words) {
  const grid = Array.from({ length: GRID }, () => Array(GRID).fill(""));
  const placed = [];

  for (const item of words) {
    let ok = false;
    for (let attempt = 0; attempt < 400 && !ok; attempt += 1) {
      const horizontal = Math.random() < 0.5;
      const len = item.grid.length;
      const maxRow = horizontal ? GRID - 1 : GRID - len;
      const maxCol = horizontal ? GRID - len : GRID - 1;
      const row = Math.floor(Math.random() * (maxRow + 1));
      const col = Math.floor(Math.random() * (maxCol + 1));
      const cells = [];
      let fits = true;
      for (let i = 0; i < len; i += 1) {
        const r = row + (horizontal ? 0 : i);
        const c = col + (horizontal ? i : 0);
        const existing = grid[r][c];
        if (existing && existing !== item.grid[i]) { fits = false; break; }
        cells.push([r, c]);
      }
      if (!fits) continue;
      cells.forEach(([r, c], i) => { grid[r][c] = item.grid[i]; });
      placed.push({ ...item, cells });
      ok = true;
    }
  }

  for (let r = 0; r < GRID; r += 1) {
    for (let c = 0; c < GRID; c += 1) {
      if (!grid[r][c]) grid[r][c] = LETTERS()[Math.floor(Math.random() * LETTERS().length)];
    }
  }
  return { grid, placed };
}

export async function renderSearch(container) {
  const data = await api.random(40, "all");
  let words = candidateWords(data.entries);
  if (words.length < 3) {
    const more = await api.random(60, "all");
    words = candidateWords([...data.entries, ...more.entries]);
  }
  if (!words.length) {
    container.innerHTML = `<div class="page"><div class="empty-state"><b>No suitable words</b>
      <p>The dataset has no single-token words short enough for a grid.</p>
      <div class="complete-actions"><a class="btn btn--primary" href="#${store.base}/games">Back to games</a></div></div></div>`;
    return;
  }

  const { grid, placed } = buildGrid(words);
  const found = new Set();
  let startCell = null;
  let hovering = null;

  container.innerHTML = `
    <div class="page page--wide">
      <div class="rounds-top">
        <a class="circle-btn" href="#${store.base}/games" aria-label="Back">${icon("back")}</a>
        <span class="rounds-mode"><span aria-hidden="true">🔎</span> Word Search</span>
      </div>
      <div class="review-head">
        <div>
          <h1>Word Search</h1>
          <p>Press on the first letter, then on the last letter of a word. Rows, columns and full words only.</p>
        </div>
        <div class="chip-row">
          <span class="chip" id="found-count">0 / ${placed.length} found</span>
          <button class="chip" id="restart">${icon("restart")} New grid</button>
        </div>
      </div>

      <div class="search-wrap" style="margin-top:24px">
        <div class="search-grid" id="grid" style="grid-template-columns:repeat(${GRID},minmax(0,1fr))">
          ${grid.map((row, r) => row.map((ch, c) => `
            <button class="search-cell" data-r="${r}" data-c="${c}">${esc(ch)}</button>`).join("")).join("")}
        </div>
        <div>
          <div class="search-list">
            ${placed.map((p) => `
              <div class="search-item" data-word="${esc(p.display)}">
                ${imageTag(p.entry, "", p.display)}
                <span>${esc(p.display)}</span>
              </div>`).join("")}
          </div>
        </div>
      </div>
    </div>`;

  const gridEl = container.querySelector("#grid");
  const countEl = container.querySelector("#found-count");
  const cellAt = (r, c) => gridEl.querySelector(`[data-r="${r}"][data-c="${c}"]`);

  function clearSelection() {
    gridEl.querySelectorAll(".is-selected").forEach((el) => el.classList.remove("is-selected"));
  }

  function lineCells(a, b) {
    const cells = [];
    if (a.r === b.r) {
      const [from, to] = a.c <= b.c ? [a.c, b.c] : [b.c, a.c];
      for (let c = from; c <= to; c += 1) cells.push({ r: a.r, c });
    } else if (a.c === b.c) {
      const [from, to] = a.r <= b.r ? [a.r, b.r] : [b.r, a.r];
      for (let r = from; r <= to; r += 1) cells.push({ r, c: a.c });
    }
    return cells;
  }

  function validate(cells) {
    if (cells.length < 3) return;
    const text = cells.map(({ r, c }) => grid[r][c]).join("");
    const reversed = [...text].reverse().join("");
    const match = placed.find((p) => {
      const target = p.grid.join("");
      return !found.has(p.display) && (target === text || target === reversed);
    });
    if (!match) {
      clearSelection();
      return;
    }
    found.add(match.display);
    cells.forEach(({ r, c }) => {
      const el = cellAt(r, c);
      el?.classList.remove("is-selected");
      el?.classList.add("is-found");
    });
    const item = container.querySelector(`.search-item[data-word="${CSS.escape(match.display)}"]`);
    item?.classList.add("is-found");
    countEl.textContent = `${found.size} / ${placed.length} found`;
    if (found.size === placed.length) {
      toast("All words found!");
      setTimeout(() => {
        renderSessionSummary(container, {
          title: "Well done!",
          subtitle: "Word Search",
          entries: placed.map((p) => p.entry),
          correct: found.size,
          withoutHelp: found.size,
          total: placed.length,
          restartLabel: "New grid",
          onRestart: () => renderSearch(container),
        });
        refreshStats();
      }, 700);
    }
  }

  gridEl.addEventListener("pointerdown", (event) => {
    const cell = event.target.closest(".search-cell");
    if (!cell) return;
    clearSelection();
    startCell = { r: Number(cell.dataset.r), c: Number(cell.dataset.c) };
    cell.classList.add("is-selected");
    hovering = startCell;
  });

  gridEl.addEventListener("pointerover", (event) => {
    if (!startCell) return;
    const cell = event.target.closest(".search-cell");
    if (!cell) return;
    const point = { r: Number(cell.dataset.r), c: Number(cell.dataset.c) };
    if (point.r === startCell.r && point.c === startCell.c) return;
    clearSelection();
    lineCells(startCell, point).forEach(({ r, c }) => cellAt(r, c)?.classList.add("is-selected"));
    hovering = point;
  });

  const finishSelection = (event) => {
    if (!startCell) return;
    const cell = event.target.closest?.(".search-cell");
    const end = cell ? { r: Number(cell.dataset.r), c: Number(cell.dataset.c) } : hovering;
    if (end) validate(lineCells(startCell, end));
    startCell = null;
    hovering = null;
  };

  gridEl.addEventListener("pointerup", finishSelection);
  gridEl.addEventListener("pointerleave", () => {
    if (startCell) clearSelection();
  });

  container.querySelector("#restart").addEventListener("click", () => renderSearch(container));
}
