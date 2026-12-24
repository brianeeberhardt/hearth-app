export const SPLASH_SESSION_KEY = "hearth-splash-played";
export const SPLASH_LETTERS = ["H", "E", "A", "R", "T", "H"];
export const SPLASH_FULL_MS = 2900;
export const SPLASH_REDUCED_MS = 800;
export const SPLASH_SKIP_MS = 220;

const SPINE_TONES = ["burgundy", "gold", "sage", "slate", "espresso", "parchment"];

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

function bookMarkup(letter, index) {
  const delay = `${index * 70}ms`;
  const flutter = `${index * 80}ms`;
  return `<div class="splash-book" data-splash-letter="${letter}" data-tone="${SPINE_TONES[index]}" style="--i:${index};--float-delay:${delay};--flutter-delay:${flutter}">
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

function neighborMarkup() {
  return ["n1", "n2", "n3", "n4", "n5", "n6", "n7"]
    .map((id, i) => `<span class="splash-neighbor splash-neighbor-${id}" style="--n:${i}"></span>`)
    .join("");
}

function moteMarkup() {
  return Array.from({ length: 16 }, (_, i) => `<span class="splash-mote" style="--m:${i}"></span>`).join("");
}

export function splashMarkup() {
  return `<div class="splash-vignette"></div>
    <div class="splash-glow"></div>
    <div class="splash-motes" aria-hidden="true">${moteMarkup()}</div>
    <div class="splash-stage">
      <div class="splash-books" role="img" aria-label="Hearth">
        ${SPLASH_LETTERS.map(bookMarkup).join("")}
      </div>
      <p class="splash-sub">Amber's Library</p>
      <p class="splash-skip">Tap to skip</p>
    </div>
    <div class="splash-shelf" aria-hidden="true">
      <div class="splash-shelf-books">${neighborMarkup()}</div>
      <div class="splash-shelf-board"></div>
    </div>
    <div class="splash-crest" aria-hidden="true">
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
  el.setAttribute("aria-label", "Hearth opening");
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
      const fade = skipped ? SPLASH_SKIP_MS : 280;
      window.setTimeout(() => {
        el.hidden = true;
        el.classList.remove("is-playing", "is-reduced", "is-leaving", "is-closing", "is-shelving");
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
      window.clearTimeout(doneTimer);
    };

    el.addEventListener("click", onSkip);
    window.addEventListener("keydown", onSkip);

    let closeTimer = 0;
    let shelveTimer = 0;
    const doneTimer = window.setTimeout(() => finish(false), plan.durationMs);

    if (plan.mode === "full") {
      closeTimer = window.setTimeout(() => el.classList.add("is-closing"), 1100);
      shelveTimer = window.setTimeout(() => el.classList.add("is-shelving"), 1900);
    }
  });
}
