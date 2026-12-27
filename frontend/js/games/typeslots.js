/* Per-character typing station used by the word and sentence steps.
   Renders a faint "ghost" of the target word, validates every character as it
   is typed, and only advances once the whole target is correct.

   Rules:
   - Spaces and slash/hyphen separators are skipped automatically, so the
     learner never has to type " ", "/" or "-".
   - A wrong keystroke is never written into the word: the expected character
     stays in place and flashes red for a moment.
   - The finished word stays green until the learner presses Continue/Enter. */
import { tick } from "../speech.js";

const normalize = (value) => String(value).normalize("NFC").toLowerCase();
const display = (char) => (char === " " ? "\u00A0" : char);

/** Characters the learner should never have to type. */
const SEPARATOR = /^[\s/\-–—\\]$/u;
/* Full-sentence typing also auto-skips punctuation, so dictation stays focused
   on the words and keeps the same per-character mechanics. */
const SENTENCE_SEPARATOR = /^[\s/\-–—\\.,!?;:()\[\]{}"'„“”…]$/u;

const BAD_FLASH_MS = 520;

export function createTypeStation({
  target,
  variant = "block",
  maskGhost = false,
  skipPunctuation = false,
  ariaLabel = "Type the word",
  onComplete = null,
  onWrong = null,
  onEnter = null,
  onKey = null,
  onProgress = null,
  onBackspace = null,
} = {}) {
  const separatorPattern = skipPunctuation ? SENTENCE_SEPARATOR : SEPARATOR;
  const isSeparator = (char) => char !== undefined && char !== null && separatorPattern.test(String(char));
  const chars = Array.from(String(target ?? ""));
  const typed = [];
  let index = 0;
  let badPos = -1;
  let badTimer = null;
  let shakeTimer = null;
  let solved = false;
  let mistakes = 0;
  let revealed = false;

  const root = document.createElement("div");
  root.className = `type-station type-station--${variant}`;

  const line = document.createElement("div");
  line.className = "type-line";
  line.setAttribute("role", "textbox");
  line.setAttribute("aria-label", ariaLabel);
  line.setAttribute("aria-live", "polite");

  const capture = document.createElement("input");
  capture.className = "type-capture";
  capture.type = "text";
  capture.autocomplete = "off";
  capture.autocorrect = "off";
  capture.autocapitalize = "off";
  capture.spellcheck = false;
  capture.setAttribute("aria-label", "Typing input");
  capture.setAttribute("tabindex", "0");

  root.append(line, capture);

  function render() {
    line.textContent = "";
    chars.forEach((char, i) => {
      const span = document.createElement("span");
      span.className = "type-char";

      const hiddenGlyph = maskGhost && !isSeparator(char);
      if (i < typed.length) {
        span.classList.add("is-ok");
        if (isSeparator(chars[i])) span.classList.add("is-skip");
        span.textContent = display(typed[i]);
      } else if (i === index) {
        // The expected glyph never changes: a wrong key only flashes it red.
        span.classList.add(badPos === i ? "is-bad" : "is-cursor");
        span.textContent = hiddenGlyph ? "\u2022" : display(char);
      } else {
        span.classList.add("is-ghost");
        span.textContent = hiddenGlyph ? "\u2022" : display(char);
      }

      if (char === " ") span.classList.add("is-space");
      span.dataset.pos = String(i);
      line.appendChild(span);
    });
    root.classList.toggle("is-solved", solved);
    root.classList.toggle("has-error", badPos >= 0);
    root.dataset.progress = `${typed.length}/${chars.length}`;
  }

  /** Move past any separator the learner does not have to type. */
  function skipSeparators() {
    let moved = false;
    while (index < chars.length && isSeparator(chars[index])) {
      typed.push(chars[index]);
      index += 1;
      moved = true;
    }
    return moved;
  }

  function clearBad() {
    if (badTimer) {
      clearTimeout(badTimer);
      badTimer = null;
    }
    badPos = -1;
  }

  function flashBad() {
    badPos = index;
    if (badTimer) clearTimeout(badTimer);
    badTimer = setTimeout(() => {
      badTimer = null;
      badPos = -1;
      if (!solved) render();
    }, BAD_FLASH_MS);

    if (shakeTimer) clearTimeout(shakeTimer);
    root.classList.add("is-shaking");
    shakeTimer = setTimeout(() => {
      shakeTimer = null;
      root.classList.remove("is-shaking");
    }, 320);
  }

  function finish() {
    if (solved) return;
    solved = true;
    clearBad();
    render();
    onComplete?.({ revealed });
  }

  function handleChar(raw) {
    if (solved) return;
    const text = String(raw ?? "");
    if (!text) return;

    onKey?.(text);

    for (const unit of Array.from(text)) {
      if (solved) break;
      // Spaces and "/" "-" separators are auto-skipped, so those keys (or a
      // pasted separator) are simply ignored rather than counted as errors.
      if (isSeparator(unit)) continue;

      const expected = chars[index];
      if (expected === undefined) break;

      if (normalize(unit) === normalize(expected)) {
        typed.push(expected);
        index += 1;
        clearBad();
        tick("ok");
        skipSeparators();
        render();
        onProgress?.({ typedLength: typed.length, total: chars.length });
        if (index >= chars.length) finish();
      } else {
        // Never write the wrong character into the word; flash the slot.
        mistakes += 1;
        tick("bad");
        flashBad();
        render();
        onWrong?.({ typed: unit, expected });
      }
    }
  }

  function backspace() {
    onBackspace?.();
    if (solved) return;
    clearBad();
    if (typed.length) {
      // Drop auto-skipped separators together with the character behind them.
      while (typed.length && isSeparator(typed[typed.length - 1])) typed.pop();
      typed.pop();
    }
    index = typed.length;
    skipSeparators();
    render();
  }

  const isWordChar = (char) => char !== undefined && !isSeparator(char) && /[\p{L}\p{N}]/u.test(char);

  /** Reveal and accept only the first letter of the word under the cursor. */
  function hintFirstLetter() {
    if (solved) return false;
    clearBad();
    let start = index;
    while (start > 0 && isWordChar(chars[start - 1])) start -= 1;
    // The first letter is already visible once the cursor is past it.
    if (index !== start || !isWordChar(chars[index])) {
      render();
      return false;
    }
    typed.push(chars[index]);
    index += 1;
    skipSeparators();
    render();
    onProgress?.({ typedLength: typed.length, total: chars.length });
    if (index >= chars.length) finish();
    return true;
  }

  function reveal() {
    if (solved) return;
    revealed = true;
    clearBad();
    typed.length = 0;
    chars.forEach((char) => typed.push(char));
    index = chars.length;
    render();
    finish();
  }

  function reset() {
    typed.length = 0;
    index = 0;
    clearBad();
    solved = false;
    revealed = false;
    mistakes = 0;
    skipSeparators();
    render();
  }

  function typeText(text) {
    handleChar(text);
  }

  capture.addEventListener("input", (event) => {
    const value = capture.value;
    capture.value = "";
    if (event.isComposing) return;
    typeText(value);
  });

  capture.addEventListener("keydown", (event) => {
    if (event.key === "Backspace") {
      event.preventDefault();
      backspace();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      onEnter?.();
      return;
    }
    if (event.key === " ") {
      // Spaces are automatic; swallow the key so the page cannot scroll.
      event.preventDefault();
      return;
    }
    // Everything else is handled by the input event.
  });

  root.addEventListener("pointerdown", (event) => {
    if (event.target === capture) return;
    event.preventDefault();
    capture.focus({ preventScroll: true });
  });

  const focus = () => {
    try {
      capture.focus({ preventScroll: true });
    } catch {
      /* ignore */
    }
  };

  const destroy = () => {
    if (badTimer) clearTimeout(badTimer);
    if (shakeTimer) clearTimeout(shakeTimer);
    badTimer = null;
    shakeTimer = null;
  };

  skipSeparators();
  render();

  return {
    el: root,
    target,
    focus,
    input: handleChar,
    backspace,
    reveal,
    reset,
    hintFirstLetter,
    destroy,
    get solved() { return solved; },
    get revealed() { return revealed; },
    get mistakes() { return mistakes; },
    get remaining() { return chars.length - typed.length; },
  };
}
