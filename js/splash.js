export const SPLASH_SESSION_KEY = "hearth-splash-played";
export const SPLASH_TITLE = "THE HEARTH";
export const SPLASH_TOP = ["T", "H", "E"];
export const SPLASH_HERO = ["H", "E", "A", "R", "T", "H"];
export const SPLASH_LETTERS = [...SPLASH_TOP, ...SPLASH_HERO];
export const SPLASH_FULL_MS = 3200;
export const SPLASH_REDUCED_MS = 800;
export const SPLASH_SKIP_MS = 220;
export const SPLASH_BEAT_CLOSE_MS = 1300;
export const SPLASH_BEAT_SHELVE_MS = 1760;
export const SPLASH_BEAT_DOORS_MS = 2300;

export const SPLASH_GLYPH_PARTS = {
  T: [
    { role: "cross", orient: "h" },
    { role: "stem", orient: "v" },
  ],
  H: [
    { role: "pillar-left", orient: "v" },
    { role: "cross", orient: "h" },
    { role: "pillar-right", orient: "v" },
  ],
  E: [
    { role: "spine", orient: "v" },
    { role: "bar-top", orient: "h" },
    { role: "bar-mid", orient: "h" },
    { role: "bar-bottom", orient: "h" },
  ],
  A: [
    { role: "leg-left", orient: "lean-left" },
    { role: "cross", orient: "h" },
    { role: "leg-right", orient: "lean-right" },
  ],
  R: [
    { role: "spine", orient: "v" },
    { role: "bar-top", orient: "h" },
    { role: "loop-right", orient: "v" },
    { role: "bar-mid", orient: "h" },
    { role: "leg", orient: "lean-right" },
  ],
};

const SPINE_TONES = ["clay", "gold", "sage", "slate", "leather", "burgundy", "cream", "moss", "ink"];

export function splashTomes() {
  const tomes = [];
  for (const letter of SPLASH_LETTERS) {
    for (const part of SPLASH_GLYPH_PARTS[letter]) {
      tomes.push({ letter, ...part, index: tomes.length, tone: SPINE_TONES[tomes.length % SPINE_TONES.length] });
    }
  }
  return tomes;
}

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

function tomeMarkup(tome) {
  const delay = `${(tome.index % 8) * 36}ms`;
  const flutter = `${(tome.index % 10) * 22}ms`;
  return `<span class="splash-tome splash-tome-${tome.orient}" data-tome="${tome.index}" data-role="${tome.role}" data-orient="${tome.orient}" data-tone="${tome.tone}" style="--i:${tome.index};--float-delay:${delay};--flutter-delay:${flutter}">
    <i class="splash-tome-cover"></i>
    <i class="splash-tome-pages"></i>
    <i class="splash-tome-gilt"></i>
    <i class="splash-tome-leaf splash-tome-leaf-a"></i>
    <i class="splash-tome-leaf splash-tome-leaf-b"></i>
  </span>`;
}

function glyphMarkup(letter, glyphIndex, row, tomes) {
  const delay = `${glyphIndex * 70}ms`;
  return `<div class="splash-glyph splash-glyph-${row}" data-splash-letter="${letter}" data-row="${row}" style="--g:${glyphIndex};--float-delay:${delay}">
    ${tomes.map(tomeMarkup).join("")}
  </div>`;
}

function neighborMarkup(side) {
  const tones = side === "left"
    ? ["#4a3525", "#3d4a3a", "#6a5438", "#8b5a3c"]
    : ["#6a3a30", "#4a4030", "#2f3d48", "#5a4634"];
  return tones
    .map((color, i) => `<span class="splash-neighbor" style="--n:${i};--h:${58 + ((i * 7) % 18)}px;background:${color}"></span>`)
    .join("");
}

function slotMarkup(tome) {
  return `<span class="splash-slot" data-slot="${tome.index}" data-tone="${tome.tone}" style="--i:${tome.index}"></span>`;
}

function moteMarkup() {
  return Array.from({ length: 20 }, (_, i) => `<span class="splash-mote" style="--m:${i}"></span>`).join("");
}

function doorMarkup(side, tomes) {
  const top = side === "left" ? tomes.slice(0, 8) : tomes.slice(15, 22);
  const low = side === "left" ? tomes.slice(8, 15) : tomes.slice(22);
  return `<div class="splash-door splash-door-${side}">
    <div class="splash-case-crown"></div>
    <div class="splash-shelf-row">
      ${neighborMarkup(side)}
      ${top.map(slotMarkup).join("")}
    </div>
    <div class="splash-shelf-board"></div>
    <div class="splash-shelf-row splash-shelf-row-low">
      ${neighborMarkup(side === "left" ? "right" : "left")}
      ${low.map(slotMarkup).join("")}
    </div>
    <div class="splash-shelf-board"></div>
  </div>`;
}

export function splashMarkup() {
  const tomes = splashTomes();
  let cursor = 0;
  const take = (letter) => {
    const count = SPLASH_GLYPH_PARTS[letter].length;
    const slice = tomes.slice(cursor, cursor + count);
    cursor += count;
    return slice;
  };

  return `<div class="splash-vignette"></div>
    <div class="splash-glow"></div>
    <div class="splash-motes" aria-hidden="true">${moteMarkup()}</div>
    <div class="splash-stage">
      <div class="splash-books" role="img" aria-label="The Hearth">
        <div class="splash-row splash-row-top">
          ${SPLASH_TOP.map((letter, i) => glyphMarkup(letter, i, "top", take(letter))).join("")}
        </div>
        <div class="splash-row splash-row-hero">
          ${SPLASH_HERO.map((letter, i) => glyphMarkup(letter, i + 3, "hero", take(letter))).join("")}
        </div>
      </div>
      <p class="splash-sub">Amber's Library</p>
      <p class="splash-skip">Tap to skip</p>
    </div>
    <div class="splash-case" aria-hidden="true">
      ${doorMarkup("left", tomes)}
      ${doorMarkup("right", tomes)}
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
