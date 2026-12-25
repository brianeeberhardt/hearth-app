import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { HELP_SECTIONS, helpSheetHtml } from "../js/help.js";

const REQUIRED_TITLES = [
  "Cataloging Your Books",
  "At the Bookstore",
  "Series Tracker & Missing Gaps",
  "Lending to Friends",
  "Author Research, Books Like This & Ask Ada",
  "Quotes, Rooms, Formats & Re-reads",
  "Backups, Updates & Opening Sequence",
];

test("How to Use Hearth lists every scannable help section", () => {
  assert.deepEqual(
    HELP_SECTIONS.map((section) => section.title),
    REQUIRED_TITLES
  );
  for (const section of HELP_SECTIONS) {
    assert.ok(section.id, "help section is missing an id");
    assert.ok(section.body && section.body.length > 40, `${section.title} is too thin to scan`);
  }
});

test("help copy covers cataloging, bookstore, series, loans, Ada, quotes, and backups", () => {
  const html = helpSheetHtml();
  assert.match(html, /How to Use Hearth/);
  assert.match(html, /Scan Barcode/);
  assert.match(html, /Scan Cover/);
  assert.match(html, /Goodreads/);
  assert.match(html, /StoryGraph/);
  assert.match(html, /Owned/);
  assert.match(html, /TBR/);
  assert.match(html, /Lent/);
  assert.match(html, /missing volumes/i);
  assert.match(html, /borrower name/i);
  assert.match(html, /overdue/i);
  assert.match(html, /Ask Ada/);
  assert.match(html, /short fantasy under 350 pages/);
  assert.match(html, /favorite quotes/i);
  assert.match(html, /Backup & Restore|Backup &amp; Restore/);
  assert.match(html, /Replay Opening/);
  assert.match(html, /Low Power Mode/);
  assert.match(html, /Reduce Motion/);
  assert.match(html, /data-act="close"/);
  assert.match(html, /aria-label="Close"/);
  assert.match(html, /data-act="help-replay"/);
  assert.match(html, /data-act="help-backup"/);
  assert.match(html, /Go to Backup &amp; Data|Go to Backup & Data/);
});

test("help markup uses collapsible sections that wrap on a phone", () => {
  const html = helpSheetHtml();
  assert.equal((html.match(/<details/g) || []).length, HELP_SECTIONS.length);
  assert.match(html, /class="help-guide"/);
  assert.doesNotMatch(html, /style="[^"]*width:\s*\d{3,}px/);
});

test("header, Data tab, and service worker expose Help", async () => {
  const index = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const sw = await readFile(new URL("../sw.js", import.meta.url), "utf8");
  assert.match(index, /id="helpBtn"/);
  assert.match(index, /aria-label="Help and How to Use"/);
  assert.match(sw, /hearth-v12/);
  assert.match(sw, /\.\/js\/help\.js/);
});
