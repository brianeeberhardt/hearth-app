export const FORMATS = ["Hardcover", "Paperback", "Kindle / Ebook", "Audiobook", "Special Edition"];
export const OWNERSHIPS = [
  { id: "owned", label: "Owned" },
  { id: "borrowed", label: "Borrowed from friend" },
  { id: "wishlist", label: "Wishlist" },
];
export const READING = [
  { id: "tbr", label: "TBR" },
  { id: "reading", label: "Reading" },
  { id: "read", label: "Read" },
  { id: "dnf", label: "DNF" },
  { id: "none", label: "Not set" },
];
export const FILTERS = [
  { id: "owned", label: "Owned" },
  { id: "all", label: "All" },
  { id: "tbr", label: "TBR" },
  { id: "reading", label: "Reading" },
  { id: "read", label: "Read" },
  { id: "dnf", label: "DNF" },
  { id: "wishlist", label: "Wishlist" },
  { id: "series", label: "Series" },
];
export const SORTS = [
  { id: "updated", label: "Recently updated" },
  { id: "title", label: "Title" },
  { id: "author", label: "Author" },
  { id: "added", label: "Date added" },
  { id: "year", label: "Year" },
  { id: "rating", label: "Rating" },
];

export const uid = () =>
  crypto.randomUUID ? crypto.randomUUID() : "id-" + Date.now() + "-" + Math.random().toString(16).slice(2);

export const today = () => new Date().toISOString().slice(0, 10);

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

export function isbnDigits(raw) {
  return String(raw || "").replace(/[^0-9Xx]/g, "").toUpperCase();
}

export function isbn10to13(isbn10) {
  const core = "978" + isbn10.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 === 0 ? 1 : 3);
  const check = (10 - (sum % 10)) % 10;
  return core + String(check);
}

export function isbn13to10(isbn13) {
  if (!isbn13.startsWith("978")) return "";
  const core = isbn13.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(core[i]) * (10 - i);
  const r = (11 - (sum % 11)) % 11;
  return core + (r === 10 ? "X" : String(r));
}

export function validIsbn10(n) {
  if (!/^\d{9}[\dX]$/.test(n)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const v = n[i] === "X" ? 10 : Number(n[i]);
    sum += v * (10 - i);
  }
  return sum % 11 === 0;
}

