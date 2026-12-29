/* Reading game: sequential list of 100 short texts per language + level,
   with a teleprompter reader (auto-scroll, pause/resume, speed, restart).
   Local progress is stored per (language, level); missing levels show a safe guard. */
import { store } from "../store.js?v=12";
import { esc, icon } from "../ui.js?v=9";
import enA1 from "../data/reading/en-a1.js?v=2";
import enA2 from "../data/reading/en-a2.js?v=2";
import deA1 from "../data/reading/de-a1.js?v=2";
import deA2 from "../data/reading/de-a2.js?v=2";

const DATASETS = {
  en: { a1: enA1, a2: enA2 },
  de: { a1: deA1, a2: deA2 },
};

const STORAGE_PREFIX = "urlanglab.reading.v1";

function columnsFor(width) {
  if (width < 620) return 2;
  if (width < 900) return 3;
  return 4;
}
/* Speed multipliers: 0.5x, 1x and 1.5x of the baseline scroll speed (px per second). */
const BASE_SPEED = 42;
const SPEEDS = { slow: 0.5, normal: 1, fast: 1.5 };
const SPEED_ORDER = ["slow", "normal", "fast"];
const SPEED_LABELS = { slow: "Slow", normal: "Medium", fast: "Fast" };

const PLAY_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true" class="is-solid"><path d="M8.5 5.4v13.2L19.4 12z"/></svg>`;
const PAUSE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true" class="is-solid"><rect x="7" y="5.4" width="3.6" height="13.2" rx="1.3"/><rect x="13.4" y="5.4" width="3.6" height="13.2" rx="1.3"/></svg>`;
const SPEED_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.2 16a7.8 7.8 0 1 1 15.6 0"/><path d="m12 16 3.8-4.6"/><circle cx="12" cy="16" r="1.2"/></svg>`;

/* Split a text into short blocks of 1-2 sentences for comfortable reading. */
function formatText(raw) {
  const clean = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  /* Split after a terminal punctuation mark plus whitespace, so abbreviations
     like "a.m." never cut or drop words. */
  const sentences = clean.split(/(?<=[.!?\u2026])\s+/).filter(Boolean);
  const blocks = [];
  for (let i = 0; i < sentences.length; i += 2) {
    const chunk = sentences.slice(i, i + 2).join(" ").trim();
    if (chunk) blocks.push(chunk);
  }
  return blocks.length ? blocks : [clean];
}

