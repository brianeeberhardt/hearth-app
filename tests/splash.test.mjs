import test from "node:test";
import assert from "node:assert/strict";
import {
  SPLASH_GLYPH_PARTS,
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

test("splash letters spell THE HEARTH across nine book-sculpture glyphs", () => {
  assert.deepEqual(SPLASH_TOP, ["T", "H", "E"]);
  assert.deepEqual(SPLASH_HERO, ["H", "E", "A", "R", "T", "H"]);
  assert.deepEqual(SPLASH_LETTERS, ["T", "H", "E", "H", "E", "A", "R", "T", "H"]);
  assert.equal(SPLASH_TITLE, "THE HEARTH");
  const html = splashMarkup();
  assert.equal((html.match(/data-splash-letter="/g) || []).length, 9);
  assert.match(html, /splash-door-left/);
  assert.match(html, /splash-door-right/);
});

test("each THE HEARTH letter is sculpted from stacked books, not printed page letters", () => {
  assert.deepEqual(
    SPLASH_GLYPH_PARTS.T.map((part) => part.role),
    ["cross", "stem"]
  );
  assert.deepEqual(
    SPLASH_GLYPH_PARTS.H.map((part) => part.role),
    ["pillar-left", "cross", "pillar-right"]
  );
  assert.deepEqual(
    SPLASH_GLYPH_PARTS.E.map((part) => part.role),
    ["spine", "bar-top", "bar-mid", "bar-bottom"]
  );
  assert.deepEqual(
    SPLASH_GLYPH_PARTS.A.map((part) => part.role),
    ["leg-left", "cross", "leg-right"]
  );
  assert.deepEqual(
    SPLASH_GLYPH_PARTS.R.map((part) => part.role),
    ["spine", "bar-top", "loop-right", "bar-mid", "leg"]
  );

  const html = splashMarkup();
  assert.equal((html.match(/class="splash-letter"/g) || []).length, 0);
  assert.doesNotMatch(html, /splash-leaf-right"><span class="splash-letter"/);

  const tomes = html.match(/data-tome="/g) || [];
  assert.ok(tomes.length >= 29, `Expected stacked sculpture books, got ${tomes.length}`);

  for (const letter of ["T", "H", "E", "A", "R"]) {
    const glyph = html.match(new RegExp(`data-splash-letter="${letter}"[\\s\\S]*?</div>\\s*</div>`));
    assert.ok(glyph, `Missing sculpture glyph for ${letter}`);
  }

  assert.match(html, /data-splash-letter="T"[\s\S]*data-role="cross"[\s\S]*data-role="stem"/);
  assert.match(html, /data-splash-letter="H"[\s\S]*data-role="pillar-left"[\s\S]*data-role="cross"[\s\S]*data-role="pillar-right"/);
  assert.match(html, /data-splash-letter="E"[\s\S]*data-role="spine"[\s\S]*data-role="bar-top"[\s\S]*data-role="bar-mid"[\s\S]*data-role="bar-bottom"/);
  assert.match(html, /data-splash-letter="A"[\s\S]*data-role="leg-left"[\s\S]*data-role="cross"[\s\S]*data-role="leg-right"/);
  assert.match(html, /data-splash-letter="R"[\s\S]*data-role="spine"[\s\S]*data-role="bar-top"[\s\S]*data-role="loop-right"[\s\S]*data-role="bar-mid"[\s\S]*data-role="leg"/);
  assert.match(html, /data-orient="h"/);
  assert.match(html, /data-orient="v"/);
  assert.match(html, /splash-tome-pages/);
  assert.match(html, /splash-tome-gilt/);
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
  assert.ok(full.durationMs >= 3000 && full.durationMs <= 3400);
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
