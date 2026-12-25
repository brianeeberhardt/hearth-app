import test from "node:test";
import assert from "node:assert/strict";
import {
  barcodeToIsbn,
  blankBook,
  computeStats,
  filterBooks,
  matchesQuery,
  isOverdue,
  migrateLegacyBook,
  normalizeIsbn,
  pickTonight,
  reminderText,
  sortBooks,
} from "../js/model.js";
import { booksToCsv, csvToBooks, makeBackup, mergeLibrary, parseCsv, validateBackup } from "../js/backup.js";
import { migrateLegacyLibrary } from "../js/db.js";
import { placeholderCover } from "../js/covers.js";
import { bookFromGoogleVolume } from "../js/catalog.js";
import { localAdaAnswer, parseAdaQuery, smartFilter } from "../js/ada.js";
import {
  annotateWorks,
  dedupeWorks,
  findLibraryMatch,
  libraryBadge,
  rankSimilar,
  scoreSimilar,
  sortWorks,
} from "../js/discover.js";

test("normalizes ISBN-10 to ISBN-13 and validates checksums", () => {
  const from10 = normalizeIsbn("0-306-40615-2");
  assert.equal(from10.ok, true);
  assert.equal(from10.isbn13, "9780306406157");
  const from13 = normalizeIsbn("9780306406157");
  assert.equal(from13.ok, true);
  assert.equal(from13.isbn10, "0306406152");
  assert.equal(normalizeIsbn("9780306406158").ok, false);
});

test("filters owned, TBR, and wishlist separately", () => {
  const books = [
    blankBook({ title: "A", ownership: "owned", readingStatus: "tbr" }),
    blankBook({ title: "B", ownership: "wishlist", readingStatus: "none" }),
    blankBook({ title: "Circe", ownership: "owned", readingStatus: "reading" }),
  ];
  assert.equal(filterBooks(books, { filter: "owned" }).length, 2);
  assert.equal(filterBooks(books, { filter: "tbr" }).map((b) => b.title).join(), "A");
  assert.equal(filterBooks(books, { filter: "wishlist" }).map((b) => b.title).join(), "B");
  assert.equal(filterBooks(books, { filter: "all", q: "circe" }).length, 1);
});

test("search matches saved quote text", () => {
  const book = blankBook({
    title: "Quote Book",
    quotes: [{ id: "q1", text: "moonlit inscription", page: "12" }],
  });
  assert.equal(matchesQuery(book, "moonlit"), true);
  assert.equal(filterBooks([book], { filter: "all", q: "inscription" }).length, 1);
});

test("sorts by title and rating", () => {
  const books = [
    blankBook({ title: "Zebra", rating: 3 }),
    blankBook({ title: "Apple", rating: 5 }),
  ];
  assert.equal(sortBooks(books, "title")[0].title, "Apple");
  assert.equal(sortBooks(books, "rating")[0].title, "Apple");
});

test("marks overdue loans and builds reminder copy", () => {
  assert.equal(isOverdue({ status: "active", dueDate: "2020-01-01" }, "2020-01-02"), true);
  assert.equal(isOverdue({ status: "returned", dueDate: "2020-01-01" }, "2020-01-02"), false);
  assert.equal([{ status: "active", dueDate: "2020-01-01" }].filter(isOverdue).length, 1);
  assert.equal(
    reminderText("Belle", "Piranesi"),
    "Hey Belle, just checking in on Piranesi whenever you're done with it!"
  );
});

test("computes yearly stats and overdue count", () => {
  const books = [
    blankBook({ title: "Read", ownership: "owned", readingStatus: "read", dateFinished: "2026-03-01", pageCount: 200, rating: 4, authors: ["Ada"], tags: ["Fantasy"] }),
    blankBook({ title: "Want", ownership: "wishlist", readingStatus: "none" }),
  ];
  const loans = [{ status: "active", direction: "out", dueDate: "2020-01-01" }];
  const stats = computeStats(books, loans, 2026);
  assert.equal(stats.owned, 1);
  assert.equal(stats.readThisYear, 1);
  assert.equal(stats.pagesRead, 200);
  assert.equal(stats.avgRating, 4);
  assert.equal(stats.overdue, 1);
  assert.equal(stats.wishlist, 1);
});

