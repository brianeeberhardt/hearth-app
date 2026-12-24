import { authorsText, blankBook, normalizeIsbn } from "./model.js";

export function normalizeTitle(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\[.*?\]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(a|an|the)\b/g, " ")
    .replace(/\b(novel|reprint|edition|paperback|hardcover|illustrated)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeAuthor(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function workKeyOf(work) {
  const isbn = (work.isbn13 || work.isbn || "").replace(/[^0-9X]/gi, "");
  if (isbn) return "isbn:" + isbn;
  return "title:" + normalizeTitle(work.title) + "|" + normalizeAuthor((work.authors || [])[0] || "");
}

export function dedupeWorks(works) {
  const best = new Map();
  for (const raw of works || []) {
    if (!raw || !raw.title) continue;
    const key = normalizeTitle(raw.title) || workKeyOf(raw);
    const prev = best.get(key);
    if (!prev) {
      best.set(key, raw);
      continue;
    }
    const score = (w) =>
      (w.isbn13 || w.isbn ? 4 : 0) +
      (w.coverUrl ? 2 : 0) +
      (w.year ? 1 : 0) +
      ((w.tags || []).length ? 1 : 0) +
      (w.description ? 1 : 0);
    best.set(key, score(raw) > score(prev) ? { ...prev, ...raw, title: prev.title || raw.title } : { ...raw, ...prev });
  }
  return [...best.values()];
}

export function sortWorks(works, mode = "newest") {
  const list = (works || []).slice();
  list.sort((a, b) => {
    const ay = Number(a.year) || 0;
    const by = Number(b.year) || 0;
    if (mode === "oldest") return ay - by || String(a.title).localeCompare(b.title);
    if (mode === "title") return String(a.title).localeCompare(b.title);
    return by - ay || String(a.title).localeCompare(b.title);
  });
  return list;
}

export function findLibraryMatch(work, books) {
  const isbn = normalizeIsbn(work.isbn13 || work.isbn || "");
  const codes = new Set([isbn.isbn, isbn.isbn13, isbn.isbn10, work.isbn, work.isbn13, work.isbn10].filter(Boolean));
  if (codes.size) {
    const byIsbn = (books || []).find((b) =>
      [b.isbn, b.isbn13, b.isbn10].filter(Boolean).some((code) => codes.has(code) || codes.has(normalizeIsbn(code).isbn))
    );
    if (byIsbn) return byIsbn;
  }
  const title = normalizeTitle(work.title);
  const author = normalizeAuthor((work.authors || [])[0] || "");
  if (!title) return null;
  return (
    (books || []).find((b) => {
      if (normalizeTitle(b.title) !== title) return false;
      if (!author) return true;
      const hay = normalizeAuthor(authorsText(b));
      return hay.includes(author) || author.includes(normalizeAuthor((b.authors || [])[0] || ""));
    }) || null
  );
}

export function libraryBadge(match) {
  if (!match) return { id: "missing", label: "Not in library" };
  if (match.ownership === "wishlist") return { id: "wishlist", label: "Wishlist" };
  if (match.readingStatus === "reading") return { id: "reading", label: "Reading" };
  if (match.readingStatus === "read") return { id: "read", label: "Read" };
  if (match.readingStatus === "tbr") return { id: "tbr", label: "TBR" };
  if (match.readingStatus === "dnf") return { id: "dnf", label: "DNF" };
  return { id: "shelf", label: "On Shelf" };
}

export function annotateWorks(works, books) {
  return (works || []).map((work) => {
    const match = findLibraryMatch(work, books);
    return { ...work, matchId: match ? match.id : "", badge: libraryBadge(match) };
  });
}

function tagSet(book) {
  return new Set((book.tags || []).map((t) => String(t).toLowerCase().trim()).filter(Boolean));
}

export function subjectOverlap(source, candidate) {
  const a = tagSet(source);
  return [...tagSet(candidate)].filter((t) => a.has(t)).length;
}

export function scoreSimilar(source, candidate) {
  if (!candidate || !candidate.title) return -1;
  if (normalizeTitle(source.title) === normalizeTitle(candidate.title)) return -1;
  const sourceIsbn = normalizeIsbn(source.isbn13 || source.isbn || "").isbn;
  const candIsbn = normalizeIsbn(candidate.isbn13 || candidate.isbn || "").isbn;
  if (sourceIsbn && candIsbn && sourceIsbn === candIsbn) return -1;
  let score = subjectOverlap(source, candidate) * 5;
  const sourceAuthor = normalizeAuthor((source.authors || [])[0] || "");
  const candAuthor = normalizeAuthor((candidate.authors || [])[0] || "");
  if (sourceAuthor && candAuthor && sourceAuthor === candAuthor) score += 1;
  if (candidate.year && source.year && Math.abs(Number(candidate.year) - Number(source.year)) <= 8) score += 1;
  score += Math.min(3, Math.log10((Number(candidate.editionCount) || 1) + 1));
  if (Number(candidate.rating) > 0) score += Number(candidate.rating) / 2;
  if (!score && (candidate.tags || []).length) score = 0.5;
  return score;
}

export function rankSimilar(source, candidates, { limit = 12 } = {}) {
  return (candidates || [])
    .map((book) => ({ book, score: scoreSimilar(source, book) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || String(a.book.title).localeCompare(b.book.title))
    .slice(0, limit)
    .map((row) => ({
      ...row.book,
      similarScore: row.score,
      similarReason: similarReason(source, row.book),
    }));
}

export function similarReason(source, candidate) {
  const shared = [...tagSet(candidate)].filter((t) => tagSet(source).has(t)).slice(0, 2);
  if (shared.length) return "Shares " + shared.join(" and ");
  if (normalizeAuthor((source.authors || [])[0]) === normalizeAuthor((candidate.authors || [])[0])) {
    return "Same author, different shelf mood";
  }
  return "Close in theme to " + (source.title || "this book");
}

export function shelfTbrLike(source, books) {
  return rankSimilar(
    source,
    (books || []).filter((b) => b.id !== source.id && (b.readingStatus === "tbr" || b.readingStatus === "none") && b.ownership !== "wishlist"),
    { limit: 6 }
  ).map((book) => ({ ...book, similarReason: book.similarReason || "Already on your TBR", onTbr: true }));
}

export function splitRecommendations(source, discoveries, books) {
  const annotated = annotateWorks(discoveries, books);
  const tbr = shelfTbrLike(source, books);
  const tbrIds = new Set(tbr.map((b) => b.matchId || b.id));
  return {
    onTbr: tbr,
    discoveries: annotated.filter((b) => !b.matchId || !tbrIds.has(b.matchId)),
  };
}

export function bookFromWork(work, extras = {}) {
  return blankBook({
    title: work.title || "",
    authors: work.authors || [],
    isbn: work.isbn || work.isbn13 || "",
    isbn10: work.isbn10 || "",
    isbn13: work.isbn13 || "",
    coverUrl: work.coverUrl || "",
    year: work.year || "",
    tags: work.tags || [],
    description: work.description || "",
    workKey: work.workKey || "",
    source: work.source || "discover",
    ...extras,
  });
}

export function cacheId(kind, key) {
  const normalized = normalizeAuthor(key) || String(key || "").toLowerCase().trim();
  return kind + ":" + normalized;
}
