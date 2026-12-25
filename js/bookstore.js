import { authorsText, normalizeIsbn } from "./model.js";

function isbnKey(book) {
  const raw = book?.isbn13 || book?.isbn || book?.isbn10 || "";
  const norm = normalizeIsbn(raw);
  return (norm.isbn13 || norm.isbn || String(raw).replace(/[^0-9X]/gi, "")).toUpperCase();
}

function titleAuthorKey(book) {
  const title = String(book?.title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const author = String((book?.authors || [])[0] || authorsText(book) || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return title ? `${title}|${author}` : "";
}

export function findLibraryBook(query, books) {
  const isbn = isbnKey(query);
  if (isbn) {
    const hit = (books || []).find((b) => isbnKey(b) === isbn);
    if (hit) return hit;
  }
  const key = titleAuthorKey(query);
  if (!key || key.endsWith("|")) {
    const title = String(query?.title || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    if (title) return (books || []).find((b) => String(b.title || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === title) || null;
    return null;
  }
  return (books || []).find((b) => titleAuthorKey(b) === key) || null;
}

export function bookstoreMatch(query, books) {
  const book = findLibraryBook(query, books);
  if (!book) return { kind: "missing", book: null };
  if (book.ownership === "wishlist") return { kind: "wishlist", book };
  if (book.readingStatus === "tbr") return { kind: "tbr", book };
  return { kind: "owned", book };
}
