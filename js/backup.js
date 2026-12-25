import {
  blankBook,
  blankPerson,
  clampRating,
  defaultSettings,
  normalizeIsbn,
  today,
  uid,
} from "./model.js";

export const BACKUP_VERSION = 2;

export function publicSettings(settings) {
  const next = { ...(settings || defaultSettings()) };
  delete next.apiKey;
  delete next.aiKey;
  delete next.byok;
  return next;
}

export function makeBackup({ books, people, loans, settings }) {
  return {
    app: "hearth",
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    books: books || [],
    people: people || [],
    loans: loans || [],
    settings: publicSettings(settings),
  };
}

export function validateBackup(data) {
  if (!data || typeof data !== "object") return { ok: false, error: "That file is not a Hearth backup." };
  if (!Array.isArray(data.books)) return { ok: false, error: "Backup is missing a books list." };
  if (data.people && !Array.isArray(data.people)) return { ok: false, error: "People list is invalid." };
  if (data.loans && !Array.isArray(data.loans)) return { ok: false, error: "Loans list is invalid." };
  return { ok: true };
}

function csvEscape(value) {
  const s = String(value ?? "");
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let i = 0;
  let quoted = false;
  const src = String(text || "").replace(/^\uFEFF/, "");
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      quoted = true;
      i++;
      continue;
    }
    if (ch === ",") {
      row.push(cell);
      cell = "";
      i++;
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
      i++;
      continue;
    }
    cell += ch;
    i++;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    if (row.some((c) => c !== "")) rows.push(row);
  }
  return rows;
}

const CSV_HEADERS = [
  "Title",
  "Author",
  "ISBN",
  "ISBN13",
  "Year",
  "Publisher",
  "Page Count",
  "Tags",
  "Format",
  "Location",
  "Series",
  "Series Number",
  "Condition",
  "Ownership",
  "Reading Status",
  "Progress Page",
  "Progress Percent",
  "Date Finished",
  "My Rating",
  "Favorite",
  "Review",
  "Notes",
  "Exclusive Shelf",
  "Bookshelf",
  "Date Added",
];

