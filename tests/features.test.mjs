import test from "node:test";
import assert from "node:assert/strict";
import { blankBook } from "../js/model.js";
import { groupSeries, missingSeriesGaps, parseSeriesHint } from "../js/series.js";
import { bookstoreMatch } from "../js/bookstore.js";
import { csvToBooks, detectCsvKind, importCsvIntoLibrary, normalizeImportIsbn } from "../js/backup.js";
import { shouldShowBackupNudge } from "../js/backupNudge.js";

test("series grouping sorts by number and reports owned progress", () => {
  const books = [
    blankBook({ title: "Queen of Shadows", seriesName: "Throne of Glass", seriesNumber: "4", ownership: "owned" }),
    blankBook({ title: "Throne of Glass", seriesName: "Throne of Glass", seriesNumber: "1", ownership: "owned" }),
    blankBook({ title: "The Assassin's Blade", seriesName: "Throne of Glass", seriesNumber: "0.5", ownership: "wishlist" }),
    blankBook({ title: "Crown of Midnight", seriesName: "Throne of Glass", seriesNumber: "2", ownership: "owned" }),
  ];
  const groups = groupSeries(books);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].name, "Throne of Glass");
  assert.deepEqual(
    groups[0].books.map((b) => b.seriesNumber),
    ["0.5", "1", "2", "4"]
  );
  assert.equal(groups[0].ownedCount, 3);
  assert.match(`${groups[0].ownedLabel} ${groups[0].progressLabel}`, /3 of 4 owned|Book .*1, 2, 4/);
  assert.equal(groups[0].completionPct, 75);
});

test("series gap detection flags missing numbered books", () => {
  const books = [
    blankBook({ title: "One", seriesName: "Saga", seriesNumber: "1", ownership: "owned" }),
    blankBook({ title: "Two", seriesName: "Saga", seriesNumber: "2", ownership: "owned" }),
    blankBook({ title: "Four", seriesName: "Saga", seriesNumber: "4", ownership: "owned" }),
  ];
  const gaps = missingSeriesGaps(books, "Saga");
  assert.deepEqual(gaps, [3]);
});

test("series hints parse decimals from catalog titles", () => {
  assert.deepEqual(parseSeriesHint("The Assassin's Blade (Throne of Glass, #0.5)"), {
    seriesName: "Throne of Glass",
    seriesNumber: "0.5",
  });
  assert.deepEqual(parseSeriesHint("Circe"), { seriesName: "", seriesNumber: "" });
});

test("bookstore check matches ISBN and title+author against the shelf", () => {
  const library = [
    blankBook({
      id: "owned",
      title: "Piranesi",
      authors: ["Susanna Clarke"],
      isbn: "9781635575637",
      isbn13: "9781635575637",
      ownership: "owned",
      readingStatus: "read",
      location: "Living Room",
      rating: 5,
    }),
    blankBook({
      id: "wish",
      title: "Circe",
      authors: ["Madeline Miller"],
      isbn: "9780316556347",
      isbn13: "9780316556347",
      ownership: "wishlist",
      readingStatus: "none",
    }),
  ];
  const owned = bookstoreMatch({ isbn: "9781635575637" }, library);
  assert.equal(owned.kind, "owned");
  assert.equal(owned.book.id, "owned");
  const wish = bookstoreMatch({ title: "Circe", authors: ["Madeline Miller"] }, library);
  assert.equal(wish.kind, "wishlist");
  const missing = bookstoreMatch({ isbn: "9780141439518", title: "Pride and Prejudice" }, library);
  assert.equal(missing.kind, "missing");
});

test("Goodreads ISBN wrappers and shelves import cleanly", () => {
  assert.equal(normalizeImportIsbn('="9781635575637"'), "9781635575637");
  const csv = `Title,Author,ISBN,ISBN13,My Rating,Exclusive Shelf,Date Read,Bookshelves,My Review
"Piranesi","Susanna Clarke","=""1635575637""","=""9781635575637""",5,read,2026/02/14,"fantasy, owned","A labyrinth."
`;
  assert.equal(detectCsvKind(csv), "goodreads");
  const books = csvToBooks(csv);
  assert.equal(books[0].isbn13, "9781635575637");
  assert.equal(books[0].readingStatus, "read");
  assert.equal(books[0].rating, 5);
  assert.equal(books[0].dateFinished, "2026-02-14");
  assert.equal(books[0].review, "A labyrinth.");
  assert.ok(books[0].tags.includes("fantasy"));
});

test("StoryGraph CSV maps read status, ownership, and tags", () => {
  const csv = `Title,Authors,ISBN/UID,Read Status,Star Rating,Owned?,Tags,Review
"Circe","Madeline Miller","9780316556347",currently-reading,4.5,Yes,"myth, literary","Loved it."
`;
  assert.equal(detectCsvKind(csv), "storygraph");
  const books = csvToBooks(csv);
  assert.equal(books[0].title, "Circe");
  assert.equal(books[0].authors[0], "Madeline Miller");
  assert.equal(books[0].readingStatus, "reading");
  assert.equal(books[0].ownership, "owned");
  assert.equal(books[0].rating, 4.5);
  assert.ok(books[0].tags.includes("myth"));
});

test("CSV import skips ISBN and title+author duplicates", () => {
  const current = [
    blankBook({ title: "Piranesi", authors: ["Susanna Clarke"], isbn: "9781635575637", isbn13: "9781635575637" }),
  ];
  const incoming = csvToBooks(`Title,Author,ISBN13,Exclusive Shelf
"Piranesi","Susanna Clarke",9781635575637,read
"Circe","Madeline Miller",9780316556347,to-read
`);
  const result = importCsvIntoLibrary(current, incoming);
  assert.equal(result.imported, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.books.length, 2);
});

test("backup nudge waits for enough books and enough days", () => {
  const now = Date.parse("2026-12-24T00:00:00Z");
  assert.equal(
    shouldShowBackupNudge({ bookCount: 4, lastBackupAt: "", firstSeenAt: "2026-12-01", snoozedUntil: "", now }),
    false
  );
  assert.equal(
    shouldShowBackupNudge({ bookCount: 8, lastBackupAt: "", firstSeenAt: "2026-12-20", snoozedUntil: "", now }),
    false
  );
  assert.equal(
    shouldShowBackupNudge({ bookCount: 8, lastBackupAt: "", firstSeenAt: "2026-12-01", snoozedUntil: "", now }),
    true
  );
  assert.equal(
    shouldShowBackupNudge({
      bookCount: 8,
      lastBackupAt: "2026-11-01T00:00:00Z",
      firstSeenAt: "2026-10-01",
      snoozedUntil: "",
      now,
    }),
    true
  );
  assert.equal(
    shouldShowBackupNudge({
      bookCount: 8,
      lastBackupAt: "2026-12-10T00:00:00Z",
      firstSeenAt: "2026-10-01",
      snoozedUntil: "",
      now,
    }),
    false
  );
  assert.equal(
    shouldShowBackupNudge({
      bookCount: 8,
      lastBackupAt: "",
      firstSeenAt: "2026-12-01",
      snoozedUntil: "2026-12-30",
      now,
    }),
    false
  );
});