export async function renderReading(container) {
  const lang = store.lang === "en" ? "en" : "de";
  const level = String(store.level || store.config?.level || "a1").toLowerCase();
  const texts = DATASETS[lang]?.[level];
  const base = store.base || `/${lang}`;
  const langName = store.config?.languageName || (lang === "en" ? "English" : "German");
  const levelLabel = level.toUpperCase();
  const gamesHref = `#${base}/games?level=${encodeURIComponent(level)}`;

  if (!Array.isArray(texts) || !texts.length) {
    container.innerHTML = `
      <div class="page reading-page">
        <div class="reading-wrap">
          <div class="eyebrow">Reading practice</div>
          <h1 class="reading-title">Reading</h1>
          <div class="empty-state">
            <b>Reading is not ready for ${esc(levelLabel)} yet</b>
            <p>Reading texts are available for ${esc(langName)} A1 and A2.</p>
            <div class="complete-actions">
              <a class="btn btn--primary" href="${esc(gamesHref)}">Back to games</a>
            </div>
          </div>
        </div>
      </div>`;
    return;
  }

  const total = texts.length;
  /* Each dataset entry is { title, text }; older plain strings still work. */
  const titleOf = (i) => (typeof texts[i] === "string" ? "" : String(texts[i]?.title ?? ""));
  const bodyOf = (i) => (typeof texts[i] === "string" ? texts[i] : String(texts[i]?.text ?? ""));
  const storageKey = `${STORAGE_PREFIX}.${lang}.${level}`;
  const state = { index: 0, done: new Set(), speed: "normal" };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (saved) {
      if (Number.isFinite(saved.index)) {
        state.index = Math.min(Math.max(0, Math.floor(saved.index)), total - 1);
      }
      if (Array.isArray(saved.done)) {
        saved.done.forEach((n) => {
          const i = Math.floor(Number(n));
          if (Number.isFinite(i) && i >= 0 && i < total) state.done.add(i);
        });
      } else if (saved.completed === true) {
        for (let i = 0; i < total; i += 1) state.done.add(i);
      }
    }
  } catch {
    /* start fresh when stored progress is unreadable */
  }

  let timer = 0;
  let pathCleanup = null;

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({
        index: state.index,
        done: [...state.done].sort((a, b) => a - b),
      }));
    } catch {
      /* progress is best effort */
    }
  }

  function stopLoop() {
    if (timer) clearInterval(timer);
    timer = 0;
  }

  function renderList() {
    stopLoop();
    pathCleanup?.();
    pathCleanup = null;
    const doneCount = state.done.size;
    const pct = Math.round((doneCount / total) * 100);
    const cols = columnsFor(window.innerWidth);
    container.innerHTML = `
      <div class="page reading-page">
        <div class="reading-wrap">
          <div class="eyebrow">Reading practice</div>
          <h1 class="reading-title">Reading</h1>
          <div class="reading-meta">
            <span class="reading-count" id="reading-list-progress">${doneCount} of ${total} read</span>
            <span class="reading-lang">${esc(langName)} · ${esc(levelLabel)}</span>
          </div>
          <div class="reading-progress" aria-hidden="true"><i style="width:${pct}%"></i></div>
          <div class="reading-path-wrap" id="reading-path-wrap">
            <svg class="reading-path" id="reading-path" aria-hidden="true"></svg>
            <div class="reading-grid" id="reading-grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">
              ${texts.map((_, i) => {
                const done = state.done.has(i);
                const unlocked = i === 0 || done || state.done.has(i - 1);
                const row = Math.floor(i / cols);
                const col = row % 2 === 1 ? cols - 1 - (i % cols) : i % cols;
                const stateLabel = done ? ", completed" : (unlocked ? "" : ", locked");
                const title = titleOf(i);
                return `<button class="reading-node${done ? " is-done" : ""}${unlocked ? "" : " is-locked"}" type="button"
                  style="grid-column:${col + 1};grid-row:${row + 1}" data-text="${i}"
                  ${unlocked ? "" : "disabled aria-disabled=\"true\""}
                  aria-label="${esc(title)}${stateLabel}">
                  <span class="reading-node-thumb">
                    <span class="reading-node-circle">${i + 1}</span>
                    ${done ? `<span class="reading-node-check" aria-hidden="true">&#10003;</span>` : ""}
                  </span>
                  <span class="reading-node-label">${esc(title)}</span>
                </button>`;
              }).join("")}
            </div>
          </div>
        </div>
      </div>`;

    const wrap = container.querySelector("#reading-path-wrap");
    const svg = container.querySelector("#reading-path");
    const grid = container.querySelector("#reading-grid");
    if (wrap && svg && grid) {
      const draw = () => {
        const box = wrap.getBoundingClientRect();
        if (!box.width) return;
        const nodes = [...grid.querySelectorAll(".reading-node-circle")].map((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height };
        });
        let markup = "";
        for (let i = 0; i < nodes.length - 1; i += 1) {
          const a = nodes[i];
          const b = nodes[i + 1];
          const bothDone = state.done.has(i) && state.done.has(i + 1);
          let seg = "";
          if (Math.abs(a.y - b.y) < 4) {
            const y = a.y + a.h / 2;
            const x1 = b.x > a.x ? a.x + a.w + 6 : a.x - 6;
            const x2 = b.x > a.x ? b.x - 6 : b.x + a.w + 6;
            seg = `M${x1},${y}L${x2},${y}`;
          } else {
            const x1 = a.x + a.w / 2;
            const y1 = a.y + a.h + 6;
            const x2 = b.x + b.w / 2;
            const y2 = b.y - 6;
            seg = `M${x1},${y1}L${x1},${y2}L${x2},${y2}`;
          }
          markup += `<path d="${seg}"${bothDone ? ' class="is-done"' : ""} />`;
        }
        svg.setAttribute("viewBox", `0 0 ${box.width} ${box.height}`);
        svg.innerHTML = markup;
      };
      const firstDraw = setTimeout(draw, 0);
      const lateDraw = setTimeout(draw, 140);
      const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => draw()) : null;
      observer?.observe(wrap);
      window.addEventListener("resize", draw);
      pathCleanup = () => {
        clearTimeout(firstDraw);
        clearTimeout(lateDraw);
        observer?.disconnect();
        window.removeEventListener("resize", draw);
      };
    }

    grid?.addEventListener("click", (event) => {
      const item = event.target.closest("[data-text]");
      if (!item || item.disabled) return;
      const i = Number(item.dataset.text);
      if (!Number.isFinite(i) || i < 0 || i >= total) return;
      /* Sequential lock: only Text 1 and texts unlocked by the previous completion open. */
      if (!(i === 0 || state.done.has(i) || state.done.has(i - 1))) return;
      state.index = i;
      save();
      renderReader();
    });
  }

  function renderReader() {
    stopLoop();
    let playing = false;
    let started = false;
    let lastTs = 0;

    const num = state.index + 1;
    container.innerHTML = `
      <div class="page reading-page">
        <div class="reading-wrap">
          <div class="eyebrow">Reading practice</div>
          <h1 class="reading-title">Reading</h1>
          <div class="reading-meta">
            <div class="reading-topbar-left">
              <button class="reading-back" id="reading-all" type="button">&larr; All texts</button>
            </div>
            <span class="reading-lang">${esc(langName)} · ${esc(levelLabel)}</span>
          </div>
          <div class="reading-progress" aria-hidden="true"><i id="reading-progress-fill" style="width:0%"></i></div>
          <div class="reading-stage" id="reading-stage">
            <div class="reading-scroll" id="reading-scroll">
              <div class="reading-sheet">
                <div class="reading-sheet-num">${esc(titleOf(state.index))}</div>
                <div class="reading-text">
                  ${formatText(bodyOf(state.index)).map((block) => `<p>${esc(block)}</p>`).join("")}
                </div>
              </div>
            </div>
            <span class="reading-paused" id="reading-paused" hidden>${PAUSE_SVG}Paused</span>
          </div>
          <div class="reading-controls">
            <button class="reading-ctl" id="reading-restart" type="button" aria-label="Restart" title="Restart">${icon("restart")}</button>
            <button class="reading-ctl reading-ctl--primary" id="reading-toggle" type="button" aria-label="Start reading" title="Start reading">${PLAY_SVG}</button>
            <button class="reading-ctl" id="reading-next" type="button" aria-label="${num === total ? "Finish" : "Continue"}" title="${num === total ? "Finish" : "Continue"}"${state.done.has(state.index) ? "" : " disabled"}>${icon("arrowRight")}</button>
            <button class="reading-speed-pill" id="reading-speed" type="button" data-speed="${state.speed}" aria-label="Reading speed: ${SPEED_LABELS[state.speed]}" title="Reading speed">
              <span class="reading-speed-icon" aria-hidden="true">${SPEED_ICON}</span>
              <span class="reading-speed-label" id="reading-speed-label">${SPEED_LABELS[state.speed]}</span>
            </button>
          </div>
        </div>
      </div>`;

    const stage = container.querySelector("#reading-stage");
    const scroller = container.querySelector("#reading-scroll");
    const toggleBtn = container.querySelector("#reading-toggle");
    const nextBtn = container.querySelector("#reading-next");
    const pausedBadge = container.querySelector("#reading-paused");
    const speedBtn = container.querySelector("#reading-speed");
    const speedLabel = container.querySelector("#reading-speed-label");
    const progressFill = container.querySelector("#reading-progress-fill");
    let scrollRemainder = 0;

    function setToggleLabel() {
      const label = playing ? "Pause" : (started ? "Resume" : "Start reading");
      toggleBtn.innerHTML = playing ? PAUSE_SVG : PLAY_SVG;
      toggleBtn.setAttribute("aria-label", label);
      toggleBtn.setAttribute("title", label);
      if (pausedBadge) pausedBadge.hidden = !(started && !playing);
    }

    function setSpeed(key) {
      if (!SPEEDS[key]) return;
      state.speed = key;
      if (speedBtn) {
        speedBtn.dataset.speed = key;
        speedBtn.setAttribute("aria-label", `Reading speed: ${SPEED_LABELS[key]}`);
      }
      if (speedLabel) speedLabel.textContent = SPEED_LABELS[key];
    }

    function markDone() {
      if (!state.done.has(state.index)) {
        state.done.add(state.index);
        save();
      }
      /* Completed text unlocks the next one and offers Continue. */
      nextBtn.disabled = false;
    }

    function scrollMax() {
      return scroller.scrollHeight - scroller.clientHeight;
    }

    /* Top bar tracks only the scroll progress of the current text: 0% to 100%. */
    function updateProgress() {
      const max = scrollMax();
      let ratio = max > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / max)) : 0;
      /* Subpixel scroll heights can stop just short of the end: show full at the bottom. */
      if (max > 0 && scroller.scrollTop >= max - 1) ratio = 1;
      if (progressFill) progressFill.style.width = `${(ratio * 100).toFixed(2)}%`;
    }

    function tick() {
      if (!playing) return;
      const now = performance.now();
      const dt = lastTs ? Math.min((now - lastTs) / 1000, 0.25) : 0;
      lastTs = now;
      /* Accumulate fractional pixels so 0.5x and 1.5x scroll exactly proportionally. */
      scrollRemainder += BASE_SPEED * SPEEDS[state.speed] * dt;
      if (scrollRemainder >= 1) {
        const step = Math.floor(scrollRemainder);
        scrollRemainder -= step;
        scroller.scrollTop += step;
      }
      if (scroller.scrollTop >= scrollMax() - 0.5) {
        scroller.scrollTop = scrollMax();
        updateProgress();
        playing = false;
        started = false;
        stopLoop();
        markDone();
        setToggleLabel();
        return;
      }
      updateProgress();
    }

    function play() {
      if (scroller.scrollTop >= scrollMax() - 0.5) {
        scroller.scrollTop = 0;
        scrollRemainder = 0;
        updateProgress();
      }
      playing = true;
      started = true;
      lastTs = 0;
      setToggleLabel();
      stopLoop();
      timer = setInterval(tick, 16);
    }

    function pause() {
      playing = false;
      stopLoop();
      setToggleLabel();
    }

    toggleBtn.addEventListener("click", () => {
      if (playing) pause();
      else play();
    });

    /* Tapping or clicking the reading text toggles pause and resume. */
    stage.addEventListener("click", () => {
      if (!started) return;
      if (playing) pause();
      else play();
    });

    container.querySelector("#reading-restart")?.addEventListener("click", () => {
      stopLoop();
      playing = false;
      started = false;
      scroller.scrollTop = 0;
      scrollRemainder = 0;
      updateProgress();
      setToggleLabel();
    });

    /* Keep the bar in sync if the text is scrolled by any other means. */
    scroller.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress);
    updateProgress();

    /* One pill cycles Slow (0.5x) -> Medium (1x) -> Fast (1.5x) -> Slow, live. */
    speedBtn?.addEventListener("click", () => {
      const next = SPEED_ORDER[(SPEED_ORDER.indexOf(state.speed) + 1) % SPEED_ORDER.length];
      setSpeed(next);
    });

    container.querySelector("#reading-all")?.addEventListener("click", () => {
      renderList();
    });

    nextBtn.addEventListener("click", () => {
      stopLoop();
      scrollRemainder = 0;
      markDone();
      if (state.index < total - 1) {
        state.index += 1;
        save();
        renderReader();
        return;
      }
      save();
      renderSummary();
    });
  }

  function renderSummary() {
    stopLoop();
    container.innerHTML = `
      <div class="page reading-page">
        <div class="reading-wrap reading-summary">
          <div class="eyebrow">Reading complete</div>
          <h1 class="reading-title">All ${total} texts read</h1>
          <p class="reading-summary-copy">You finished ${esc(langName)} ${esc(levelLabel)} reading texts, 1 to ${total}.</p>
          <div class="complete-actions">
            <button class="btn btn--primary" id="reading-replay" type="button">${icon("refresh")} Read again</button>
            <button class="btn" id="reading-all" type="button">All texts</button>
          </div>
        </div>
      </div>`;

    container.querySelector("#reading-replay")?.addEventListener("click", () => {
      state.index = 0;
      state.done.clear();
      save();
      renderReader();
    });

    container.querySelector("#reading-all")?.addEventListener("click", () => {
      renderList();
    });
  }

  renderList();
  return () => {
    stopLoop();
    pathCleanup?.();
    pathCleanup = null;
  };
}
