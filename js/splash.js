export const SPLASH_SESSION_KEY = "hearth-splash-played";
export const SPLASH_TITLE = "THE HEARTH";
export const SPLASH_TOP = ["T", "H", "E"];
export const SPLASH_HERO = ["H", "E", "A", "R", "T", "H"];
export const SPLASH_LETTERS = [...SPLASH_TOP, ...SPLASH_HERO];
export const SPLASH_FULL_MS = 3100;
export const SPLASH_REDUCED_MS = 800;
export const SPLASH_SKIP_MS = 220;
export const SPLASH_BEAT_CLOSE_MS = 1200;
export const SPLASH_BEAT_SHELVE_MS = 1580;
export const SPLASH_BEAT_DOORS_MS = 2200;

const SPINE_TONES = ["burgundy", "gold", "sage", "slate", "espresso", "parchment", "clay", "ink", "moss"];

export function prefersReducedMotion(matchMediaFn = globalThis.matchMedia) {
  if (typeof matchMediaFn !== "function") return false;
  try {
    return Boolean(matchMediaFn("(prefers-reduced-motion: reduce)")?.matches);
  } catch {
    return false;
  }
}

export function shouldPlaySplash({ storage, force = false } = {}) {
  if (force) return true;
  try {
    return storage?.getItem(SPLASH_SESSION_KEY) !== "1";
  } catch {
    return true;
  }
}

export function markSplashPlayed(storage) {
  try {
    storage?.setItem(SPLASH_SESSION_KEY, "1");
  } catch {
    /* private mode */
  }
}

export function splashPlan({ reducedMotion = false } = {}) {
  if (reducedMotion) return { mode: "reduced", durationMs: SPLASH_REDUCED_MS };
  return { mode: "full", durationMs: SPLASH_FULL_MS };
}

function bookMarkup(letter, index, row) {
  const delay = `${index * 55}ms`;
  const flutter = `${index * 48}ms`;
  return `<div class="splash-book splash-book-${row}" data-splash-letter="${letter}" data-row="${row}" data-tone="${SPINE_TONES[index]}" style="--i:${index};--float-delay:${delay};--flutter-delay:${flutter}">
    <div class="splash-volume">
      <div class="splash-board"></div>
      <div class="splash-spread">
        <div class="splash-leaf splash-leaf-left"><span class="splash-rule"></span></div>
        <div class="splash-gutter"></div>
        <div class="splash-leaf splash-leaf-right"><span class="splash-letter">${letter}</span></div>
      </div>
      <div class="splash-flutter splash-flutter-a"></div>
      <div class="splash-flutter splash-flutter-b"></div>
      <div class="splash-flutter splash-flutter-c"></div>
      <div class="splash-front"></div>
      <div class="splash-spine"><span>${letter}</span></div>
    </div>
  </div>`;
}

function neighborMarkup(side) {
  const tones = side === "left"
    ? ["#5a3228", "#3d4a3a", "#6a5438", "#4a3024", "#7a6244", "#3a4658"]
    : ["#6a3a30", "#4a4030", "#2f3d48", "#5a4634", "#3d4a3a", "#6a5438"];
  return tones
    .map((color, i) => `<span class="splash-neighbor" style="--n:${i};--h:${62 + ((i * 7) % 22)}px;background:${color}"></span>`)
    .join("");
}

function slotMarkup(letter, index) {
  return `<span class="splash-slot" data-slot-letter="${letter}" data-tone="${SPINE_TONES[index]}" style="--i:${index}"><i>${letter}</i></span>`;
}

function moteMarkup() {
  return Array.from({ length: 18 }, (_, i) => `<span class="splash-mote" style="--m:${i}"></span>`).join("");
}

function doorMarkup(side) {
  const slots = side === "left" ? SPLASH_LETTERS.slice(0, 5) : SPLASH_LETTERS.slice(5);
  const offset = side === "left" ? 0 : 5;
  return `<div class="splash-door splash-door-${side}">
    <div class="splash-case-crown"></div>
    <div class="splash-shelf-row">
      ${neighborMarkup(side)}
      ${slots.map((letter, i) => slotMarkup(letter, offset + i)).join("")}
    </div>
    <div class="splash-shelf-board"></div>
    <div class="splash-shelf-row splash-shelf-row-low">
      ${neighborMarkup(side === "left" ? "right" : "left")}
    </div>
    <div class="splash-shelf-board"></div>
  </div>`;
}

