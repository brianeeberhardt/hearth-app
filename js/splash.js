export const SPLASH_SESSION_KEY = "hearth-splash-played";
export const SPLASH_VIDEO_SRC = "./assets/hearth-splash.mp4";
export const SPLASH_POSTER_SRC = "./assets/hearth-splash-poster.jpg";
export const SPLASH_FULL_MS = 9500;
export const SPLASH_REDUCED_MS = 1500;
export const SPLASH_FALLBACK_MS = 2200;
export const SPLASH_FADE_MS = 650;
export const SPLASH_SKIP_MS = 280;
export const SPLASH_END_LEAD_S = 0.5;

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

export function splashMarkup({ reducedMotion = false } = {}) {
  if (reducedMotion) {
    return `<img class="splash-poster" src="${SPLASH_POSTER_SRC}" alt="The Hearth" />
      <button class="splash-skip" type="button">Skip</button>`;
  }
  return `<video class="splash-video" src="${SPLASH_VIDEO_SRC}" poster="${SPLASH_POSTER_SRC}" autoplay muted playsinline webkit-playsinline preload="auto"></video>
    <img class="splash-poster splash-poster-fallback" src="${SPLASH_POSTER_SRC}" alt="" hidden />
    <button class="splash-skip" type="button">Skip</button>`;
}

export function mountSplash(root = document, { reducedMotion = false } = {}) {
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
  el.innerHTML = splashMarkup({ reducedMotion });
  el.hidden = false;
  const video = el.querySelector(".splash-video");
  if (video) {
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
  }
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
  const el = mountSplash(root, { reducedMotion });
  el.dataset.mode = plan.mode;
  el.classList.add(plan.mode === "reduced" ? "is-reduced" : "is-playing");
  root.documentElement?.classList.add("splash-open");
  root.body?.classList.add("splash-open");

  return new Promise((resolve) => {
    let settled = false;
    const video = el.querySelector(".splash-video");
    const fallbackPoster = el.querySelector(".splash-poster-fallback");

    const finish = (skipped) => {
      if (settled) return;
      settled = true;
      markSplashPlayed(storage);
      if (video) {
        try {
          video.pause();
        } catch {
          /* ignore */
        }
      }
      el.classList.add("is-leaving");
      const fade = skipped ? SPLASH_SKIP_MS : SPLASH_FADE_MS;
      window.setTimeout(() => {
        el.hidden = true;
        el.classList.remove("is-playing", "is-reduced", "is-leaving", "is-fallback");
        root.documentElement?.classList.remove("splash-open");
        root.body?.classList.remove("splash-open");
        cleanup();
        resolve({ played: true, skipped, mode: plan.mode });
      }, fade);
    };

    const showPosterFallback = () => {
      if (settled) return;
      el.classList.add("is-fallback");
      if (video) video.hidden = true;
      if (fallbackPoster) fallbackPoster.hidden = false;
      window.clearTimeout(doneTimer);
      doneTimer = window.setTimeout(() => finish(false), SPLASH_FALLBACK_MS);
    };

    const onSkip = (event) => {
      if (event.type === "keydown" && event.key !== "Escape") return;
      event.preventDefault();
      finish(true);
    };

    const onEnded = () => finish(false);
    const onTimeUpdate = () => {
      if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
      if (video.currentTime >= video.duration - SPLASH_END_LEAD_S) finish(false);
    };
    const onError = () => showPosterFallback();

    const cleanup = () => {
      el.removeEventListener("click", onSkip);
      window.removeEventListener("keydown", onSkip);
      video?.removeEventListener("ended", onEnded);
      video?.removeEventListener("timeupdate", onTimeUpdate);
      video?.removeEventListener("error", onError);
      window.clearTimeout(doneTimer);
    };

    el.addEventListener("click", onSkip);
    window.addEventListener("keydown", onSkip);

    let doneTimer = window.setTimeout(() => finish(false), plan.durationMs);

    if (plan.mode === "full" && video) {
      video.addEventListener("ended", onEnded);
      video.addEventListener("timeupdate", onTimeUpdate);
      video.addEventListener("error", onError);
      const playAttempt = video.play?.();
      if (playAttempt && typeof playAttempt.then === "function") {
        playAttempt.catch(() => showPosterFallback());
      }
    }
  });
}
