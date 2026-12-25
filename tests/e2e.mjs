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
  const videoBrowser = await chromium.launch({
    channel: "chrome",
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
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

  await check("splash renders the photorealistic video, skips, and replays", async () => {
    const context = await videoBrowser.newContext({ viewport: IPHONE, deviceScaleFactor: 2 });
    const page = await context.newPage();
    attachErrors(page, errors);
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#splash:not([hidden]) .splash-video", { timeout: 4000 });
    const media = await page.locator(".splash-video").evaluate((video) => ({
      src: video.getAttribute("src"),
      poster: video.getAttribute("poster"),
      muted: video.muted,
      playsInline: video.playsInline || video.hasAttribute("playsinline"),
      autoplay: video.autoplay,
    }));
    if (media.src !== "./assets/hearth-splash.mp4") throw new Error("Splash video src mismatch: " + media.src);
    if (media.poster !== "./assets/hearth-splash-poster.jpg") throw new Error("Splash poster mismatch: " + media.poster);
    if (!media.muted || !media.playsInline || !media.autoplay) throw new Error("Splash video is missing muted/playsinline/autoplay");
    const skipVisible = await page.locator(".splash-skip").isVisible();
    if (!skipVisible) throw new Error("Skip pill missing");
    await page.waitForFunction(() => {
      const video = document.querySelector(".splash-video");
      return Boolean(video && !video.hidden && video.readyState >= 2 && video.currentTime > 0.2);
    }, null, { timeout: 5000 });
    await page.screenshot({ path: "/opt/cursor/artifacts/splash_video.png" });
    await page.locator(".splash-skip").click({ force: true });
    await page.waitForFunction(() => document.getElementById("splash")?.hidden, null, { timeout: 1500 });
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
    await skipPage.waitForSelector("#splash:not([hidden]) .splash-video", { timeout: 3000 });
    await skipPage.locator("#splash").click({ force: true });
    await skipPage.waitForFunction(() => document.getElementById("splash")?.hidden, null, { timeout: 1500 });
    await skipPage.close();
    await page.locator(".nav button[data-view=settings]").click();
    await page.getByRole("button", { name: "Replay Opening" }).click();
    await page.waitForSelector("#splash:not([hidden]) .splash-video", { timeout: 3000 });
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

  await check("scan cover UI and updated PWA icons", async () => {
    const context = await browser.newContext({ viewport: IPHONE, deviceScaleFactor: 2 });
    const page = await context.newPage();
    attachErrors(page, errors);
    await skipSplash(page);
    await page.goto(BASE, { waitUntil: "networkidle" });
    const icons = await page.evaluate(async () => {
      const read = async (href) => {
        const res = await fetch(href);
        const buf = await res.arrayBuffer();
        return { ok: res.ok, type: res.headers.get("content-type"), bytes: buf.byteLength };
      };
      const apple = document.querySelector('link[rel="apple-touch-icon"]');
      const favicon = document.querySelector('link[rel="icon"][type="image/png"]');
      const manifest = await (await fetch("./manifest.json")).json();
      return {
        appleHref: apple?.getAttribute("href"),
        appleSizes: apple?.getAttribute("sizes"),
        faviconHref: favicon?.getAttribute("href"),
        manifestIcons: (manifest.icons || []).map((icon) => icon.src),
        appleFile: await read("./icons/apple-touch-icon.png"),
        icon192: await read("./icons/icon-192.png"),
        icon512: await read("./icons/icon-512.png"),
      };
    });
    if (icons.appleHref !== "./icons/apple-touch-icon.png" || icons.appleSizes !== "180x180") {
      throw new Error("Apple touch icon link is missing or wrong");
    }
    if (icons.faviconHref !== "./icons/icon-192.png") throw new Error("PNG favicon missing");
    if (!icons.manifestIcons.includes("icons/icon-192.png") || !icons.manifestIcons.includes("icons/icon-512.png")) {
      throw new Error("Manifest is missing PNG icons");
    }
    if (!icons.appleFile.ok || icons.appleFile.bytes < 10000) throw new Error("Apple touch icon did not update");
    if (!icons.icon192.ok || !icons.icon512.ok) throw new Error("PWA PNG icons failed to load");
    await page.locator("#addBtn").click();
    await page.locator("[data-addtab=coverscan]").click();
    await page.waitForSelector("text=Snap Cover");
    const capture = await page.locator("#coverScanFile").getAttribute("capture");
    if (capture !== "environment") throw new Error("Snap Cover is not using the rear camera");
    await page.locator("[data-addtab=check]").click();
    await page.waitForSelector("#coverScanFile");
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

  await check("Help button opens How to Use from header and Data, with iPhone-safe layout", async () => {
    const context = await browser.newContext({ viewport: IPHONE, deviceScaleFactor: 2 });
    const page = await context.newPage();
    attachErrors(page, errors);
    await skipSplash(page);
    await page.goto(BASE, { waitUntil: "networkidle" });

    const helpBtn = page.getByRole("button", { name: "Help and How to Use" });
    await helpBtn.waitFor({ timeout: 4000 });
    const helpBox = await helpBtn.boundingBox();
    if (!helpBox || helpBox.width < 44 || helpBox.height < 44) {
      throw new Error("Header Help button is under 44px: " + JSON.stringify(helpBox));
    }

    for (const view of ["home", "loans", "stats", "people", "settings"]) {
      await page.locator(`.nav button[data-view="${view}"]`).click();
      if (!(await helpBtn.isVisible())) throw new Error("Help button missing on " + view);
    }

    await page.locator('.nav button[data-view="loans"]').click();
    await helpBtn.click();
    await page.waitForSelector("#sheet.open", { timeout: 4000 });
    const headerGuide = await page.locator("#sheetBody").innerText();
    if (!/How to Use Hearth/.test(headerGuide)) throw new Error("Header Help did not open the guide");
    for (const title of [
      "Cataloging Your Books",
      "At the Bookstore",
      "Series Tracker",
      "Lending to Friends",
      "Ask Ada",
      "Quotes, Rooms, Formats",
      "Backups, Updates",
    ]) {
      if (!headerGuide.includes(title)) throw new Error("Help guide missing section: " + title);
    }
    await assertNoOverflow(page);
    const sheetOverflow = await page.locator("#sheetBody").evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    if (sheetOverflow) throw new Error("Help sheet overflowed horizontally");
    await page.screenshot({ path: "/opt/cursor/artifacts/help_guide.png" });

    await page.locator("#sheet [data-act=close]").click();
    await page.waitForFunction(() => !document.getElementById("sheet")?.classList.contains("open"), null, { timeout: 3000 });
    const loansStillOn = await page.locator('.nav button[data-view="loans"]').evaluate((el) => el.classList.contains("on"));
    if (!loansStillOn) throw new Error("Closing Help did not return to the Loans tab");

    await page.locator('.nav button[data-view="settings"]').click();
    await page.getByRole("button", { name: "How to Use Hearth" }).click();
    await page.waitForSelector("#sheet.open", { timeout: 4000 });
    if (!/How to Use Hearth/.test(await page.locator("#sheetBody").innerText())) {
      throw new Error("Data tab How to Use did not open the guide");
    }

    await page.getByRole("button", { name: "Go to Backup & Data" }).click();
    await page.waitForFunction(() => !document.getElementById("sheet")?.classList.contains("open"), null, { timeout: 3000 });
    const settingsOn = await page.locator('.nav button[data-view="settings"]').evaluate((el) => el.classList.contains("on"));
    if (!settingsOn) throw new Error("Go to Backup & Data did not land on the Data tab");
    if (!/Export JSON backup/.test(await page.locator("#settingsView").innerText())) {
      throw new Error("Backup actions missing after Help shortcut");
    }

    await page.getByRole("button", { name: "How to Use Hearth" }).click();
    await page.waitForSelector("#sheet.open", { timeout: 4000 });
    await page.locator("#sheet").getByRole("button", { name: "Replay Opening" }).click();
    await page.waitForSelector("#splash:not([hidden])", { timeout: 3000 });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.getElementById("splash")?.hidden, null, { timeout: 2000 });
    await page.waitForFunction(() => !document.getElementById("sheet")?.classList.contains("open"), null, { timeout: 3000 });
    await assertNoOverflow(page);
    await context.close();
  });

  await browser.close();
  await videoBrowser.close();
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