export function booksToCsv(books) {
  const lines = [CSV_HEADERS.join(",")];
  for (const b of books || []) {
    const exclusive =
      b.ownership === "wishlist" ? "to-read" : b.readingStatus === "reading" ? "currently-reading" : b.readingStatus === "read" ? "read" : "to-read";
    lines.push(
      [
        b.title,
        (b.authors || []).join(", "),
        b.isbn10 || "",
        b.isbn13 || b.isbn || "",
        b.year,
        b.publisher,
        b.pageCount,
        (b.tags || []).join(", "),
        b.format,
        b.location,
        b.seriesName,
        b.seriesNumber,
        b.conditionNotes,
        b.ownership,
        b.readingStatus,
        b.progressPage,
        b.progressPercent,
        b.dateFinished,
        b.rating || "",
        b.favorite ? "yes" : "",
        b.review,
        b.notes,
        exclusive,
        exclusive,
        b.dateAdded,
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return lines.join("\n") + "\n";
}

function headerIndex(headers) {
  const map = {};
  headers.forEach((h, i) => {
    map[String(h || "").trim().toLowerCase()] = i;
  });
  return map;
}

function col(row, map, names) {
  for (const name of names) {
    const i = map[name.toLowerCase()];
    if (i != null && row[i] != null && String(row[i]).trim() !== "") return String(row[i]).trim();
  }
  return "";
}

function shelfToStatus(shelf) {
  const s = String(shelf || "").toLowerCase();
  if (s.includes("currently")) return { ownership: "owned", readingStatus: "reading" };
  if (s === "read") return { ownership: "owned", readingStatus: "read" };
  if (s.includes("wish") || s === "to-read") return { ownership: s.includes("wish") ? "wishlist" : "owned", readingStatus: "tbr" };
  if (s.includes("dnf") || s.includes("did not")) return { ownership: "owned", readingStatus: "dnf" };
  return null;
}

export function normalizeImportIsbn(raw) {
  return String(raw || "")
    .replace(/^=+/, "")
    .replace(/["'=]/g, "")
    .replace(/[^0-9Xx]/g, "")
    .toUpperCase();
}

export function detectCsvKind(text) {
  const rows = parseCsv(text);
  const headers = (rows[0] || []).map((h) => String(h || "").trim().toLowerCase());
  if (headers.includes("exclusive shelf") || headers.includes("my rating") || headers.includes("book id")) return "goodreads";
  if (headers.includes("isbn/uid") || headers.includes("read status") || headers.includes("star rating")) return "storygraph";
  return "hearth";
}

function normalizeImportDate(raw) {
  const s = String(raw || "").trim();
  const m = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (!m) return s;
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
}

function bookKey(book) {
  const isbn = normalizeImportIsbn(book.isbn13 || book.isbn || book.isbn10);
  if (isbn) return "isbn:" + isbn;
  const title = String(book.title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const author = String((book.authors || [])[0] || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return `ta:${title}|${author}`;
}

export function csvToBooks(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const map = headerIndex(rows[0]);
  const kind = detectCsvKind(text);
  const books = [];
  for (const row of rows.slice(1)) {
    const title = col(row, map, ["Title", "title"]);
    if (!title) continue;
    const isbnRaw = col(row, map, ["ISBN13", "ISBN 13", "ISBN/UID", "ISBN", "isbn13", "isbn"]);
    const cleaned = normalizeImportIsbn(isbnRaw);
    const isbn = normalizeIsbn(cleaned);
    const exclusive = col(row, map, ["Exclusive Shelf", "Read Status", "Bookshelf", "Reading Status", "Ownership"]);
    const mapped = shelfToStatus(exclusive) || { ownership: "owned", readingStatus: "tbr" };
    const ownershipRaw = col(row, map, ["Ownership"]).toLowerCase();
    const readingRaw = col(row, map, ["Reading Status", "Read Status"]).toLowerCase();
    const ownedFlag = col(row, map, ["Owned?"]).toLowerCase();
    let ownership = ["owned", "borrowed", "wishlist"].includes(ownershipRaw) ? ownershipRaw : mapped.ownership;
    if (ownedFlag === "no" || ownedFlag === "false") ownership = "wishlist";
    if (ownedFlag === "yes" || ownedFlag === "true") ownership = ownership === "wishlist" ? "owned" : ownership;
    const readingStatus = ["tbr", "reading", "read", "dnf", "none"].includes(readingRaw)
      ? readingRaw
      : shelfToStatus(readingRaw)?.readingStatus || mapped.readingStatus;
    const book = blankBook({
      title,
      authors: col(row, map, ["Author", "Authors", "Author l-f"])
        .split(/,|&| and /)
        .map((s) => s.trim())
        .filter(Boolean),
      isbn: isbn.isbn || cleaned,
      isbn10: isbn.isbn10,
      isbn13: isbn.isbn13,
      year: col(row, map, ["Year", "Year Published", "Original Publication Year"]),
      publisher: col(row, map, ["Publisher"]),
      pageCount: col(row, map, ["Page Count", "Number of Pages"]),
      tags: col(row, map, ["Tags", "Bookshelves", "Genre"])
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      format: col(row, map, ["Format", "Binding"]) || "Paperback",
      location: col(row, map, ["Location", "Shelf"]),
      seriesName: col(row, map, ["Series"]),
      seriesNumber: col(row, map, ["Series Number"]),
      conditionNotes: col(row, map, ["Condition"]),
      ownership,
      readingStatus: ownership === "wishlist" && readingStatus === "tbr" ? "none" : readingStatus,
      progressPage: col(row, map, ["Progress Page"]),
      progressPercent: col(row, map, ["Progress Percent"]),
      dateFinished: normalizeImportDate(col(row, map, ["Date Finished", "Date Read", "Last Date Read"])),
      rating: clampRating(col(row, map, ["My Rating", "Star Rating", "Rating"])),
      favorite: /^(y|yes|true|1)$/i.test(col(row, map, ["Favorite"])),
      review: col(row, map, ["Review", "My Review"]),
      notes: col(row, map, ["Notes", "Private Notes"]),
      dateAdded: normalizeImportDate(col(row, map, ["Date Added"])) || today(),
      source: kind === "hearth" ? "csv" : kind,
    });
    books.push(book);
  }
  return books;
}

export function importCsvIntoLibrary(currentBooks, incomingBooks) {
  const books = (currentBooks || []).slice();
  const seen = new Set(books.map(bookKey));
  let imported = 0;
  let skipped = 0;
  for (const raw of incomingBooks || []) {
    const book = { ...blankBook(), ...raw };
    const key = bookKey(book);
    if (seen.has(key)) {
      skipped++;
      continue;
    }
    seen.add(key);
    books.push(book);
    imported++;
  }
  return { books, imported, skipped };
}

export function mergeLibrary(current, incoming) {
  const books = current.books.slice();
  const people = current.people.slice();
  const loans = current.loans.slice();
  const bookKey = (b) => (b.isbn13 || b.isbn || "").replace(/[^0-9X]/gi, "") || `${(b.title || "").toLowerCase()}|${((b.authors || [])[0] || "").toLowerCase()}`;
  const seenBooks = new Set(books.map(bookKey));
  for (const raw of incoming.books || []) {
    const book = { ...blankBook(), ...raw, id: raw.id || uid() };
    const key = bookKey(book);
    if (seenBooks.has(key)) continue;
    seenBooks.add(key);
    books.push(book);
  }
  const seenPeople = new Map(people.map((p) => [p.name.toLowerCase(), p]));
  const idMap = {};
  for (const raw of incoming.people || []) {
    const name = (raw.name || "").trim();
    if (!name) continue;
    const existing = seenPeople.get(name.toLowerCase());
    if (existing) {
      idMap[raw.id] = existing.id;
      continue;
    }
    const person = { ...blankPerson(), ...raw, id: raw.id && !people.some((p) => p.id === raw.id) ? raw.id : uid() };
    people.push(person);
    seenPeople.set(name.toLowerCase(), person);
    idMap[raw.id] = person.id;
  }
  const bookIds = new Set(books.map((b) => b.id));
  for (const raw of incoming.loans || []) {
    if (loans.some((l) => l.id === raw.id)) continue;
    const loan = { ...raw, personId: idMap[raw.personId] || raw.personId };
    if (!bookIds.has(loan.bookId)) continue;
    loans.push(loan);
  }
  return {
    books,
    people,
    loans,
    settings: { ...defaultSettings(), ...(current.settings || {}), ...(incoming.settings || {}) },
  };
}

export function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
