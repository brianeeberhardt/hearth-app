import { blankBook, isbnDigits, normalizeIsbn } from "./model.js";
import { openLibraryCover } from "./covers.js";

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) return null;
  return res.json();
}

function yearFrom(value) {
  const m = String(value || "").match(/(1[5-9]\d{2}|20\d{2}|21\d{2})/);
  return m ? m[1] : "";
}

function names(list) {
  return (list || [])
    .map((item) => (typeof item === "string" ? item : item.name || item.key || ""))
    .filter(Boolean);
}

function textOf(value) {
  if (!value) return "";
  const raw = typeof value === "string" ? value : typeof value.value === "string" ? value.value : "";
  return raw.replace(/\*\*/g, "").replace(/__/g, "").trim();
}

function httpsCover(url) {
  return String(url || "").replace("http://", "https://").replace("&edge=curl", "");
}

export function bookFromOpenLibraryData(rec, isbnHint = "") {
  const isbn = normalizeIsbn(isbnHint || (rec.identifiers && ((rec.identifiers.isbn_13 || [])[0] || (rec.identifiers.isbn_10 || [])[0])) || "");
  const cover =
    (rec.cover && (rec.cover.large || rec.cover.medium || rec.cover.small)) ||
    (isbn.isbn ? openLibraryCover(isbn.isbn, "L") : "");
  return blankBook({
    title: rec.title || "",
    authors: names(rec.authors),
    isbn: isbn.isbn || isbnDigits(isbnHint),
    isbn10: isbn.isbn10,
    isbn13: isbn.isbn13,
    coverUrl: cover,
    year: yearFrom(rec.publish_date),
    publisher: names(rec.publishers)[0] || "",
    pageCount: rec.number_of_pages || "",
    tags: names(rec.subjects).slice(0, 8),
    description: textOf(rec.notes) || textOf(rec.description) || "",
    workKey: (rec.works && rec.works[0] && rec.works[0].key) || "",
    source: "openlibrary",
  });
}

export function bookFromSearchDoc(doc) {
  const isbnRaw = (doc.isbn || []).find((n) => String(n).length === 13) || (doc.isbn || [])[0] || "";
  const isbn = normalizeIsbn(isbnRaw);
  const cover = doc.cover_i
    ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`
    : isbn.isbn
      ? openLibraryCover(isbn.isbn, "L")
      : "";
  return blankBook({
    title: doc.title || "",
    authors: doc.author_name || [],
    isbn: isbn.isbn || isbnDigits(isbnRaw),
    isbn10: isbn.isbn10,
    isbn13: isbn.isbn13,
    coverUrl: cover,
    year: doc.first_publish_year ? String(doc.first_publish_year) : "",
    publisher: (doc.publisher || [])[0] || "",
    pageCount: doc.number_of_pages_median || "",
    tags: (doc.subject || []).slice(0, 8),
    workKey: doc.key || "",
    source: "openlibrary",
  });
}

export function bookFromGoogleVolume(item, isbnHint = "") {
  const info = item.volumeInfo || {};
  const ids = info.industryIdentifiers || [];
  const isbnRaw =
    isbnHint ||
    (ids.find((x) => x.type === "ISBN_13") || {}).identifier ||
    (ids.find((x) => x.type === "ISBN_10") || {}).identifier ||
    "";
  const isbn = normalizeIsbn(isbnRaw);
  const images = info.imageLinks || {};
  return blankBook({
    title: info.title || "",
    authors: info.authors || [],
    isbn: isbn.isbn || isbnDigits(isbnRaw),
    isbn10: isbn.isbn10,
    isbn13: isbn.isbn13,
    coverUrl: httpsCover(images.thumbnail || images.smallThumbnail || images.small || ""),
    year: yearFrom(info.publishedDate),
    publisher: info.publisher || "",
    pageCount: info.pageCount || "",
    tags: (info.categories || []).slice(0, 8),
    description: info.description || "",
    googleId: item.id || "",
    source: "googlebooks",
  });
}

async function lookupOpenLibrary(code, isbn) {
  const data = await getJson(
    `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(code)}&format=json&jscmd=data`
  );
  const rec = data && (data["ISBN:" + code] || data["ISBN:" + isbn.isbn13] || data["ISBN:" + isbn.isbn10]);
  if (rec) {
    const book = bookFromOpenLibraryData(rec, code);
    if (!book.description) book.description = await fetchOpenLibrarySynopsis(book);
    return book;
  }

  const edition = await getJson(`https://openlibrary.org/isbn/${encodeURIComponent(code)}.json`);
  if (!edition) return null;
  let authors = [];
  const workKey = edition.works && edition.works[0] && edition.works[0].key;
  if (workKey) {
    const work = await getJson(`https://openlibrary.org${workKey}.json`);
    if (work && work.authors) {
      for (const a of work.authors.slice(0, 4)) {
        const key = a.author && a.author.key;
        if (!key) continue;
        const person = await getJson(`https://openlibrary.org${key}.json`);
        if (person && person.name) authors.push(person.name);
      }
    }
  }
  const isbnNorm = normalizeIsbn((edition.isbn_13 || [])[0] || (edition.isbn_10 || [])[0] || code);
  const book = blankBook({
    title: edition.title || "",
    authors,
    isbn: isbnNorm.isbn || code,
    isbn10: isbnNorm.isbn10,
    isbn13: isbnNorm.isbn13,
    coverUrl: openLibraryCover(isbnNorm.isbn || code, "L"),
    year: yearFrom(edition.publish_date),
    publisher: (edition.publishers || [])[0] || "",
    pageCount: edition.number_of_pages || "",
    tags: (edition.subjects || []).slice(0, 8),
    workKey: workKey || "",
    source: "openlibrary",
  });
  book.description = await fetchOpenLibrarySynopsis(book);
  return book;
}

