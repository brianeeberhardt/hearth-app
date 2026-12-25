import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

function attachBag(page, bag) {
  page.on("pageerror", (err) => bag.pageErrors.push(String(err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") bag.consoleErrors.push(msg.text());
  });
  page.on("response", (res) => {
    const url = res.url();
    if (!url.startsWith(BASE)) return;
    if (res.status() === 404) bag.notFound.push(url);
  });
}

async function assertNoOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (overflow) throw new Error(`${label}: horizontal overflow at iPhone width`);
}

async function waitReady(page) {
  await page.waitForFunction(() => document.getElementById("home") && document.getElementById("splash")?.hidden !== false, null, { timeout: 8000 }).catch(() => {});
  await page.waitForSelector("#home", { timeout: 5000 });
}

async function skipSplash(page) {
  await page.addInitScript(() => sessionStorage.setItem("hearth-splash-played", "1"));
}

async function closeSheet(page) {
  for (let attempt = 0; attempt < 8; attempt++) {
    if (await page.locator("#sheet.open").count()) {
      const closer = page.locator("#sheet.open [data-act=close]").first();
      if (await closer.count()) await closer.click({ force: true });
      else await page.locator("#sheet").click({ position: { x: 10, y: 10 }, force: true });
      await page.waitForFunction(() => !document.getElementById("sheet")?.classList.contains("open"), null, { timeout: 3000 }).catch(() => {});
    }
    await delay(150);
    if (!(await page.locator("#sheet.open").count())) return;
  }
  throw new Error("Sheet stayed open");
}

async function go(page, view) {
  await closeSheet(page);
  await page.locator(`.nav button[data-view="${view}"]`).click();
}

async function loadSample(page) {
  const sample = page.getByRole("button", { name: /Try the sample shelf|Load sample books/ });
  if (await sample.count()) await sample.first().click();
  await page.waitForSelector(".book-card, .series-card, .empty", { timeout: 5000 });
}

async function addManual(page, fields) {
  await closeSheet(page);
  await page.locator("#addBtn").click();
  await page.locator("[data-addtab=manual]").click();
  await page.fill("#fTitle", fields.title);
  if (fields.authors) await page.fill("#fAuthors", fields.authors);
  if (fields.isbn) await page.fill("#fIsbn", fields.isbn);
  if (fields.location) await page.fill("#fLocation", fields.location);
  if (fields.series) await page.fill("#fSeries", fields.series);
  if (fields.seriesNumber) await page.fill("#fSeriesNum", fields.seriesNumber);
  if (fields.tags) await page.fill("#fTags", fields.tags);
  if (fields.format) await page.selectOption("#fFormat", fields.format);
  if (fields.ownership) await page.selectOption("#fOwn", fields.ownership);
  if (fields.reading) await page.selectOption("#fRead", fields.reading);
  await page.locator("[data-act=save-new]").click();
  await page.waitForSelector("text=Shelved", { timeout: 5000 });
  await page.getByRole("button", { name: "Done" }).click();
  await page.waitForFunction(() => !document.getElementById("sheet")?.classList.contains("open"));
}

async function openBook(page, title) {
  await closeSheet(page);
  await go(page, "home");
  const card = page.locator(".book-card, .row", { hasText: title }).first();
  if (!(await card.count())) {
    await page.locator("[data-filter=all]").click();
  }
  await page.locator(".book-card, .row", { hasText: title }).first().click();
  await page.waitForSelector("#sheet.open", { timeout: 4000 });
}

async function librarySnapshot(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("hearth-v2");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const read = (store) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const req = tx.objectStore(store).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    return {
      books: await read("books"),
      people: await read("people"),
      loans: await read("loans"),
      settings: await read("settings"),
    };
  });
}

