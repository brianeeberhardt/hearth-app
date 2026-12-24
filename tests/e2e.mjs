import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const BASE = process.env.HEARTH_URL || "http://127.0.0.1:4173";
const IPHONE = { width: 390, height: 844 };

async function ensureServer() {
  try {
    const res = await fetch(BASE);
    if (res.ok) return null;
  } catch {
    /* start one */
  }
  const child = spawn("python3", ["-m", "http.server", "4173"], { stdio: "ignore" });
  for (let i = 0; i < 20; i++) {
    try {
      const res = await fetch(BASE);
      if (res.ok) return child;
    } catch {
      await delay(150);
    }
  }
  child.kill();
  throw new Error("Could not start local Hearth server");
}

function attachErrors(page, bag) {
  page.on("pageerror", (err) => bag.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") bag.push(msg.text());
  });
}

async function skipSplash(page) {
  await page.addInitScript(() => sessionStorage.setItem("hearth-splash-played", "1"));
}

async function assertNoOverflow(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (overflow) throw new Error("Horizontal overflow at iPhone width");
}

async function run() {
  const server = await ensureServer();
  const browser = await chromium.launch();
  const errors = [];
  let failed = 0;

  const check = async (name, fn) => {
    try {
      await fn();
      console.log("ok", name);
    } catch (err) {
      failed++;
      console.error("not ok", name, err.message || err);
    }
  };

  await check("splash renders THE HEARTH books, shelves, opens doors, skips, and replays", async () => {
    const context = await browser.newContext({ viewport: IPHONE, deviceScaleFactor: 2 });
    const page = await context.newPage();
    attachErrors(page, errors);
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#splash:not([hidden]) .splash-glyph", { timeout: 4000 });
    const letters = await page.$$eval("[data-splash-letter]", (els) => els.map((el) => el.dataset.splashLetter).join(""));
    if (letters !== "THEHEARTH") throw new Error("Expected THEHEARTH glyphs, got " + letters);
    const glyphCount = await page.locator("[data-splash-letter]").count();
    if (glyphCount !== 9) throw new Error("Expected 9 splash letter sculptures, got " + glyphCount);
    const tomeCount = await page.locator("[data-tome]").count();
    if (tomeCount < 29) throw new Error("Expected stacked sculpture books, got " + tomeCount);
    const printedLetters = await page.locator(".splash-letter").count();
    if (printedLetters !== 0) throw new Error("Splash still prints letters on pages");
    const topT = await page.$$eval(".splash-row-top [data-splash-letter='T'] [data-role]", (els) => els.map((el) => el.dataset.role).join(","));
    const heroT = await page.$$eval(".splash-row-hero [data-splash-letter='T'] [data-role]", (els) => els.map((el) => el.dataset.role).join(","));
    if (topT !== "cross,stem" || heroT !== "cross,stem") throw new Error("T is not sculpted from stacked books: " + topT + " / " + heroT);
    const heroH = await page.$$eval(".splash-row-hero [data-splash-letter='H'] [data-role]", (els) => els.map((el) => el.dataset.role).join("|"));
    if (heroH !== "pillar-left|cross|pillar-right|pillar-left|cross|pillar-right") {
      throw new Error("H is not sculpted from stacked books: " + heroH);
    }
    const sculptureBox = await page.locator(".splash-books").boundingBox();
    if (!sculptureBox) throw new Error("Book sculpture missing");
    if (sculptureBox.x < 0 || sculptureBox.x + sculptureBox.width > 390) {
      throw new Error("THE HEARTH sculpture clips at iPhone width");
    }
    await page.waitForTimeout(780);
    await page.screenshot({ path: "/opt/cursor/artifacts/splash_the_hearth_sculpture.png" });
    await page.waitForFunction(() => document.getElementById("splash")?.classList.contains("is-shelving"), null, { timeout: 2800 });
    await page.waitForTimeout(340);
    await page.screenshot({ path: "/opt/cursor/artifacts/splash_shelving.png" });
    await page.waitForFunction(() => document.getElementById("splash")?.classList.contains("is-opening"), null, { timeout: 2200 });
    await page.waitForTimeout(360);
    await page.screenshot({ path: "/opt/cursor/artifacts/splash_doors_open.png" });
    await page.waitForFunction(() => document.getElementById("splash")?.hidden, null, { timeout: 2800 });
    await page.waitForSelector("#home", { timeout: 2000 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    const hidden = await page.locator("#splash").evaluate((el) => el.hidden || getComputedStyle(el).display === "none");
    if (!hidden) throw new Error("Splash replayed on same-session reload");
    const skipPage = await context.newPage();
    attachErrors(skipPage, errors);
    await skipPage.goto(BASE, { waitUntil: "domcontentloaded" });
    await skipPage.evaluate(() => sessionStorage.removeItem("hearth-splash-played"));
    await skipPage.reload({ waitUntil: "domcontentloaded" });
    await skipPage.waitForSelector("#splash:not([hidden])", { timeout: 3000 });
    await skipPage.locator("#splash").click({ force: true });
    await skipPage.waitForFunction(() => document.getElementById("splash")?.hidden, null, { timeout: 1500 });
    await skipPage.close();
    await page.locator(".nav button[data-view=settings]").click();
    await page.getByRole("button", { name: "Replay Opening" }).click();
    await page.waitForSelector("#splash:not([hidden]) .splash-glyph", { timeout: 3000 });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.getElementById("splash")?.hidden, null, { timeout: 2000 });
    await assertNoOverflow(page);
    await context.close();
  });

  await check("core shelf, add, discover, loans, stats, Ada, and backup flows", async () => {
    const context = await browser.newContext({ viewport: IPHONE, deviceScaleFactor: 2 });
    const page = await context.newPage();
    attachErrors(page, errors);
    await skipSplash(page);
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Try the sample shelf" }).click();
    await page.waitForSelector(".book-card", { timeout: 4000 });
    await page.waitForTimeout(2200);
    await page.evaluate(() => document.querySelector(".grid")?.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: "/opt/cursor/artifacts/polished_main_shelf.png" });
    await assertNoOverflow(page);

    await page.locator("#addBtn").click();
    await page.getByRole("button", { name: "ISBN" }).click();
    await page.fill("#qi", "9780141439518");
    await page.getByRole("button", { name: "Look up" }).click();
    await page.waitForSelector("[data-hit]", { timeout: 12000 });
    await page.locator("[data-hit]").first().click();
    await page.waitForSelector("text=Shelved", { timeout: 6000 });
    await page.getByRole("button", { name: "Done" }).click();

    await page.locator(".book-card").first().click();
    await page.getByRole("button", { name: "Research Author" }).click();
    await page.waitForSelector(".work-card", { timeout: 15000 });
    await page.locator("#sheet [data-act=close]").click();

    await page.locator(".book-card").first().click();
    await page.getByRole("button", { name: "Books Like This" }).click();
    await page.waitForSelector("text=New discoveries", { timeout: 15000 });
    await page.locator("#sheet [data-act=close]").click();

    await page.locator(".nav button[data-view=people]").click();
    await page.fill("#newPerson", "Belle");
    await page.locator("[data-act=add-person]").click();
    await page.locator(".nav button[data-view=home]").click();
    await page.locator(".book-card").first().click();
    await page.selectOption("#loanPerson", { label: "Belle" });
    await page.locator("[data-act=checkout-out]").click();
    await page.locator(".nav button[data-view=loans]").click();
    await page.waitForSelector(".loan-card", { timeout: 4000 });
    await page.getByRole("button", { name: "Text reminder" }).click();
    await page.locator("#loans").getByRole("button", { name: "Mark returned" }).click();
    await page.locator("#sheet").getByRole("button", { name: "Mark returned" }).click();

    await page.locator(".nav button[data-view=stats]").click();
    await page.waitForSelector("text=reading goal");
    await page.locator(".nav button[data-view=home]").click();
    await page.fill("#adaInput", "unread by Clarke");
    await page.locator("[data-act=ask-ada]").click();
    await page.waitForSelector("#sheet.open", { timeout: 4000 });
    await page.locator("#sheet [data-act=close]").click();

    await page.locator(".nav button[data-view=settings]").click();
    const downloadPromise = page.waitForEvent("download", { timeout: 5000 }).catch(() => null);
    await page.getByRole("button", { name: "Export JSON backup" }).click();
    await downloadPromise;
    await assertNoOverflow(page);
    await context.close();
  });

  await check("series, bookstore check, location, quotes, and reread details", async () => {
    const context = await browser.newContext({ viewport: IPHONE, deviceScaleFactor: 2 });
    const page = await context.newPage();
    attachErrors(page, errors);
    await skipSplash(page);
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Try the sample shelf" }).click();
    await page.waitForSelector(".book-card", { timeout: 4000 });

    await page.locator("[data-filter=series]").click();
    await page.waitForSelector(".series-card", { timeout: 4000 });
    await page.locator(".series-card").scrollIntoViewIfNeeded();
    await page.screenshot({ path: "/opt/cursor/artifacts/series_view.png" });
    await assertNoOverflow(page);

    await page.locator("#checkBtn").click();
    await page.fill("#checkQuery", "9781635575637");
    await page.getByRole("button", { name: "Check this book" }).click();
    await page.waitForSelector(".check-banner", { timeout: 8000 });
    const banner = await page.locator(".check-banner").innerText();
    if (!/Already on your shelf/i.test(banner)) throw new Error("Bookstore check missed owned Piranesi: " + banner);
    await page.screenshot({ path: "/opt/cursor/artifacts/bookstore_check.png" });
    await page.locator("#sheet [data-act=close]").click();

    await page.locator("[data-filter=owned]").click();
    await page.locator(".book-card", { hasText: "Throne of Glass" }).click();
    await page.waitForSelector("text=Quotes & Notes", { timeout: 4000 });
    const detail = await page.locator("#sheetBody").innerText();
    if (!/Paperback/.test(detail)) throw new Error("Format missing on detail");
    if (!/Bedroom/.test(detail)) throw new Error("Location missing on detail");
    if (!/Read 2/.test(detail)) throw new Error("Re-read badge missing");
    if (!/heir of ash/.test(detail)) throw new Error("Quote missing");
    await page.locator("#sheetBody").evaluate((el) => {
      el.querySelector(".chips-line")?.scrollIntoView({ block: "start" });
    });
    await page.screenshot({ path: "/opt/cursor/artifacts/book_detail_quotes.png" });
    await assertNoOverflow(page);
    await context.close();
  });

  await browser.close();
  if (server) server.kill();

  const serious = errors.filter((e) => !/favicon|covers.openlibrary|Failed to load resource/i.test(e));
  if (serious.length) {
    console.error("console errors", serious);
    failed++;
  }
  if (failed) {
    console.error(failed + " e2e checks failed");
    process.exit(1);
  }
  console.log("all e2e checks passed");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