export function validIsbn13(n) {
  if (!/^\d{13}$/.test(n)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += Number(n[i]) * (i % 2 === 0 ? 1 : 3);
  return sum % 10 === 0;
}

export function normalizeIsbn(raw) {
  const n = isbnDigits(raw);
  if (n.length === 10 && validIsbn10(n)) {
    return { isbn: isbn10to13(n), isbn10: n, isbn13: isbn10to13(n), ok: true };
  }
  if (n.length === 13 && validIsbn13(n)) {
    return { isbn: n, isbn10: isbn13to10(n), isbn13: n, ok: true };
  }
  if (n.length === 10 || n.length === 13) {
    return { isbn: n, isbn10: n.length === 10 ? n : "", isbn13: n.length === 13 ? n : "", ok: false };
  }
  return { isbn: n, isbn10: "", isbn13: "", ok: false };
}

export function looksLikeIsbn(raw) {
  const n = isbnDigits(raw);
  return n.length === 10 || n.length === 12 || n.length === 13;
}

export function barcodeToIsbn(raw) {
  let n = isbnDigits(raw);
  if (n.length === 12) n = "0" + n;
  return normalizeIsbn(n);
}

export function blankBook(overrides = {}) {
  return {
    id: uid(),
    title: "",
    authors: [],
    isbn: "",
    isbn10: "",
    isbn13: "",
    coverUrl: "",
    coverDataUrl: "",
    year: "",
    publisher: "",
    pageCount: "",
    tags: [],
    format: "Paperback",
    location: "",
    seriesName: "",
    seriesNumber: "",
    conditionNotes: "",
    ownership: "owned",
    readingStatus: "tbr",
    progressPage: "",
    progressPercent: "",
    dateFinished: "",
    rating: 0,
    favorite: false,
    review: "",
    notes: "",
    quotes: [],
    readHistory: [],
    description: "",
    workKey: "",
    googleId: "",
    dateAdded: today(),
    source: "manual",
    isSample: false,
    updatedAt: Date.now(),
    ...overrides,
  };
}

export function blankPerson(overrides = {}) {
  return {
    id: uid(),
    name: "",
    phone: "",
    notes: "",
    favorite: false,
    createdAt: Date.now(),
    ...overrides,
  };
}

export function blankLoan(overrides = {}) {
  return {
    id: uid(),
    bookId: "",
    personId: "",
    direction: "out",
    checkoutDate: today(),
    dueDate: "",
    returnedDate: "",
    notes: "",
    status: "active",
    ...overrides,
  };
}

export function defaultSettings() {
  return {
    yearlyGoal: 24,
    sort: "updated",
    sampleLoaded: false,
    migratedFrom: "",
    batchTarget: "tbr",
    aiEndpoint: "",
    aiModel: "gpt-4o-mini",
  };
}

export function authorsText(book) {
  return (book.authors || []).filter(Boolean).join(", ");
}

export function seriesText(book) {
  if (!book.seriesName) return "";
  return book.seriesNumber ? `${book.seriesName} #${book.seriesNumber}` : book.seriesName;
}

export function daysBetween(from, to = today()) {
  if (!from) return 0;
  const a = new Date(from + "T00:00:00");
  const b = new Date(to + "T00:00:00");
  return Math.round((b - a) / 86400000);
}

export function isOverdue(loan, on = today()) {
  const day = typeof on === "string" ? on : today();
  return loan.status === "active" && loan.dueDate && loan.dueDate < day;
}

export function activeLoanForBook(loans, bookId) {
  return (loans || []).find((l) => l.bookId === bookId && l.status === "active") || null;
}

export function activeLoansForPerson(loans, personId) {
  return (loans || []).filter((l) => l.personId === personId && l.status === "active");
}

export function loanHistoryForPerson(loans, personId) {
  return (loans || [])
    .filter((l) => l.personId === personId)
    .sort((a, b) => String(b.checkoutDate).localeCompare(String(a.checkoutDate)));
}

export function migrateLegacyBook(raw) {
  const status = raw.status || "owned";
  const book = blankBook({
    id: raw.id || uid(),
    title: raw.title || "",
    authors: Array.isArray(raw.authors) ? raw.authors : String(raw.authors || "").split(",").map((s) => s.trim()).filter(Boolean),
    isbn: raw.isbn || "",
    coverUrl: raw.coverUrl || "",
    coverDataUrl: raw.coverDataUrl || "",
    year: raw.year || "",
    tags: raw.subjects || (raw.vibe ? String(raw.vibe).split(",").map((s) => s.trim()).filter(Boolean) : []),
    notes: raw.notes || "",
    location: raw.location || "",
    dateFinished: raw.dateRead || "",
    dateAdded: raw.dateAdded || today(),
    source: raw.source || "migrated",
    updatedAt: raw.updatedAt || Date.now(),
  });
  const isbn = normalizeIsbn(book.isbn);
  book.isbn = isbn.isbn || book.isbn;
  book.isbn10 = isbn.isbn10;
  book.isbn13 = isbn.isbn13;
  if (status === "wishlist") {
    book.ownership = "wishlist";
    book.readingStatus = "none";
  } else if (status === "reading") {
    book.ownership = "owned";
    book.readingStatus = "reading";
  } else if (status === "read") {
    book.ownership = "owned";
    book.readingStatus = "read";
  } else {
    book.ownership = "owned";
    book.readingStatus = raw.dateRead ? "read" : "tbr";
  }
  return { book, loanedTo: status === "loaned" ? raw.loanedTo || "" : "", loanedAt: raw.loanedAt || "" };
}

export function matchesQuery(book, q, extras = "") {
  if (!q) return true;
  const hay = [
    book.title,
    authorsText(book),
    book.isbn,
    book.isbn10,
    book.isbn13,
    book.publisher,
    book.location,
    book.seriesName,
    book.format,
    (book.tags || []).join(" "),
    book.notes,
    book.review,
    book.description,
    book.conditionNotes,
    (book.quotes || []).map((q) => q.text).join(" "),
    extras,
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(q.toLowerCase());
}

export function filterBooks(books, { filter = "owned", q = "", loans = [], people = [] } = {}) {
  const peopleById = Object.fromEntries((people || []).map((p) => [p.id, p]));
  return (books || []).filter((book) => {
    const loan = activeLoanForBook(loans, book.id);
    const person = loan ? peopleById[loan.personId] : null;
    if (!matchesQuery(book, q, person ? person.name : "")) return false;
    if (filter === "all") return true;
    if (filter === "owned") return book.ownership === "owned";
    if (filter === "wishlist") return book.ownership === "wishlist";
    if (filter === "tbr") return book.readingStatus === "tbr" && book.ownership !== "wishlist";
    if (filter === "reading") return book.readingStatus === "reading";
    if (filter === "read") return book.readingStatus === "read";
    if (filter === "dnf") return book.readingStatus === "dnf";
    return true;
  });
}

export function sortBooks(books, sort = "updated") {
  const list = books.slice();
  const author = (b) => authorsText(b).toLowerCase();
  list.sort((a, b) => {
    if (sort === "title") return a.title.localeCompare(b.title);
    if (sort === "author") return author(a).localeCompare(author(b)) || a.title.localeCompare(b.title);
    if (sort === "added") return String(b.dateAdded).localeCompare(String(a.dateAdded));
    if (sort === "year") return String(b.year || "").localeCompare(String(a.year || ""));
    if (sort === "rating") return (b.rating || 0) - (a.rating || 0) || a.title.localeCompare(b.title);
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });
  return list;
}

export function pickTonight(books, { mood = "", genre = "", maxPages = "", loans = [] } = {}) {
  const moodWords = String(mood || "")
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2);
  const extra = {
    magical: "fantasy magic witch wizard fairy myth dragon spell",
    cozy: "cozy comfort warm cottage tea",
    dark: "dark grim horror gothic",
    funny: "funny humor comedy witty",
    space: "space science future ai",
    quiet: "quiet literary gentle",
  };
  let words = [...moodWords];
  moodWords.forEach((w) => {
    if (extra[w]) words.push(...extra[w].split(" "));
  });
  const genreQ = String(genre || "").toLowerCase().trim();
  const max = Number(maxPages) || 0;
  const pool = (books || []).filter((b) => {
    if (b.ownership === "wishlist") return false;
    if (b.readingStatus === "read" || b.readingStatus === "dnf") return false;
    if (activeLoanForBook(loans, b.id)) return false;
    if (genreQ && !(b.tags || []).join(" ").toLowerCase().includes(genreQ) && !(b.seriesName || "").toLowerCase().includes(genreQ)) {
      return false;
    }
    if (max && Number(b.pageCount) && Number(b.pageCount) > max) return false;
    return b.readingStatus === "tbr" || b.readingStatus === "reading" || b.readingStatus === "none";
  });
  if (!pool.length) return [];
  const scored = pool.map((b) => {
    const hay = [b.title, authorsText(b), (b.tags || []).join(" "), b.notes, b.seriesName].join(" ").toLowerCase();
    let s = b.readingStatus === "reading" ? 1 : 2;
    words.forEach((w) => {
      if (hay.includes(w)) s += 3;
    });
    if (b.favorite) s += 1;
    return { b, s };
  });
  scored.sort((a, b) => b.s - a.s);
  const top = scored[0].s;
  const best = scored.filter((x) => x.s === top || (words.length === 0 && genreQ === "" && !max));
  const pickFrom = words.length || genreQ || max ? scored.filter((x) => x.s >= Math.max(2, top - 2)) : scored;
  const chosen = (pickFrom.length ? pickFrom : best)[Math.floor(Math.random() * (pickFrom.length ? pickFrom.length : best.length))];
  return chosen ? [chosen.b, ...scored.filter((x) => x.b.id !== chosen.b.id).slice(0, 4).map((x) => x.b)] : [];
}

export function computeStats(books, loans, year = new Date().getFullYear()) {
  const owned = books.filter((b) => b.ownership === "owned");
  const loanedOut = loans.filter((l) => l.status === "active" && l.direction === "out");
  const borrowedIn = loans.filter((l) => l.status === "active" && l.direction === "in");
  const overdue = loans.filter((l) => isOverdue(l));
  const readYear = books.filter((b) => b.readingStatus === "read" && String(b.dateFinished || "").startsWith(String(year)));
  const pagesRead = books
    .filter((b) => b.readingStatus === "read")
    .reduce((n, b) => n + (Number(b.pageCount) || 0), 0);
  const rated = books.filter((b) => Number(b.rating) > 0);
  const avgRating = rated.length ? rated.reduce((n, b) => n + Number(b.rating), 0) / rated.length : 0;
  const countMap = (items, keyFn) => {
    const map = new Map();
    items.forEach((item) => {
      const keys = keyFn(item);
      (Array.isArray(keys) ? keys : [keys]).filter(Boolean).forEach((k) => map.set(k, (map.get(k) || 0) + 1));
    });
    return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  return {
    owned: owned.length,
    all: books.length,
    tbr: books.filter((b) => b.readingStatus === "tbr" && b.ownership !== "wishlist").length,
    reading: books.filter((b) => b.readingStatus === "reading").length,
    read: books.filter((b) => b.readingStatus === "read").length,
    dnf: books.filter((b) => b.readingStatus === "dnf").length,
    wishlist: books.filter((b) => b.ownership === "wishlist").length,
    loanedOut: loanedOut.length,
    borrowedIn: borrowedIn.length,
    overdue: overdue.length,
    readThisYear: readYear.length,
    pagesRead,
    avgRating,
    ratedCount: rated.length,
    topAuthors: countMap(owned, (b) => b.authors || []).slice(0, 5),
    topGenres: countMap(owned, (b) => b.tags || []).slice(0, 5),
    favorites: books.filter((b) => b.favorite).length,
  };
}

export function reminderText(personName, bookTitle) {
  const name = personName || "there";
  const title = bookTitle || "the book";
  return `Hey ${name}, just checking in on ${title} whenever you're done with it!`;
}

export function smsHref(phone, body) {
  const text = encodeURIComponent(body);
  const digits = String(phone || "").replace(/[^\d+]/g, "");
  if (digits) return `sms:${digits}&body=${text}`;
  return `sms:&body=${text}`;
}

export function progressLabel(book) {
  if (book.readingStatus !== "reading") return "";
  if (book.progressPercent !== "" && book.progressPercent != null) return `${book.progressPercent}%`;
  if (book.progressPage && book.pageCount) return `p. ${book.progressPage} / ${book.pageCount}`;
  if (book.progressPage) return `p. ${book.progressPage}`;
  return "Reading";
}

export function normalizeBook(raw = {}) {
  const book = blankBook({ ...raw, id: raw.id || uid() });
  if (book.format === "Ebook") book.format = "Kindle / Ebook";
  book.quotes = Array.isArray(raw.quotes) ? raw.quotes : [];
  book.readHistory = Array.isArray(raw.readHistory) ? raw.readHistory : [];
  book.authors = Array.isArray(book.authors) ? book.authors : [];
  book.tags = Array.isArray(book.tags) ? book.tags : [];
  return book;
}

export function readCount(book) {
  const history = Array.isArray(book?.readHistory) ? book.readHistory.length : 0;
  if (history) return history;
  return book?.readingStatus === "read" ? 1 : 0;
}

export function clampRating(n) {
  const v = Math.round(Number(n) * 2) / 2;
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(5, v);
}