test("tonight picker skips wishlist, finished, and loaned books", () => {
  const keep = blankBook({ id: "keep", title: "Keep", ownership: "owned", readingStatus: "tbr", tags: ["cozy"] });
  const books = [
    keep,
    blankBook({ title: "Wish", ownership: "wishlist", readingStatus: "tbr" }),
    blankBook({ title: "Done", ownership: "owned", readingStatus: "read" }),
    blankBook({ id: "out", title: "Out", ownership: "owned", readingStatus: "tbr" }),
  ];
  const picks = pickTonight(books, { mood: "cozy", loans: [{ bookId: "out", status: "active" }] });
  assert.equal(picks[0].id, "keep");
});

test("CSV export/import round-trips Hearth columns and Goodreads shelves", () => {
  const books = [
    blankBook({
      title: "Piranesi",
      authors: ["Susanna Clarke"],
      isbn: "9781635575637",
      isbn13: "9781635575637",
      rating: 4.5,
      readingStatus: "read",
      tags: ["Fantasy"],
    }),
  ];
  const csv = booksToCsv(books);
  const back = csvToBooks(csv);
  assert.equal(back[0].title, "Piranesi");
  assert.equal(back[0].rating, 4.5);
  const goodreads = `Title,Author,ISBN13,Exclusive Shelf,My Rating\n"Circe","Madeline Miller",9780316556347,currently-reading,5\n`;
  const imported = csvToBooks(goodreads);
  assert.equal(imported[0].readingStatus, "reading");
  assert.equal(imported[0].authors[0], "Madeline Miller");
});

test("JSON backup validation and merge skip duplicate ISBNs", () => {
  const current = {
    books: [blankBook({ title: "Piranesi", isbn: "9781635575637", isbn13: "9781635575637" })],
    people: [],
    loans: [],
    settings: {},
  };
  const incoming = makeBackup({
    books: [
      blankBook({ title: "Piranesi", isbn: "9781635575637", isbn13: "9781635575637" }),
      blankBook({ title: "Circe", isbn: "9780316556347", isbn13: "9780316556347" }),
    ],
    people: [],
    loans: [],
    settings: { yearlyGoal: 30 },
  });
  assert.equal(validateBackup(incoming).ok, true);
  assert.equal(validateBackup({}).ok, false);
  const merged = mergeLibrary(current, incoming);
  assert.equal(merged.books.length, 2);
});

test("legacy status loaned becomes an active outgoing loan", () => {
  const { book, loanedTo } = migrateLegacyBook({
    id: "b1",
    title: "Uprooted",
    authors: ["Naomi Novik"],
    status: "loaned",
    loanedTo: "Belle",
    loanedAt: "2026-01-01",
  });
  assert.equal(book.ownership, "owned");
  assert.equal(loanedTo, "Belle");
  const migrated = migrateLegacyLibrary({
    books: [{ id: "b1", title: "Uprooted", authors: ["Naomi Novik"], status: "loaned", loanedTo: "Belle", loanedAt: "2026-01-01" }],
    people: [],
  });
  assert.equal(migrated.loans.length, 1);
  assert.equal(migrated.people[0].name, "Belle");
});

test("placeholder covers are SVG data URLs", () => {
  const src = placeholderCover("Piranesi", "Susanna Clarke");
  assert.match(src, /^data:image\/svg\+xml/);
});

test("CSV parser keeps quoted commas", () => {
  const rows = parseCsv('Title,Author\n"Hello, world","A, B"\n');
  assert.deepEqual(rows[1], ["Hello, world", "A, B"]);
});

test("barcode helper accepts ISBN-10, ISBN-13, and 12-digit UPC-A", () => {
  assert.equal(barcodeToIsbn("0306406152").isbn13, "9780306406157");
  assert.equal(barcodeToIsbn("9780306406157").ok, true);
  const upc = barcodeToIsbn("978030640615");
  assert.equal(upc.isbn.length, 13);
});