export function splashMarkup() {
  return `<div class="splash-vignette"></div>
    <div class="splash-glow"></div>
    <div class="splash-motes" aria-hidden="true">${moteMarkup()}</div>
    <div class="splash-stage">
      <div class="splash-books" role="img" aria-label="The Hearth">
        <div class="splash-row splash-row-top">
          ${SPLASH_TOP.map((letter, i) => bookMarkup(letter, i, "top")).join("")}
        </div>
        <div class="splash-row splash-row-hero">
          ${SPLASH_HERO.map((letter, i) => bookMarkup(letter, i + 3, "hero")).join("")}
        </div>
      </div>
      <p class="splash-sub">Amber's Library</p>
      <p class="splash-skip">Tap to skip</p>
    </div>
    <div class="splash-case" aria-hidden="true">
      ${doorMarkup("left")}
      ${doorMarkup("right")}
      <div class="splash-seam"></div>
    </div>
    <div class="splash-crest" aria-hidden="true">
      <p class="splash-crest-kicker">The</p>
      <p class="splash-crest-mark">Hearth</p>
      <p class="splash-sub">Amber's Library</p>
    </div>`;
}

export function mountSplash(root = document) {
  let el = root.getElementById("splash");
  if (!el) {
    el = root.createElement("div");
    el.id = "splash";
    root.body.prepend(el);
  }
  el.className = "splash";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "The Hearth opening");
  el.setAttribute("aria-modal", "true");
  el.innerHTML = splashMarkup();
  el.hidden = false;
  return el;
}

export function playSplash({
  root = document,
  storage = globalThis.sessionStorage,
  force = false,
  reducedMotion = prefersReducedMotion(),
} = {}) {
  if (!shouldPlaySplash({ storage, force })) {
    const existing = root.getElementById("splash");
    if (existing) existing.hidden = true;
    return Promise.resolve({ played: false, skipped: false, mode: "none" });
  }

  const plan = splashPlan({ reducedMotion });
  const el = mountSplash(root);
  el.dataset.mode = plan.mode;
  el.classList.add(plan.mode === "reduced" ? "is-reduced" : "is-playing");
  root.documentElement?.classList.add("splash-open");
  root.body?.classList.add("splash-open");

  return new Promise((resolve) => {
    let settled = false;
    const finish = (skipped) => {
      if (settled) return;
      settled = true;
      markSplashPlayed(storage);
      el.classList.add("is-leaving");
      const fade = skipped ? SPLASH_SKIP_MS : 240;
      window.setTimeout(() => {
        el.hidden = true;
        el.classList.remove("is-playing", "is-reduced", "is-leaving", "is-closing", "is-shelving", "is-opening");
        root.documentElement?.classList.remove("splash-open");
        root.body?.classList.remove("splash-open");
        cleanup();
        resolve({ played: true, skipped, mode: plan.mode });
      }, fade);
    };

    const onSkip = (event) => {
      if (event.type === "keydown" && event.key !== "Escape") return;
      event.preventDefault();
      finish(true);
    };

    const cleanup = () => {
      el.removeEventListener("click", onSkip);
      window.removeEventListener("keydown", onSkip);
      window.clearTimeout(closeTimer);
      window.clearTimeout(shelveTimer);
      window.clearTimeout(doorsTimer);
      window.clearTimeout(doneTimer);
    };

    el.addEventListener("click", onSkip);
    window.addEventListener("keydown", onSkip);

    let closeTimer = 0;
    let shelveTimer = 0;
    let doorsTimer = 0;
    const doneTimer = window.setTimeout(() => finish(false), plan.durationMs);

    if (plan.mode === "full") {
      closeTimer = window.setTimeout(() => el.classList.add("is-closing"), SPLASH_BEAT_CLOSE_MS);
      shelveTimer = window.setTimeout(() => el.classList.add("is-shelving"), SPLASH_BEAT_SHELVE_MS);
      doorsTimer = window.setTimeout(() => el.classList.add("is-opening"), SPLASH_BEAT_DOORS_MS);
    }
  });
}