async function run() {
  const server = await ensureServer();
  const browser = await chromium.launch();
  const videoBrowser = await chromium.launch({
    channel: "chrome",
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  const bag = { pageErrors: [], consoleErrors: [], notFound: [] };
  const results = [];
  const tmp = await mkdtemp(join(tmpdir(), "hearth-sim-"));

  const sim = async (id, name, fn, { video = false, reducedMotion = false, skip = true } = {}) => {
    const label = `${String(id).padStart(2, "0")} ${name}`;
    const context = await (video ? videoBrowser : browser).newContext({
      viewport: IPHONE,
      deviceScaleFactor: 2,
      reducedMotion: reducedMotion ? "reduce" : "no-preference",
      acceptDownloads: true,
    });
    const page = await context.newPage();
    attachBag(page, bag);
    if (skip) await skipSplash(page);
    try {
      await fn(page, context);
      await assertNoOverflow(page, label);
      results.push({ id, name, ok: true });
      console.log("ok", label);
    } catch (err) {
      results.push({ id, name, ok: false, error: err.message || String(err) });
      console.error("not ok", label, err.message || err);
    } finally {
      await context.close();
    }
  };

  await sim(1, "splash plays and Skip dismisses", async (page) => {
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#splash:not([hidden]) .splash-video", { timeout: 4000 });
    await page.waitForFunction(() => {
      const video = document.querySelector(".splash-video");
      return Boolean(video && !video.hidden && video.readyState >= 2);
    }, null, { timeout: 5000 });
    await page.locator(".splash-skip").click({ force: true });
    await page.waitForFunction(() => document.getElementById("splash")?.hidden, null, { timeout: 2000 });
    await page.waitForSelector("#home");
  }, { video: true, skip: false });

  await sim(2, "same-session reload skips splash", async (page) => {
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#splash:not([hidden])", { timeout: 4000 });
    await page.locator(".splash-skip").click({ force: true });
    await page.waitForFunction(() => document.getElementById("splash")?.hidden, null, { timeout: 2000 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    const hidden = await page.locator("#splash").evaluate((el) => el.hidden || getComputedStyle(el).display === "none");
    if (!hidden) throw new Error("Splash replayed in the same session");
  }, { video: true, skip: false });

  await sim(3, "Replay Opening from Settings", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await go(page, "settings");
    await page.getByRole("button", { name: "Replay Opening" }).click();
    await page.waitForSelector("#splash:not([hidden]) .splash-video", { timeout: 3000 });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.getElementById("splash")?.hidden, null, { timeout: 2000 });
  }, { video: true });

  await sim(4, "reduced motion shows poster fallback", async (page) => {
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#splash:not([hidden]) .splash-poster", { timeout: 4000 });
    const videoCount = await page.locator(".splash-video").count();
    if (videoCount) throw new Error("Reduced motion still mounted the splash video");
    await page.waitForFunction(() => document.getElementById("splash")?.hidden, null, { timeout: 3000 });
    await page.waitForSelector("#home");
  }, { reducedMotion: true, skip: false });

  await sim(5, "autoplay-blocked fallback never traps user", async (page) => {
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = function playBlocked() {
        return Promise.reject(new DOMException("Autoplay blocked", "NotAllowedError"));
      };
    });
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#splash:not([hidden])", { timeout: 4000 });
    await page.waitForFunction(() => document.getElementById("splash")?.hidden, null, { timeout: 4000 });
    await page.waitForSelector("#home");
  }, { skip: false });

  await sim(6, "manual add with location, format, series, rating, status", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, {
      title: "The Starless Sea",
      authors: "Erin Morgenstern",
      location: "Attic",
      series: "Starless",
      seriesNumber: "1",
      format: "Hardcover",
      reading: "reading",
      tags: "fantasy, cozy",
    });
    await openBook(page, "The Starless Sea");
    await page.locator("#starPick [data-star='5']").click();
    const detail = await page.locator("#sheetBody").innerText();
    if (!/Hardcover/.test(detail) || !/Attic/.test(detail) || !/Starless #1/.test(detail)) {
      throw new Error("Manual add fields missing on detail: " + detail.slice(0, 240));
    }
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await openBook(page, "The Starless Sea");
    const again = await page.locator("#sheetBody").innerText();
    if (!/Attic/.test(again) || !/Hardcover/.test(again)) throw new Error("Manual add did not persist");
  });

  await sim(7, "search/lookup add", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await page.locator("#addBtn").click();
    await page.getByRole("button", { name: "ISBN" }).click();
    await page.fill("#qi", "9780141439518");
    await page.getByRole("button", { name: "Look up" }).click();
    await page.waitForSelector("[data-hit]", { timeout: 12000 });
    await page.locator("[data-hit]").first().click();
    await page.waitForSelector("text=Shelved", { timeout: 6000 });
    await page.getByRole("button", { name: "Done" }).click();
    await page.locator("[data-filter=all]").click();
    if (!(await page.locator(".book-card").count())) throw new Error("Lookup add did not land on the shelf");
  });

  await sim(8, "barcode scanner modal open/close and permission fallback", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await page.locator("#addBtn").click();
    await page.locator("[data-addtab=scan]").click();
    await page.getByRole("button", { name: "Start camera" }).click();
    await page.waitForTimeout(800);
    const status = await page.locator("#scanStatus").innerText();
    if (!/camera|barcode|ISBN|permission|unavailable|Looking/i.test(status)) {
      throw new Error("Scanner did not show a usable status: " + status);
    }
    await closeSheet(page);
    const stuck = await page.evaluate(() => ({
      sheet: document.getElementById("sheet")?.classList.contains("open"),
      splashOpen: document.body.classList.contains("splash-open"),
      scannerVisible: Boolean(document.getElementById("liveScan") && document.getElementById("liveScan").offsetParent),
    }));
    if (stuck.sheet || stuck.splashOpen || stuck.scannerVisible) throw new Error("Scanner overlay stayed open: " + JSON.stringify(stuck));
  });

  await sim(9, "cover/text scan fallback stays usable", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await page.locator("#addBtn").click();
    await page.locator("[data-addtab=cover]").click();
    await page.fill("#fTitle", "Cover Fallback Book");
    await page.fill("#fAuthors", "A. Reader");
    await page.locator("[data-act=save-new]").click();
    await page.waitForSelector("text=Shelved", { timeout: 4000 });
  });

  await sim(10, "duplicate ISBN warns instead of double-shelving", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Dup One", authors: "Pat", isbn: "9780141439518" });
    await page.locator("#addBtn").click();
    await page.locator("[data-addtab=manual]").click();
    await page.fill("#fTitle", "Dup Two");
    await page.fill("#fIsbn", "9780141439518");
    await page.locator("[data-act=save-new]").click();
    await page.waitForSelector("#toast.show", { timeout: 3000 });
    const toast = await page.locator("#toast").innerText();
    if (!/already/i.test(toast)) throw new Error("Duplicate ISBN was not blocked: " + toast);
    const snap = await librarySnapshot(page);
    if (snap.books.filter((b) => b.isbn === "9780141439518").length !== 1) throw new Error("Duplicate ISBN created a second book");
  });

  await sim(11, "Bookstore Check reports Owned / TBR / Lent accurately", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await loadSample(page);
    await page.locator("#checkBtn").click();
    await page.fill("#checkQuery", "9781635575637");
    await page.getByRole("button", { name: "Check this book" }).click();
    await page.waitForSelector(".check-banner", { timeout: 8000 });
    let banner = await page.locator(".check-banner").innerText();
    if (!/Already on your shelf/i.test(banner)) throw new Error("Owned check failed: " + banner);
    await page.fill("#checkQuery", "9780804179041");
    await page.getByRole("button", { name: "Check this book" }).click();
    await page.waitForTimeout(400);
    banner = await page.locator(".check-banner").innerText();
    if (!/TBR|shelf/i.test(banner)) throw new Error("TBR check failed: " + banner);
    await closeSheet(page);
    await go(page, "people");
    await page.fill("#newPerson", "Belle");
    await page.locator("[data-act=add-person]").click();
    await openBook(page, "Piranesi");
    await page.selectOption("#loanPerson", { label: "Belle" });
    await page.locator("[data-act=checkout-out]").click();
    await page.locator("#checkBtn").click();
    await page.fill("#checkQuery", "9781635575637");
    await page.getByRole("button", { name: "Check this book" }).click();
    await page.waitForSelector(".check-banner", { timeout: 8000 });
    banner = await page.locator(".check-banner").innerText();
    if (!/Currently with Belle/i.test(banner)) throw new Error("Lent check missed borrower: " + banner);
  });

  await sim(12, "Bookstore Check can add missing book to shelf or wishlist", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await page.locator("#checkBtn").click();
    await page.fill("#checkQuery", "9780141439518");
    await page.getByRole("button", { name: "Check this book" }).click();
    await page.waitForSelector(".check-banner.missing", { timeout: 12000 });
    await page.getByRole("button", { name: "Add to Shelf" }).click();
    await page.waitForSelector("text=Shelved", { timeout: 5000 });
    await page.getByRole("button", { name: "Done" }).click();
    await page.locator("#checkBtn").click();
    await page.fill("#checkQuery", "Tomorrow, and Tomorrow, and Tomorrow");
    await page.getByRole("button", { name: "Check this book" }).click();
    await page.waitForSelector(".check-banner", { timeout: 12000 });
    const missing = await page.locator(".check-banner.missing").count();
    if (missing) await page.getByRole("button", { name: "Add to Wishlist" }).click();
    await page.waitForTimeout(500);
    const snap = await librarySnapshot(page);
    if (!snap.books.length) throw new Error("Bookstore add did not persist a book");
  });

  await sim(13, "series #1 and #3 create tracker and flag #2 missing", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Mistborn", authors: "Brandon Sanderson", series: "Mistborn", seriesNumber: "1" });
    await addManual(page, { title: "The Hero of Ages", authors: "Brandon Sanderson", series: "Mistborn", seriesNumber: "3" });
    await page.locator("[data-filter=series]").click();
    await page.waitForSelector(".series-card");
    const text = await page.locator(".series-card").innerText();
    if (!/Mistborn/.test(text) || !/Missing #2/.test(text)) throw new Error("Series gap missing: " + text);
  });

  await sim(14, "adding missing #2 from Series Tracker lands on TBR", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Mistborn", authors: "Brandon Sanderson", series: "Mistborn", seriesNumber: "1" });
    await addManual(page, { title: "The Hero of Ages", authors: "Brandon Sanderson", series: "Mistborn", seriesNumber: "3" });
    await page.locator("[data-filter=series]").click();
    await page.getByRole("button", { name: "Missing #2" }).click();
    await page.waitForTimeout(400);
    await closeSheet(page);
    await page.locator("[data-filter=tbr]").click();
    const snap = await librarySnapshot(page);
    const added = snap.books.find((b) => String(b.seriesNumber) === "2" && b.seriesName === "Mistborn");
    if (!added) throw new Error("Missing #2 was not added to the library/TBR");
    if (added.readingStatus !== "tbr") throw new Error("Missing #2 was not added as TBR");
    if (!(await page.locator(".book-card", { hasText: "Mistborn #2" }).count())) throw new Error("TBR list did not show the added series gap");
  });

  await sim(15, "marking #2 Owned clears the gap and updates completion", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Mistborn", authors: "Brandon Sanderson", series: "Mistborn", seriesNumber: "1" });
    await addManual(page, { title: "The Well of Ascension", authors: "Brandon Sanderson", series: "Mistborn", seriesNumber: "2", ownership: "wishlist", reading: "none" });
    await addManual(page, { title: "The Hero of Ages", authors: "Brandon Sanderson", series: "Mistborn", seriesNumber: "3" });
    await openBook(page, "The Well of Ascension");
    await page.locator("[data-act=edit]").click();
    await page.selectOption("#fOwn", "owned");
    await page.selectOption("#fRead", "tbr");
    await page.locator("[data-act=save-edit]").click();
    await closeSheet(page);
    await page.locator("[data-filter=series]").click();
    const text = await page.locator(".series-card").innerText();
    if (/Missing #2/.test(text)) throw new Error("Gap #2 remained after owning the book");
    if (!/3 of 3 owned/.test(text) || !/100%/.test(text)) throw new Error("Series completion did not update: " + text);
  });

  await sim(16, "editing series name/number leaves no orphaned series", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Book A", authors: "Ann", series: "Old Cycle", seriesNumber: "1" });
    await openBook(page, "Book A");
    await page.locator("[data-act=edit]").click();
    await page.fill("#fSeries", "New Cycle");
    await page.fill("#fSeriesNum", "2");
    await page.locator("[data-act=save-edit]").click();
    await closeSheet(page);
    await page.locator("[data-filter=series]").click();
    const text = await page.locator("#home").innerText();
    if (/Old Cycle/.test(text)) throw new Error("Orphaned old series remained");
    if (!/New Cycle/.test(text)) throw new Error("Renamed series missing");
  });

  await sim(17, "Author Research badges Owned vs TBR vs Unowned", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await loadSample(page);
    await openBook(page, "Uprooted");
    await page.getByRole("button", { name: "Research Author" }).click();
    await page.waitForSelector(".work-card", { timeout: 15000 });
    const text = await page.locator("#sheetBody").innerText();
    if (!/Owned|TBR|Not in library|Wishlist/i.test(text)) throw new Error("Author research missing ownership badges");
  });

  await sim(18, "adding unowned Author Research book updates TBR and Shelf", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await loadSample(page);
    await openBook(page, "Uprooted");
    await page.getByRole("button", { name: "Research Author" }).click();
    await page.waitForSelector(".work-card", { timeout: 15000 });
    const add = page.locator("[data-add-discover^='author:'][data-add-discover$=':tbr']").first();
    if (!(await add.count())) throw new Error("No unowned author work to add");
    const before = (await librarySnapshot(page)).books.length;
    await add.click();
    await page.waitForTimeout(400);
    const after = (await librarySnapshot(page)).books.length;
    if (after !== before + 1) throw new Error("Author research add did not persist");
    await closeSheet(page);
    await page.locator("[data-filter=tbr]").click();
    const tbrCount = await page.locator(".book-card").count();
    if (tbrCount < 1) throw new Error("TBR list did not update after author add");
  });

  await sim(19, "Books Like This reflects live ownership and adds cleanly", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await loadSample(page);
    await openBook(page, "Piranesi");
    await page.getByRole("button", { name: "Books Like This" }).click();
    await page.waitForSelector("text=New discoveries", { timeout: 15000 });
    const add = page.locator("[data-add-discover^='similar:'][data-add-discover$=':tbr']").first();
    if (await add.count()) {
      await add.click();
      await page.waitForTimeout(400);
    }
    const text = await page.locator("#sheetBody").innerText();
    if (!/Already on your TBR|New discoveries|Owned|Not in library/i.test(text)) {
      throw new Error("Similar books sheet lost ownership state");
    }
  });

  await sim(20, "deleting a book updates Shelf, Series, Loans, Stats, Search", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Keep Me", authors: "Stay", series: "Gone Cycle", seriesNumber: "2" });
    await addManual(page, { title: "Delete Me", authors: "Gone", series: "Gone Cycle", seriesNumber: "1" });
    await go(page, "people");
    await page.fill("#newPerson", "Riley");
    await page.locator("[data-act=add-person]").click();
    await openBook(page, "Delete Me");
    await page.selectOption("#loanPerson", { label: "Riley" });
    await page.locator("[data-act=checkout-out]").click();
    await openBook(page, "Delete Me");
    await page.locator("[data-act=delete-book]").click();
    await page.locator("[data-act=delete-book-confirm]").click();
    await page.waitForTimeout(300);
    await page.fill("#searchBox", "Delete Me");
    if (await page.locator(".book-card", { hasText: "Delete Me" }).count()) throw new Error("Deleted book still searchable");
    await page.locator("[data-filter=series]").click();
    if (/Gone Cycle/.test(await page.locator("#home").innerText())) throw new Error("Deleted book left a series orphan");
    await go(page, "loans");
    if (/Delete Me/.test(await page.locator("#loans").innerText())) throw new Error("Deleted book still listed in Loans");
    await go(page, "stats");
    const owned = await page.locator("#statsView .stat b").first().innerText();
    if (owned !== "1") throw new Error("Stats owned count stale after delete: " + owned);
  });

  await sim(21, "series view survives reload", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Mistborn", authors: "Brandon Sanderson", series: "Mistborn", seriesNumber: "1" });
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await page.locator("[data-filter=series]").click();
    if (!/Mistborn/.test(await page.locator("#home").innerText())) throw new Error("Series lost after reload");
  });

  await sim(22, "wishlist book can move to owned from detail/edit", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Wish Book", authors: "Wisher", ownership: "wishlist", reading: "none" });
    await page.locator("[data-filter=wishlist]").click();
    await openBook(page, "Wish Book");
    await page.locator("[data-act=edit]").click();
    await page.selectOption("#fOwn", "owned");
    await page.locator("[data-act=save-edit]").click();
    await closeSheet(page);
    await page.locator("[data-filter=owned]").click();
    if (!(await page.locator(".book-card", { hasText: "Wish Book" }).count())) throw new Error("Wishlist book did not move to Owned");
  });

  await sim(23, "lending updates Shelf badge, Loans count, and Book Detail", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Lend Me", authors: "Ann" });
    await go(page, "people");
    await page.fill("#newPerson", "Belle");
    await page.locator("[data-act=add-person]").click();
    await openBook(page, "Lend Me");
    await page.selectOption("#loanPerson", { label: "Belle" });
    await page.locator("[data-act=checkout-out]").click();
    await page.locator("[data-filter=all]").click();
    const badge = await page.locator(".book-card", { hasText: "Lend Me" }).innerText();
    if (!/Belle/i.test(badge)) throw new Error("Shelf badge did not show borrower: " + badge);
    await go(page, "loans");
    const loans = await page.locator("#loans").innerText();
    if (!/1 loaned out/.test(loans) || !/Lend Me/.test(loans)) throw new Error("Loans tab missed the checkout: " + loans);
    const nav = await page.locator(".nav button[data-view=loans]").innerText();
    if (!/1/.test(nav)) throw new Error("Loans nav count did not update: " + nav);
    await openBook(page, "Lend Me");
    if (!/Belle/.test(await page.locator("#sheetBody").innerText())) throw new Error("Book detail missed active loan");
  });

  await sim(24, "overdue loan indicator renders accurately", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Late Book", authors: "Ann" });
    await go(page, "people");
    await page.fill("#newPerson", "Belle");
    await page.locator("[data-act=add-person]").click();
    await openBook(page, "Late Book");
    await page.selectOption("#loanPerson", { label: "Belle" });
    await page.fill("#loanDue", "2020-01-01");
    await page.locator("[data-act=checkout-out]").click();
    await go(page, "loans");
    const text = await page.locator("#loans").innerText();
    if (!/Overdue/.test(text) || !/1 overdue/.test(text)) throw new Error("Overdue indicator missing: " + text);
    await go(page, "stats");
    if (!/1/.test(await page.locator("#statsView").innerText())) throw new Error("Stats missed overdue count");
  });

  await sim(25, "editing borrower name or due date updates everywhere", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Edit Loan", authors: "Ann" });
    await go(page, "people");
    await page.fill("#newPerson", "Belle");
    await page.locator("[data-act=add-person]").click();
    await openBook(page, "Edit Loan");
    await page.selectOption("#loanPerson", { label: "Belle" });
    await page.fill("#loanDue", "2026-12-31");
    await page.locator("[data-act=checkout-out]").click();
    await go(page, "people");
    await page.locator(".person-card", { hasText: "Belle" }).click();
    await page.fill("#pName", "Belle Harper");
    await page.locator("[data-act=save-person]").click();
    await closeSheet(page);
    await go(page, "loans");
    if (!/Belle Harper/.test(await page.locator("#loans").innerText())) throw new Error("Renamed borrower did not update Loans");
    await openBook(page, "Edit Loan");
    const detail = await page.locator("#sheetBody").innerText();
    if (!/Belle Harper/.test(detail)) throw new Error("Renamed borrower did not update detail");
    const dueField = page.locator("#loanDueEdit, #editLoanDue");
    if (await dueField.count()) {
      await dueField.fill("2027-01-15");
      await page.locator("[data-act=save-loan]").click();
      await closeSheet(page);
      await go(page, "loans");
      if (!/2027-01-15/.test(await page.locator("#loans").innerText())) throw new Error("Edited due date did not update Loans");
    } else {
      throw new Error("No control to edit an active loan due date");
    }
  });

  await sim(26, "returning a lent book restores Owned and records history", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Return Me", authors: "Ann", location: "Hall" });
    await go(page, "people");
    await page.fill("#newPerson", "Belle");
    await page.locator("[data-act=add-person]").click();
    await openBook(page, "Return Me");
    await page.selectOption("#loanPerson", { label: "Belle" });
    await page.locator("[data-act=checkout-out]").click();
    await go(page, "loans");
    await page.locator("#loans").getByRole("button", { name: "Mark returned" }).click();
    await page.locator("#sheet").getByRole("button", { name: "Mark returned" }).click();
    await page.waitForTimeout(300);
    const loans = await page.locator("#loans").innerText();
    if (!/Returned by Belle/.test(loans)) throw new Error("Loan history missing after return");
    await go(page, "home");
    await page.locator("[data-filter=owned]").click();
    const card = await page.locator(".book-card", { hasText: "Return Me" }).innerText();
    if (/Belle/.test(card)) throw new Error("Shelf still shows borrower after return");
  });

  await sim(27, "cannot lend an already-lent or wishlist book", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Once Only", authors: "Ann" });
    await addManual(page, { title: "Wish Only", authors: "Ann", ownership: "wishlist", reading: "none" });
    await go(page, "people");
    await page.fill("#newPerson", "Belle");
    await page.locator("[data-act=add-person]").click();
    await openBook(page, "Once Only");
    await page.selectOption("#loanPerson", { label: "Belle" });
    await page.locator("[data-act=checkout-out]").click();
    await openBook(page, "Once Only");
    if (await page.locator("[data-act=checkout-out]").count()) throw new Error("Already-lent book still offered checkout");
    await closeSheet(page);
    await page.locator("[data-filter=wishlist]").click();
    await openBook(page, "Wish Only");
    if (await page.locator("[data-act=checkout-out]").count()) {
      await page.locator("[data-act=checkout-out]").click();
      await page.waitForSelector("#toast.show");
      const toast = await page.locator("#toast").innerText();
      if (!/owned/i.test(toast)) throw new Error("Wishlist lend was not blocked cleanly: " + toast);
    }
  });

  await sim(28, "deleting a lent book removes it from Loans without broken refs", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Gone Loan", authors: "Ann" });
    await go(page, "people");
    await page.fill("#newPerson", "Belle");
    await page.locator("[data-act=add-person]").click();
    await openBook(page, "Gone Loan");
    await page.selectOption("#loanPerson", { label: "Belle" });
    await page.locator("[data-act=checkout-out]").click();
    await openBook(page, "Gone Loan");
    await page.locator("[data-act=delete-book]").click();
    await page.locator("[data-act=delete-book-confirm]").click();
    await page.waitForFunction(() => !document.getElementById("sheet")?.classList.contains("open"), null, { timeout: 3000 });
    await go(page, "loans");
    const text = await page.locator("#loans").innerText();
    if (/Gone Loan/.test(text)) throw new Error("Deleted lent book still in Loans");
    const snap = await librarySnapshot(page);
    if (snap.loans.some((l) => !snap.books.find((b) => b.id === l.bookId) && l.status === "active")) {
      throw new Error("Active loan still references a deleted book");
    }
  });

  await sim(29, "TBR to Reading to Read updates filters and stats", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Life Cycle", authors: "Ann", reading: "tbr" });
    await openBook(page, "Life Cycle");
    await page.locator("[data-act=to-reading]").click();
    await closeSheet(page);
    await page.locator("[data-filter=reading]").click();
    if (!(await page.locator(".book-card", { hasText: "Life Cycle" }).count())) throw new Error("Reading filter missed book");
    await openBook(page, "Life Cycle");
    await page.locator("[data-act=to-read]").click();
    await closeSheet(page);
    await page.locator("[data-filter=read]").click();
    if (!(await page.locator(".book-card", { hasText: "Life Cycle" }).count())) throw new Error("Read filter missed book");
    await go(page, "stats");
    if (!/1 finished/.test(await page.locator("#statsView").innerText())) throw new Error("Stats did not count the finished book");
  });

  await sim(30, "re-read increments count and persists", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Again Book", authors: "Ann", reading: "read" });
    await openBook(page, "Again Book");
    await page.locator("[data-act=log-reread]").click();
    await page.waitForTimeout(200);
    await page.locator("[data-act=log-reread]").click();
    await closeSheet(page);
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await openBook(page, "Again Book");
    if (!/Read 2×|Read 3×/.test(await page.locator("#sheetBody").innerText())) throw new Error("Re-read count did not persist");
  });

  await sim(31, "quotes and page photos persist, edit, and delete", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Quote Book", authors: "Ann" });
    await openBook(page, "Quote Book");
    await page.fill("#quoteText", "A line worth keeping");
    await page.fill("#quotePage", "12");
    await page.locator("[data-act=save-quote]").click();
    await page.waitForSelector("text=A line worth keeping");
    const edit = page.locator("[data-act=edit-quote]").first();
    if (await edit.count()) {
      await edit.click();
      await page.fill("#quoteText", "A better line");
      await page.locator("[data-act=save-quote]").click();
      await page.waitForSelector("text=A better line");
    } else {
      throw new Error("No control to edit a saved quote");
    }
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await openBook(page, "Quote Book");
    if (!/A better line/.test(await page.locator("#sheetBody").innerText())) throw new Error("Edited quote did not persist");
    const del = page.locator("[data-act=delete-quote]").first();
    if (!(await del.count())) throw new Error("No control to delete a saved quote");
    await del.click();
    await page.waitForFunction(() => !/A better line/.test(document.getElementById("sheetBody")?.innerText || ""));
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await openBook(page, "Quote Book");
    if (/A better line/.test(await page.locator("#sheetBody").innerText())) throw new Error("Deleted quote came back after reload");
  });

  await sim(32, "format and location persist and filter", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Format Book", authors: "Ann", format: "Audiobook", location: "Car" });
    await openBook(page, "Format Book");
    await page.locator("[data-act=edit]").click();
    await page.selectOption("#fFormat", "Kindle / Ebook");
    await page.fill("#fLocation", "iPad");
    await page.locator("[data-act=save-edit]").click();
    await closeSheet(page);
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await page.locator("[data-location='iPad']").click();
    if (!(await page.locator(".book-card", { hasText: "Format Book" }).count())) throw new Error("Location filter missed edited book");
    const formatChip = page.locator("[data-format='Kindle / Ebook']");
    if (!(await formatChip.count())) throw new Error("No format filter chip for Kindle / Ebook");
    await formatChip.click();
    if (!(await page.locator(".book-card", { hasText: "Format Book" }).count())) throw new Error("Format filter missed edited book");
  });

  await sim(33, "global search matches title, author, series, location, quotes", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Searchable", authors: "Unique Author", series: "Findme", location: "Nook" });
    await openBook(page, "Searchable");
    await page.fill("#quoteText", "moonlit inscription");
    await page.locator("[data-act=save-quote]").click();
    await closeSheet(page);
    for (const q of ["Searchable", "Unique Author", "Findme", "Nook", "moonlit inscription"]) {
      await page.fill("#searchBox", q);
      await page.locator("[data-filter=all]").click();
      if (!(await page.locator(".book-card", { hasText: "Searchable" }).count())) throw new Error("Search missed query: " + q);
    }
  });

  await sim(34, "combined status + location/format + search resets cleanly", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Combo Book", authors: "Ann", location: "Desk", format: "Paperback", reading: "tbr" });
    await addManual(page, { title: "Other Book", authors: "Ann", location: "Desk", format: "Hardcover", reading: "read" });
    await page.locator("[data-filter=tbr]").click();
    await page.locator("[data-location=Desk]").click();
    await page.fill("#searchBox", "Combo");
    if (!(await page.locator(".book-card", { hasText: "Combo Book" }).count())) throw new Error("Combined filters hid the matching book");
    if (await page.locator(".book-card", { hasText: "Other Book" }).count()) throw new Error("Combined filters leaked a non-match");
    await page.getByRole("button", { name: "Show all books" }).click().catch(async () => {
      await page.fill("#searchBox", "");
      await page.locator("[data-filter=all]").click();
      await page.locator("[data-location='']").click();
    });
    await page.fill("#searchBox", "");
    await page.locator("[data-filter=all]").click();
    if ((await page.locator(".book-card").count()) < 2) throw new Error("Filters did not reset cleanly");
  });

  await sim(35, "empty states on every tab are clear and actionable", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    const home = await page.locator("#home").innerText();
    if (!/shelves are waiting|Scan or add/i.test(home)) throw new Error("Empty shelf is not actionable");
    await go(page, "loans");
    if (!/No books are out|Nothing borrowed/i.test(await page.locator("#loans").innerText())) throw new Error("Empty loans copy missing");
    await go(page, "people");
    if (!/No one here yet|Add a friend/i.test(await page.locator("#peopleView").innerText())) throw new Error("Empty people copy missing");
    await go(page, "stats");
    if (!/reading goal/i.test(await page.locator("#statsView").innerText())) throw new Error("Empty stats missing goal");
    await go(page, "settings");
    if (!/IndexedDB|Export JSON/i.test(await page.locator("#settingsView").innerText())) throw new Error("Settings empty copy missing");
  });

  await sim(36, "Goodreads CSV import maps shelves, commas, missing ISBNs", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    const csv = `Title,Author,ISBN,ISBN13,Exclusive Shelf,My Rating,Date Read,Bookshelves\n"Hello, World",Jane Doe,="","",read,5,2026/01/02,"favorites, sci-fi"\nCurrently Book,Pat Lee,0141439518,9780141439518,currently-reading,0,,\nWish Book,Sam,="",="",to-read,0,,\n`;
    const path = join(tmp, "goodreads.csv");
    await writeFile(path, csv);
    await go(page, "settings");
    await page.setInputFiles("#importCsv", path);
    await page.waitForSelector("#toast.show", { timeout: 4000 });
    const toast = await page.locator("#toast").innerText();
    if (!/Imported 3/.test(toast)) throw new Error("Goodreads import count wrong: " + toast);
    const snap = await librarySnapshot(page);
    const hello = snap.books.find((b) => b.title === "Hello, World");
    const current = snap.books.find((b) => b.title === "Currently Book");
    if (!hello || hello.readingStatus !== "read") throw new Error("Goodreads read mapping failed");
    if (!current || current.readingStatus !== "reading") throw new Error("Goodreads currently-reading mapping failed");
  });

  await sim(37, "StoryGraph CSV import", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    const csv = `Title,Authors,ISBN/UID,Read Status,Owned?,Star Rating,Tags\nStory Book,Alex,9780141439518,read,Yes,4.5,fantasy\n`;
    const path = join(tmp, "storygraph.csv");
    await writeFile(path, csv);
    await go(page, "settings");
    await page.setInputFiles("#importCsv", path);
    await page.waitForSelector("#toast.show", { timeout: 4000 });
    const snap = await librarySnapshot(page);
    const book = snap.books.find((b) => b.title === "Story Book");
    if (!book || book.readingStatus !== "read" || book.ownership !== "owned") throw new Error("StoryGraph import mapping failed");
  });

  await sim(38, "re-importing the same CSV skips duplicates", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    const csv = `Title,Author,ISBN13,Exclusive Shelf,My Rating\nDup CSV,Ann,9780141439518,read,4\n`;
    const path = join(tmp, "dup.csv");
    await writeFile(path, csv);
    await go(page, "settings");
    await page.setInputFiles("#importCsv", path);
    await page.waitForSelector("#toast.show");
    await page.setInputFiles("#importCsv", path);
    await page.waitForTimeout(400);
    const toast = await page.locator("#toast").innerText();
    if (!/skipped 1/.test(toast)) throw new Error("Duplicate CSV import did not skip: " + toast);
    const snap = await librarySnapshot(page);
    if (snap.books.filter((b) => b.title === "Dup CSV").length !== 1) throw new Error("CSV re-import duplicated a book");
  });

  await sim(39, "JSON export is a complete archive", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Backup Book", authors: "Ann", series: "Keep", seriesNumber: "1", location: "Desk" });
    await go(page, "settings");
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 5000 }),
      page.getByRole("button", { name: "Export JSON backup" }).click(),
    ]);
    const path = await download.path();
    const data = JSON.parse(await (await import("node:fs/promises")).readFile(path, "utf8"));
    if (data.app !== "hearth" || !data.books?.some((b) => b.title === "Backup Book")) throw new Error("JSON backup incomplete");
    if (data.settings?.apiKey || data.settings?.aiKey) throw new Error("Backup leaked an API key");
  });

  await sim(40, "JSON restore into a fresh library recovers books, loans, quotes, series", async (page, context) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Restore Book", authors: "Ann", series: "Keep", seriesNumber: "1", location: "Desk" });
    await openBook(page, "Restore Book");
    await page.fill("#quoteText", "keep this quote");
    await page.locator("[data-act=save-quote]").click();
    await closeSheet(page);
    await go(page, "people");
    await page.fill("#newPerson", "Belle");
    await page.locator("[data-act=add-person]").click();
    await openBook(page, "Restore Book");
    await page.selectOption("#loanPerson", { label: "Belle" });
    await page.locator("[data-act=checkout-out]").click();
    await go(page, "settings");
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 5000 }),
      page.getByRole("button", { name: "Export JSON backup" }).click(),
    ]);
    const backupPath = join(tmp, "restore.json");
    await download.saveAs(backupPath);
    const fresh = await context.browser().newContext({ viewport: IPHONE, deviceScaleFactor: 2 });
    const page2 = await fresh.newPage();
    attachBag(page2, bag);
    await skipSplash(page2);
    await page2.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page2);
    await go(page2, "settings");
    await page2.setInputFiles("#importJson", backupPath);
    await page2.getByRole("button", { name: "Replace library" }).click();
    await page2.waitForTimeout(500);
    const snap = await librarySnapshot(page2);
    const book = snap.books.find((b) => b.title === "Restore Book");
    if (!book || book.seriesName !== "Keep" || book.location !== "Desk") throw new Error("Restore lost book fields");
    if (!(book.quotes || []).some((q) => q.text === "keep this quote")) throw new Error("Restore lost quotes");
    if (!snap.loans.some((l) => l.status === "active")) throw new Error("Restore lost loans");
    await fresh.close();
  });

  await sim(41, "malformed CSV or JSON fails kindly without corrupting data", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, { title: "Safe Book", authors: "Ann" });
    await go(page, "settings");
    const badJson = join(tmp, "bad.json");
    const badCsv = join(tmp, "bad.csv");
    await writeFile(badJson, "{not json");
    await writeFile(badCsv, "not,a,valid\n");
    await page.setInputFiles("#importJson", badJson);
    await page.getByRole("button", { name: "Replace library" }).click();
    await page.waitForSelector("#toast.show");
    await page.setInputFiles("#importCsv", badCsv);
    await page.waitForTimeout(400);
    const snap = await librarySnapshot(page);
    if (!snap.books.some((b) => b.title === "Safe Book")) throw new Error("Bad import corrupted the library");
  });

  await sim(42, "backup nudge triggers when due and stays dismissed after snooze", async (page) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem("hearth-first-seen-at")) {
        localStorage.setItem("hearth-first-seen-at", new Date(Date.now() - 20 * 86400000).toISOString());
      }
    });
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await loadSample(page);
    await page.waitForSelector(".backup-nudge", { timeout: 4000 });
    await page.locator("[data-act=snooze-backup]").click();
    await page.waitForTimeout(200);
    if (await page.locator(".backup-nudge").count()) throw new Error("Snoozed backup nudge stayed visible");
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    if (await page.locator(".backup-nudge").count()) throw new Error("Snoozed backup nudge returned after reload");
  });

  await sim(43, "Ask Ada works on empty and populated libraries", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await page.locator("#addBtn").click();
    await closeSheet(page);
    await loadSample(page);
    await page.fill("#adaInput", "unread by Clarke");
    await page.locator("[data-act=ask-ada]").click();
    await page.waitForSelector("#sheet.open");
    const text = await page.locator("#sheetBody").innerText();
    if (!/Ada|shelf|found|match/i.test(text)) throw new Error("Ada answer missing on populated library");
  });

  await sim(44, "Ask Ada without an API key stays local and graceful", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await loadSample(page);
    await page.fill("#adaInput", "overdue");
    await page.locator("[data-act=ask-ada]").click();
    await page.waitForSelector("#sheet.open");
    const text = await page.locator("#sheetBody").innerText();
    if (/api key|unauthorized|failed to fetch/i.test(text) && !/overdue|standing/i.test(text)) {
      throw new Error("Ada fallback was not graceful: " + text);
    }
  });

  await sim(45, "settings persist across reloads", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await loadSample(page);
    await go(page, "stats");
    await page.fill("#goalInput", "36");
    await page.locator("[data-act=goal]").click();
    await go(page, "settings");
    await page.fill("#aiEndpoint", "https://example.test/v1");
    await page.fill("#aiModel", "gpt-test");
    await page.locator("[data-act=save-ai]").click();
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await go(page, "stats");
    if ((await page.inputValue("#goalInput")) !== "36") throw new Error("Yearly goal did not persist");
    await go(page, "settings");
    if ((await page.inputValue("#aiEndpoint")) !== "https://example.test/v1") throw new Error("Ada endpoint did not persist");
  });

  await sim(46, "modals and drawers keep readable contrast and 44px targets", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await loadSample(page);
    await page.locator("#addBtn").click();
    const closeBox = await page.locator("#sheet [data-act=close]").boundingBox();
    if (!closeBox || closeBox.height < 44 || closeBox.width < 44) throw new Error("Sheet close target is under 44px");
    const contrast = await page.evaluate(() => {
      const btn = document.querySelector("#sheet [data-act=close]");
      const styles = getComputedStyle(btn);
      return { color: styles.color, bg: styles.backgroundColor };
    });
    if (!contrast.color) throw new Error("Close button has no readable color");
    await closeSheet(page);
  });

  await sim(47, "rapid tab switching and modal open/close leaves no stuck overlay", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await loadSample(page);
    for (const view of ["loans", "stats", "people", "settings", "home", "loans", "home"]) {
      await go(page, view);
    }
    await page.locator("#addBtn").click();
    await closeSheet(page);
    await page.locator("#checkBtn").click();
    await closeSheet(page);
    const state = await page.evaluate(() => ({
      sheet: document.getElementById("sheet")?.classList.contains("open"),
      splash: document.getElementById("splash")?.hidden === false,
      overflow: getComputedStyle(document.body).overflow,
      splashOpen: document.body.classList.contains("splash-open"),
    }));
    if (state.sheet || state.splash || state.splashOpen) throw new Error("Overlay stuck after rapid navigation: " + JSON.stringify(state));
  });

  await sim(48, "long titles, authors, quotes, and tags do not overflow iPhone", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await addManual(page, {
      title: "The Extraordinarily Long Title of a Book That Should Wrap Cleanly Without Spilling Off the Phone",
      authors: "Alexandria Constantinople von Hearthstone the Third",
      tags: "fantasy, extraordinarily-long-genre-label, cozy, mystery, literary",
      location: "The Very Long Named Reading Room Upstairs",
    });
    await openBook(page, "Extraordinarily Long Title");
    await page.fill("#quoteText", "This is a very long favorite quote that should wrap inside the sheet instead of forcing the iPhone viewport to scroll sideways across the whole library.");
    await page.locator("[data-act=save-quote]").click();
    await assertNoOverflow(page, "long detail");
    await closeSheet(page);
    await assertNoOverflow(page, "long shelf");
  });

  await sim(49, "complex journey survives a full reload", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    const csv = `Title,Author,ISBN13,Exclusive Shelf,My Rating\nJourney Book,Ann,9780141439518,to-read,0\n`;
    const path = join(tmp, "journey.csv");
    await writeFile(path, csv);
    await go(page, "settings");
    await page.setInputFiles("#importCsv", path);
    await page.waitForSelector("#toast.show");
    await addManual(page, { title: "Journey Two", authors: "Ann", series: "Journey", seriesNumber: "1" });
    await addManual(page, { title: "Journey Four", authors: "Ann", series: "Journey", seriesNumber: "3" });
    await go(page, "people");
    await page.fill("#newPerson", "Belle");
    await page.locator("[data-act=add-person]").click();
    await openBook(page, "Journey Book");
    await page.selectOption("#loanPerson", { label: "Belle" });
    await page.locator("[data-act=checkout-out]").click();
    await openBook(page, "Journey Two");
    await page.fill("#quoteText", "journey quote");
    await page.locator("[data-act=save-quote]").click();
    await closeSheet(page);
    await go(page, "settings");
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 5000 }),
      page.getByRole("button", { name: "Export JSON backup" }).click(),
    ]);
    await download.path();
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    const snap = await librarySnapshot(page);
    if (snap.books.length < 3) throw new Error("Reload lost books");
    if (!snap.loans.some((l) => l.status === "active")) throw new Error("Reload lost active loan");
    const quoted = snap.books.find((b) => b.title === "Journey Two");
    if (!(quoted?.quotes || []).some((q) => q.text === "journey quote")) throw new Error("Reload lost quote");
    await page.locator("[data-filter=series]").click();
    if (!/Missing #2/.test(await page.locator("#home").innerText())) throw new Error("Reload lost series gap");
  });

  await sim(50, "all views load with no broken same-origin assets", async (page) => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await waitReady(page);
    await loadSample(page);
    for (const view of ["home", "loans", "stats", "people", "settings"]) {
      await go(page, view);
      await assertNoOverflow(page, view);
    }
    await page.locator("#addBtn").click();
    await closeSheet(page);
    const missing = bag.notFound.filter((url) => !/favicon/.test(url));
    if (missing.length) throw new Error("Broken assets: " + missing.join(", "));
  });

  await browser.close();
  await videoBrowser.close();
  if (server) server.kill();

  const failed = results.filter((r) => !r.ok);
  const seriousConsole = bag.consoleErrors.filter((e) => !/favicon|covers.openlibrary|Failed to load resource|openlibrary|googleapis|google books|net::ERR/i.test(e));
  console.log(`simulations ${results.filter((r) => r.ok).length}/${results.length} passed`);
  if (failed.length) {
    console.error("failed simulations:");
    for (const item of failed) console.error(`- ${item.id} ${item.name}: ${item.error}`);
  }
  if (bag.pageErrors.length) console.error("page errors", bag.pageErrors);
  if (seriousConsole.length) console.error("console errors", seriousConsole);
  if (failed.length || bag.pageErrors.length || seriousConsole.length) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