test("Ask Ada parses natural shelf questions", () => {
  const parsed = parseAdaQuery("short fantasy under 350 pages");
  assert.equal(parsed.maxPages, 350);
  assert.equal(parsed.genre, "fantasy");
  const books = [
    blankBook({ title: "Short spell", tags: ["Fantasy"], pageCount: 220, readingStatus: "tbr" }),
    blankBook({ title: "Long epic", tags: ["Fantasy"], pageCount: 800, readingStatus: "tbr" }),
    blankBook({ title: "Cookbook", tags: ["Cooking"], pageCount: 200, readingStatus: "tbr" }),
  ];
  const hits = smartFilter(books, "short fantasy under 350 pages");
  assert.equal(hits.map((b) => b.title).join(), "Short spell");
  assert.match(localAdaAnswer("unread by Clarke", { books: [blankBook({ title: "Piranesi", authors: ["Susanna Clarke"], readingStatus: "tbr" })], loans: [], people: [] }), /Piranesi/);
});

test("Google Books volumes map onto Hearth books", () => {
  const book = bookFromGoogleVolume({
    id: "abc",
    volumeInfo: {
      title: "Circe",
      authors: ["Madeline Miller"],
      publishedDate: "2018-04-10",
      publisher: "Little, Brown",
      pageCount: 393,
      description: "A retelling.",
      industryIdentifiers: [{ type: "ISBN_13", identifier: "9780316556347" }],
      imageLinks: { thumbnail: "http://books.google.com/cover.jpg" },
    },
  });
  assert.equal(book.title, "Circe");
  assert.equal(book.isbn13, "9780316556347");
  assert.equal(book.description, "A retelling.");
  assert.match(book.coverUrl, /^https:/);
});

test("JSON backups never include an Ada API key", () => {
  const backup = makeBackup({ books: [], people: [], loans: [], settings: { yearlyGoal: 12, apiKey: "secret", aiKey: "secret" } });
  assert.equal(backup.settings.apiKey, undefined);
  assert.equal(backup.settings.aiKey, undefined);
  assert.equal(backup.settings.yearlyGoal, 12);
});

test("bibliography dedupes reprints by normalized title and sorts by year", () => {
  const works = dedupeWorks([
    { title: "Piranesi", year: "2020", authors: ["Susanna Clarke"] },
    { title: "Piranesi: A Novel", year: "2021", isbn13: "9781635575637", authors: ["Susanna Clarke"] },
    { title: "Jonathan Strange & Mr Norrell", year: "2004", authors: ["Susanna Clarke"] },
  ]);
  assert.equal(works.length, 2);
  assert.equal(sortWorks(works, "newest")[0].title.startsWith("Piranesi"), true);
  assert.equal(sortWorks(works, "oldest")[0].year, "2004");
});

test("library cross-reference badges owned and missing works", () => {
  const library = [
    blankBook({ title: "Piranesi", authors: ["Susanna Clarke"], isbn: "9781635575637", isbn13: "9781635575637", readingStatus: "read" }),
    blankBook({ title: "Circe", authors: ["Madeline Miller"], ownership: "wishlist", readingStatus: "none" }),
  ];
  const owned = findLibraryMatch({ title: "Piranesi: A Novel", authors: ["Susanna Clarke"], isbn13: "9781635575637" }, library);
  const missing = findLibraryMatch({ title: "Jonathan Strange & Mr Norrell", authors: ["Susanna Clarke"] }, library);
  assert.equal(libraryBadge(owned).label, "Read");
  assert.equal(libraryBadge(missing).label, "Not in library");
  const annotated = annotateWorks(
    [
      { title: "Circe", authors: ["Madeline Miller"] },
      { title: "Uprooted", authors: ["Naomi Novik"] },
    ],
    library
  );
  assert.equal(annotated[0].badge.label, "Wishlist");
  assert.equal(annotated[1].badge.label, "Not in library");
});

test("similarity scoring excludes the same title and prefers subject overlap", () => {
  const source = blankBook({ title: "Piranesi", authors: ["Susanna Clarke"], tags: ["Fantasy", "Labyrinth"] });
  const close = blankBook({ title: "The Starless Sea", authors: ["Erin Morgenstern"], tags: ["Fantasy", "Labyrinth"] });
  const far = blankBook({ title: "Salt Fat Acid Heat", authors: ["Samin Nosrat"], tags: ["Cooking"] });
  assert.equal(scoreSimilar(source, source), -1);
  assert.ok(scoreSimilar(source, close) > scoreSimilar(source, far));
  const ranked = rankSimilar(source, [source, far, close]);
  assert.equal(ranked[0].title, "The Starless Sea");
  assert.equal(ranked.some((b) => b.title === "Piranesi"), false);
});
