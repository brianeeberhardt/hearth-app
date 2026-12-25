import test from "node:test";
import assert from "node:assert/strict";
import {
  SPLASH_FALLBACK_MS,
  SPLASH_FADE_MS,
  SPLASH_FULL_MS,
  SPLASH_POSTER_SRC,
  SPLASH_REDUCED_MS,
  SPLASH_SESSION_KEY,
  SPLASH_VIDEO_SRC,
  markSplashPlayed,
  prefersReducedMotion,
  shouldPlaySplash,
  splashMarkup,
  splashPlan,
} from "../js/splash.js";

function memoryStorage(seed = {}) {
  const data = { ...seed };
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = String(value);
    },
    removeItem(key) {
      delete data[key];
    },
  };
}

test("splash markup uses the photorealistic video and poster assets", () => {
  const html = splashMarkup();
  assert.equal(SPLASH_VIDEO_SRC, "./assets/hearth-splash.mp4");
  assert.equal(SPLASH_POSTER_SRC, "./assets/hearth-splash-poster.jpg");
  assert.match(html, /<video[^>]*class="splash-video"/);
  assert.match(html, /src="\.\/assets\/hearth-splash\.mp4"/);
  assert.match(html, /poster="\.\/assets\/hearth-splash-poster\.jpg"/);
  assert.match(html, /autoplay/);
  assert.match(html, /muted/);
  assert.match(html, /playsinline/);
  assert.match(html, /webkit-playsinline/);
  assert.match(html, /preload="auto"/);
  assert.match(html, /class="splash-skip"/);
  assert.doesNotMatch(html, /splash-glyph|splash-tome|data-splash-letter/);
});

test("reduced motion markup shows the poster instead of the video", () => {
  const html = splashMarkup({ reducedMotion: true });
  assert.match(html, /class="splash-poster"/);
  assert.match(html, /src="\.\/assets\/hearth-splash-poster\.jpg"/);
  assert.doesNotMatch(html, /<video/);
});

test("cold launch plays the opening when the session has not seen it", () => {
  const storage = memoryStorage();
  assert.equal(shouldPlaySplash({ storage, force: false }), true);
});

test("same-session reload skips the opening after it has played", () => {
  const storage = memoryStorage();
  markSplashPlayed(storage);
  assert.equal(storage.getItem(SPLASH_SESSION_KEY), "1");
  assert.equal(shouldPlaySplash({ storage, force: false }), false);
});

test("replay forces the opening even after the session flag is set", () => {
  const storage = memoryStorage({ [SPLASH_SESSION_KEY]: "1" });
  assert.equal(shouldPlaySplash({ storage, force: true }), true);
});

test("full opening waits for the video while reduced motion uses a short poster hold", () => {
  const full = splashPlan({ reducedMotion: false });
  const reduced = splashPlan({ reducedMotion: true });
  assert.equal(full.mode, "full");
  assert.equal(full.durationMs, SPLASH_FULL_MS);
  assert.ok(full.durationMs >= 9000 && full.durationMs <= 10000);
  assert.equal(reduced.mode, "reduced");
  assert.equal(reduced.durationMs, SPLASH_REDUCED_MS);
  assert.equal(SPLASH_REDUCED_MS, 1500);
  assert.equal(SPLASH_FALLBACK_MS, 2200);
  assert.ok(SPLASH_FADE_MS >= 600 && SPLASH_FADE_MS <= 700);
});

test("prefers-reduced-motion is read from matchMedia when available", () => {
  assert.equal(
    prefersReducedMotion(() => ({ matches: true })),
    true
  );
  assert.equal(
    prefersReducedMotion(() => ({ matches: false })),
    false
  );
  assert.equal(prefersReducedMotion(null), false);
});