async function lookupGoogleIsbn(code) {
  const data = await getJson(`https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(code)}`);
  const item = data && data.items && data.items[0];
  return item ? bookFromGoogleVolume(item, code) : null;
}

export async function lookupIsbn(raw) {
  const isbn = normalizeIsbn(raw);
  const code = isbn.isbn || isbnDigits(raw);
  if (!code) throw new Error("Enter an ISBN-10 or ISBN-13.");
  let book = null;
  try {
    book = await lookupOpenLibrary(code, isbn);
  } catch {
    book = null;
  }
  if (book && book.title) {
    if (!book.description) {
      const google = await lookupGoogleIsbn(code).catch(() => null);
      if (google) {
        book.description = book.description || google.description;
        book.coverUrl = book.coverUrl || google.coverUrl;
        book.pageCount = book.pageCount || google.pageCount;
        book.googleId = google.googleId;
      }
    }
    return book;
  }
  return lookupGoogleIsbn(code);
}

export async function searchOpenLibrary(query, title, author) {
  const params = new URLSearchParams();
  if (title) params.set("title", title);
  if (author) params.set("author", author);
  if (!title && !author && query) params.set("q", query);
  params.set("limit", "12");
  const data = await getJson(`https://openlibrary.org/search.json?${params.toString()}`);
  return ((data && data.docs) || []).map(bookFromSearchDoc);
}

export async function searchGoogleBooks(query) {
  if (!query) return [];
  const data = await getJson(
    `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=12`
  );
  return ((data && data.items) || []).map((item) => bookFromGoogleVolume(item));
}

function hitKey(book) {
  return (book.isbn13 || book.isbn || `${book.title}|${(book.authors || [])[0] || ""}`).toLowerCase();
}

export async function searchCatalog(title, author, keyword = "") {
  const q = [title, author, keyword].filter(Boolean).join(" ").trim();
  let hits = [];
  try {
    hits = await searchOpenLibrary(q, title, author);
  } catch {
    hits = [];
  }
  if (hits.length < 4) {
    try {
      const google = await searchGoogleBooks(q || keyword || title);
      const seen = new Set(hits.map(hitKey));
      for (const book of google) {
        const key = hitKey(book);
        if (seen.has(key)) continue;
        seen.add(key);
        hits.push(book);
      }
    } catch {
      /* keep Open Library hits */
    }
  }
  return hits;
}

export async function fetchOpenLibrarySynopsis(book) {
  try {
    if (book.workKey) {
      const key = book.workKey.startsWith("/") ? book.workKey : `/works/${book.workKey}`;
      const work = await getJson(`https://openlibrary.org${key}.json`);
      const text = textOf(work && work.description);
      if (text) return text;
    }
    const code = book.isbn13 || book.isbn;
    if (!code) return "";
    const edition = await getJson(`https://openlibrary.org/isbn/${encodeURIComponent(code)}.json`);
    const workKey = edition && edition.works && edition.works[0] && edition.works[0].key;
    if (!workKey) return textOf(edition && edition.description);
    const work = await getJson(`https://openlibrary.org${workKey}.json`);
    return textOf(work && work.description) || textOf(edition && edition.description);
  } catch {
    return "";
  }
}

export async function fetchSynopsis(book) {
  if (book.description) return book.description;
  const ol = await fetchOpenLibrarySynopsis(book);
  if (ol) return ol;
  const q = book.isbn13 || book.isbn
    ? `isbn:${book.isbn13 || book.isbn}`
    : [book.title, (book.authors || [])[0]].filter(Boolean).join(" ");
  if (!q) return "";
  try {
    const google = await searchGoogleBooks(q);
    return (google[0] && google[0].description) || "";
  } catch {
    return "";
  }
}
