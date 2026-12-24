import test from "node:test";
import assert from "node:assert/strict";
import {
  SPLASH_HERO,
  SPLASH_LETTERS,
  SPLASH_SESSION_KEY,
  SPLASH_TITLE,
  SPLASH_TOP,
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

test("splash letters spell THE HEARTH across nine books", () => {
  assert.deepEqual(SPLASH_TOP, ["T", "H", "E"]);
  assert.deepEqual(SPLASH_HERO, ["H", "E", "A", "R", "T", "H"]);
  assert.deepEqual(SPLASH_LETTERS, ["T", "H", "E", "H", "E", "A", "R", "T", "H"]);
  assert.equal(SPLASH_TITLE, "THE HEARTH");
  const html = splashMarkup();
  assert.equal((html.match(/data-splash-letter="/g) || []).length, 9);
  assert.match(html, /splash-door-left/);
  assert.match(html, /splash-door-right/);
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

test("reduced motion uses a short crest instead of the full flutter", () => {
  const full = splashPlan({ reducedMotion: false });
  const reduced = splashPlan({ reducedMotion: true });
  assert.equal(full.mode, "full");
  assert.ok(full.durationMs >= 2600 && full.durationMs <= 3200);
  assert.equal(reduced.mode, "reduced");
  assert.equal(reduced.durationMs, 800);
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
