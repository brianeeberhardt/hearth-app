import {
  FILTERS,
  FORMATS,
  OWNERSHIPS,
  READING,
  SORTS,
  activeLoanForBook,
  activeLoansForPerson,
  authorsText,
  barcodeToIsbn,
  blankBook,
  blankLoan,
  blankPerson,
  clampRating,
  computeStats,
  daysBetween,
  defaultSettings,
  esc,
  filterBooks,
  isOverdue,
  loanHistoryForPerson,
  looksLikeIsbn,
  normalizeIsbn,
  pickTonight,
  progressLabel,
  readCount,
  reminderText,
  seriesText,
  smsHref,
  sortBooks,
  today,
  uid,
} from "./js/model.js";
import {
  clearSampleBooks,
  deleteBook,
  deletePerson,
  loadLibrary,
  replaceLibrary,
  saveBook,
  saveLoan,
  savePerson,
  saveSettings,
  readCache,
  writeCache,
} from "./js/db.js";
import { fetchAuthorBibliography, fetchSimilarCatalog, fetchSynopsis, lookupIsbn, searchCatalog } from "./js/catalog.js";
import {
  annotateWorks,
  bookFromWork,
  cacheId,
  rankSimilar,
  sortWorks,
  splitRecommendations,
} from "./js/discover.js";
import { coverSrc, placeholderCover } from "./js/covers.js";
import { booksToCsv, csvToBooks, detectCsvKind, downloadFile, importCsvIntoLibrary, makeBackup, mergeLibrary, validateBackup } from "./js/backup.js";
import { bookstoreMatch } from "./js/bookstore.js";
import { groupSeries } from "./js/series.js";
import {
  ensureFirstSeen,
  markBackupDone,
  readBackupMeta,
  shouldShowBackupNudge,
  snoozeBackupNudge,
} from "./js/backupNudge.js";
import { sampleBooks } from "./js/sample.js";
import {
  nativeDetectorAvailable,
  scanImageFile,
  scannerAvailable,
  startLiveScan,
  stopLiveScan,
  switchLiveCamera,
} from "./js/scanner.js";
import {
  askRemoteAda,
  byokReady,
  libraryContext,
  loadByok,
  localAdaAnswer,
  saveByok,
  smartFilter,
  suggestTags,
  whyYouMightLike,
} from "./js/ada.js";
import { playSplash } from "./js/splash.js";
import { fileToCoverDataUrl, identifyCover, resizeCoverPhoto } from "./js/coverScan.js";
import { helpSheetHtml } from "./js/help.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const S = {
  view: "home",
  filter: "owned",
  q: "",
  books: [],
  people: [],
  loans: [],
  settings: defaultSettings(),
  draft: null,
  active: null,
  hits: [],
  addTab: "scan",
  tonight: null,
  batch: false,
  queue: [],
  scanning: false,
  authorPack: null,
  authorSort: "newest",
  similarPack: null,
  lastAdded: null,
  lovedPrompt: null,
  resumeAdd: false,
  location: "",
  format: "",
  editingQuoteId: "",
  bookstore: false,
  checkHit: null,
  coverSnap: "",
  coverQuery: "",
};

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  t.classList.remove("actionable");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("show"), 2400);
}

function searchPlaceholder(view) {
  if (view === "loans") return "Search loans by title or friend…";
  if (view === "people") return "Search people…";
  return "Search title, author, series, room, quote…";
}

function personById(id) {
  return S.people.find((p) => p.id === id) || null;
}

function bookById(id) {
  return S.books.find((b) => b.id === id) || null;
}

function coverImg(book, cls = "") {
  const src = coverSrc(book);
  const fallback = placeholderCover(book.title, authorsText(book));
  return `<img class="${cls}" src="${esc(src)}" alt="" data-fallback="${esc(fallback)}" onerror="this.onerror=null;this.src=this.dataset.fallback" />`;
}

function statusBadge(book) {
  const loan = activeLoanForBook(S.loans, book.id);
  if (loan) {
    const person = personById(loan.personId);
    const overdue = isOverdue(loan);
    return `<span class="badge ${overdue ? "bad" : "loan"}">${overdue ? "Overdue" : loan.direction === "in" ? "Borrowed" : esc(person?.name || "Out")}</span>`;
  }
  if (book.ownership === "wishlist") return `<span class="badge">Wish</span>`;
  if (book.readingStatus === "reading") return `<span class="badge">Reading</span>`;
  if (book.readingStatus === "read") return `<span class="badge">Read</span>`;
  if (book.readingStatus === "dnf") return `<span class="badge">DNF</span>`;
  if (book.favorite) return `<span class="badge">★</span>`;
  return "";
}

function stars(rating, interactive = false) {
  const r = Number(rating) || 0;
  let html = `<div class="stars ${interactive ? "edit" : ""}" ${interactive ? 'id="starPick"' : ""}>`;
  for (let i = 1; i <= 5; i++) {
    const fill = r >= i ? "full" : r >= i - 0.5 ? "half" : "";
    html += `<button type="button" class="star ${fill}" data-star="${i}" aria-label="${i} stars">★</button>`;
  }
  html += `</div>`;
  return html;
}

function openSheet(html) {
  $("#sheetBody").innerHTML = `<div class="handle"></div>${html}`;
  $("#sheet").classList.add("open");
  $("#sheet").setAttribute("aria-hidden", "false");
}

async function closeSheet() {
  await stopLiveScan();
  S.scanning = false;
  if (S.resumeAdd && S.hits.length) {
    S.resumeAdd = false;
    addSheet(S.batch, { keepHits: true });
    renderHits(S.hits);
    return;
  }
  S.batch = false;
  $("#sheet").classList.remove("open");
  $("#sheet").setAttribute("aria-hidden", "true");
}

function isIosHint() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = window.navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  return ios && !standalone;
}

function listedBooks() {
  const filter = S.filter === "series" ? "all" : S.filter;
  let base = filterBooks(S.books, { filter, q: "", loans: S.loans, people: S.people });
  if (S.location) base = base.filter((b) => b.location === S.location);
  if (S.format) base = base.filter((b) => b.format === S.format || (S.format === "Kindle / Ebook" && b.format === "Ebook"));
  return sortBooks(smartFilter(base, S.q, { loans: S.loans, people: S.people }), S.settings.sort);
}

function knownLocations() {
  return [...new Set(S.books.map((b) => String(b.location || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function knownFormats() {
  return [...new Set(S.books.map((b) => (b.format === "Ebook" ? "Kindle / Ebook" : String(b.format || "").trim())).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function backupBanner() {
  const meta = readBackupMeta();
  if (!shouldShowBackupNudge({ bookCount: S.books.length, ...meta })) return "";
  return `<section class="panel backup-nudge">
    <h2>A quiet backup</h2>
    <p class="hint">The shelves have grown. Save a copy to Files or iCloud Drive so this library can travel with you.</p>
    <div class="stack">
      <button class="btn" data-act="share-backup">Save backup to Files / iCloud Drive</button>
      <button class="btn ghost" data-act="snooze-backup">Remind me next week</button>
    </div>
  </section>`;
}

function seriesView(books) {
  const groups = groupSeries(books);
  if (!groups.length) {
    return emptyState("No series yet.", "Add a series name and book number on a title, and Hearth will keep the reading order.");
  }
  return groups
    .map((group) => {
      const gaps = group.gaps
        .map(
          (n) => `<button class="chip gap" data-series-gap="${esc(group.name)}:${n}">Missing #${n}</button>`
        )
        .join("");
      return `<section class="panel series-card">
        <h2>${esc(group.name)}</h2>
        <p class="hint">${esc(group.ownedLabel)} · ${esc(group.completionPct)}% · ${esc(group.progressLabel)}</p>
        ${gaps ? `<div class="chips-line">${gaps}</div>` : ""}
        <div class="list">${group.books.map((b) => bookRow(b, `${b.seriesNumber ? "#" + b.seriesNumber + " · " : ""}${authorsText(b)}`)).join("")}</div>
      </section>`;
    })
    .join("");
}

function bookCard(book) {
  return `<button class="book-card" data-open="${book.id}">
    <div class="cover">${coverImg(book)}${statusBadge(book)}</div>
    <h3>${esc(book.title)}</h3>
    <p>${esc(authorsText(book) || "Unknown author")}</p>
  </button>`;
}

function bookRow(book, meta) {
  return `<button class="row" data-open="${book.id}">
    <div class="mini">${coverImg(book)}</div>
    <div><h3>${esc(book.title)}</h3><p>${esc(meta || authorsText(book))}</p></div>
    <span class="chev">›</span>
  </button>`;
}

function emptyState(title, body, actions = "") {
  return `<div class="empty"><h3>${title}</h3><p>${body}</p>${actions}</div>`;
}

function renderHome() {
  const books = listedBooks();
  const stats = computeStats(S.books, S.loans);
  const hint = isIosHint()
    ? `<section class="panel"><h2>Keep Hearth on the Home Screen</h2><p class="hint">In Safari: Share → Add to Home Screen. It opens like an app and keeps working offline.</p></section>`
    : "";
  if (!S.books.length) {
    $("#home").innerHTML = `${hint}
      ${emptyState(
        "The shelves are waiting.",
        "Scan a barcode, look up an ISBN, search a title, or add a book by hand. Sample books stay separate from a real library.",
        `<div class="stack"><button class="btn" data-act="add">Scan or add a book</button><button class="btn ghost" data-act="sample">Try the sample shelf</button></div>`
      )}`;
    return;
  }

  const empty = books.length
    ? `<div class="grid">${books.map(bookCard).join("")}</div>`
    : emptyState(
        "Nothing in this view.",
        "Try another list, clear the search, or add a book.",
        `<div class="stack"><button class="btn" data-act="show-all">Show all books</button><button class="btn ghost" data-act="add">Add a book</button></div>`
      );

  const locations = knownLocations();
  const locationChips = locations.length
    ? `<div class="filters">${[`<button class="chip ${S.location ? "" : "on"}" data-location="">Any room</button>`, ...locations.map((loc) => `<button class="chip ${S.location === loc ? "on" : ""}" data-location="${esc(loc)}">${esc(loc)}</button>`)].join("")}</div>`
    : "";
  const formats = knownFormats();
  const formatChips = formats.length
    ? `<div class="filters">${[`<button class="chip ${S.format ? "" : "on"}" data-format="">Any format</button>`, ...formats.map((fmt) => `<button class="chip ${S.format === fmt ? "on" : ""}" data-format="${esc(fmt)}">${esc(fmt)}</button>`)].join("")}</div>`
    : "";
  const body = S.filter === "series" ? seriesView(listedBooks()) : empty;

  $("#home").innerHTML = `${hint}${backupBanner()}
    <section class="panel tonight">
      <h2>Tonight’s read</h2>
      <p class="hint">Ada can pull something from the TBR pile. Filter by mood, genre, or length.</p>
      <div class="mood-row">
        <input id="moodInput" type="text" placeholder="cozy, magical, short…" value="${esc(S.tonight?.mood || "")}" />
        <button class="pill gold" data-act="pick">Pick</button>
      </div>
      <div class="two tight">
        <input id="genreInput" type="text" placeholder="Genre" value="${esc(S.tonight?.genre || "")}" />
        <input id="pagesInput" type="number" inputmode="numeric" placeholder="Max pages" value="${esc(S.tonight?.maxPages || "")}" />
      </div>
    </section>
    <section class="panel">
      <h2>Ask Ada</h2>
      <p class="hint">Try “short fantasy under 350 pages”, “unread by Novik”, “overdue”, or “next in series”.</p>
      <div class="mood-row">
        <input id="adaInput" type="text" placeholder="Ask about the shelves…" value="${esc(S.q)}" />
        <button class="pill gold" data-act="ask-ada">Ask</button>
      </div>
    </section>
    <section class="stats-row">
      <div class="stat"><b>${stats.owned}</b><span>owned</span></div>
      <div class="stat"><b>${stats.reading}</b><span>reading</span></div>
      <div class="stat"><b>${stats.readThisYear}</b><span>read this year</span></div>
    </section>
    <div class="filters">${FILTERS.map((f) => `<button class="chip ${S.filter === f.id ? "on" : ""}" data-filter="${f.id}">${f.label}</button>`).join("")}</div>
    ${locationChips}
    ${formatChips}
    <div class="toolbar">
      <label class="sort">Sort
        <select id="sortSel">${SORTS.map((s) => `<option value="${s.id}" ${S.settings.sort === s.id ? "selected" : ""}>${s.label}</option>`).join("")}</select>
      </label>
      <span class="count">${books.length} ${books.length === 1 ? "book" : "books"}</span>
    </div>
    ${body}`;
}

function loanCard(loan) {
  const book = bookById(loan.bookId);
  const person = personById(loan.personId);
  if (!book) return "";
  const overdue = isOverdue(loan);
  const days = daysBetween(loan.checkoutDate);
  const who = person?.name || "Someone";
  const dir = loan.direction === "in" ? `Borrowed from ${who}` : `With ${who}`;
  return `<article class="loan-card ${overdue ? "overdue" : ""}">
    <button class="row bare" data-open="${book.id}">
      <div class="mini">${coverImg(book)}</div>
      <div>
        <h3>${esc(book.title)}</h3>
        <p>${esc(dir)} · ${days} day${days === 1 ? "" : "s"}${loan.dueDate ? ` · due ${esc(loan.dueDate)}` : ""}</p>
      </div>
      ${overdue ? `<span class="badge bad">Overdue</span>` : ""}
    </button>
    <div class="btn-row">
      ${loan.direction === "out" ? `<button class="btn ghost" data-remind="${loan.id}">Text reminder</button>` : `<span></span>`}
      <button class="btn" data-return="${loan.id}">Mark returned</button>
    </div>
  </article>`;
}

function loanMatchesQuery(loan) {
  const q = S.q.trim().toLowerCase();
  if (!q) return true;
  const book = bookById(loan.bookId);
  const person = personById(loan.personId);
  return [book?.title, authorsText(book || {}), person?.name].some((v) => String(v || "").toLowerCase().includes(q));
}

function renderLoans() {
  const active = S.loans.filter((l) => l.status === "active" && loanMatchesQuery(l));
  const out = active.filter((l) => l.direction === "out");
  const inn = active.filter((l) => l.direction === "in");
  const overdue = active.filter((l) => isOverdue(l));
  const history = S.loans.filter((l) => l.status === "returned" && loanMatchesQuery(l)).sort((a, b) => String(b.returnedDate).localeCompare(String(a.returnedDate)));
  $("#loans").innerHTML = `
    <section class="panel"><h2>Out of the house</h2><p class="hint">${out.length} loaned out · ${inn.length} borrowed from friends · ${overdue.length} overdue</p></section>
    ${overdue.length ? `<section class="panel overdue-callout"><h2>Overdue</h2><p class="hint">${overdue.length} book${overdue.length === 1 ? "" : "s"} past due. Send a reminder or mark returned.</p></section>` : ""}
    <h3 class="section-label">On loan</h3>
    ${out.length ? out.map(loanCard).join("") : `<p class="hint pad">${S.q ? "No matching loans." : "No books are out right now."}</p>`}
    <h3 class="section-label">Borrowed from friends</h3>
    ${inn.length ? inn.map(loanCard).join("") : `<p class="hint pad">Nothing borrowed in. Track a friend’s book from its page.</p>`}
    <h3 class="section-label">History</h3>
    ${
      history.length
        ? `<div class="list">${history
            .slice(0, 40)
            .map((l) => {
              const book = bookById(l.bookId);
              const person = personById(l.personId);
              return `<div class="row static"><div class="mini">${book ? coverImg(book) : ""}</div><div><h3>${esc(book?.title || "Removed book")}</h3><p>${l.direction === "in" ? "Returned to" : "Returned by"} ${esc(person?.name || "someone")} · ${esc(l.returnedDate || "")}</p></div></div>`;
            })
            .join("")}</div>`
        : `<p class="hint pad">Returned loans will land here.</p>`
    }`;
}

function renderStats() {
  const st = computeStats(S.books, S.loans);
  const goal = Number(S.settings.yearlyGoal) || 0;
  const pct = goal ? Math.min(100, Math.round((st.readThisYear / goal) * 100)) : 0;
  const bar = (label, n, total) => {
    const w = total ? Math.round((n / total) * 100) : 0;
    return `<div class="bar-row"><span>${label}</span><div class="bar"><i style="width:${w}%"></i></div><b>${n}</b></div>`;
  };
  $("#statsView").innerHTML = `
    <section class="stats-row">
      <div class="stat"><b>${st.owned}</b><span>owned</span></div>
      <div class="stat"><b>${st.loanedOut}</b><span>loaned out</span></div>
      <div class="stat"><b>${st.overdue}</b><span>overdue</span></div>
    </section>
    <section class="panel">
      <h2>${new Date().getFullYear()} reading goal</h2>
      <p class="hint">${st.readThisYear} finished · ${goal || "no"} goal</p>
      <div class="bar big"><i style="width:${pct}%"></i></div>
      <div class="mood-row" style="margin-top:12px">
        <input id="goalInput" type="number" inputmode="numeric" min="0" value="${esc(goal)}" />
        <button class="pill gold" data-act="goal">Save goal</button>
      </div>
    </section>
    <section class="panel">
      <h2>Shelves</h2>
      ${bar("TBR", st.tbr, st.all)}
      ${bar("Reading", st.reading, st.all)}
      ${bar("Read", st.read, st.all)}
      ${bar("DNF", st.dnf, st.all)}
      ${bar("Wishlist", st.wishlist, st.all)}
      ${bar("Borrowed in", st.borrowedIn, Math.max(st.all, 1))}
    </section>
    <section class="stats-row">
      <div class="stat"><b>${st.pagesRead}</b><span>pages read</span></div>
      <div class="stat"><b>${st.avgRating ? st.avgRating.toFixed(1) : "—"}</b><span>avg rating</span></div>
      <div class="stat"><b>${st.favorites}</b><span>favorites</span></div>
    </section>
    <section class="panel">
      <h2>Top authors</h2>
      ${st.topAuthors.length ? st.topAuthors.map(([n, c]) => `<div class="bar-row"><span>${esc(n)}</span><b>${c}</b></div>`).join("") : `<p class="hint">Add a few owned books to see this.</p>`}
    </section>
    <section class="panel">
      <h2>Top genres</h2>
      ${st.topGenres.length ? st.topGenres.map(([n, c]) => `<div class="bar-row"><span>${esc(n)}</span><b>${c}</b></div>`).join("") : `<p class="hint">Tags become genres here.</p>`}
    </section>`;
}

function renderPeople() {
  const cards = S.people
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => {
      const active = activeLoansForPerson(S.loans, p.id);
      const overdue = active.filter((l) => isOverdue(l)).length;
      return `<button class="person-card" data-person="${p.id}">
        <div><h3>${esc(p.name)}${p.favorite ? " ★" : ""}</h3>
        <p>${active.length} active · ${loanHistoryForPerson(S.loans, p.id).length} all-time${overdue ? ` · ${overdue} overdue` : ""}</p></div>
        ${overdue ? `<span class="badge bad">Overdue</span>` : `<span class="chev">›</span>`}
      </button>`;
    })
    .join("");
  $("#peopleView").innerHTML = `
    <section class="panel">
      <h2>People</h2>
      <p class="hint">Friends who borrow from the hearth, and anyone Amber borrows from.</p>
      <div class="mood-row"><input id="newPerson" type="text" placeholder="Name" /><button class="pill gold" data-act="add-person">Add</button></div>
    </section>
    ${S.people.length ? `<div class="list">${cards}</div>` : emptyState("No one here yet.", "Add a friend, then check a book out from its page.")}`;
}

function renderSettings() {
  const samples = S.books.filter((b) => b.isSample).length;
  const byok = loadByok();
  $("#settingsView").innerHTML = `
    <section class="panel">
      <h2>This copy of Hearth</h2>
      <p class="hint">The library lives on this device in IndexedDB. Export a backup before switching phones.</p>
      <p class="hint">${S.books.length} books · ${S.people.length} people · ${S.loans.length} loan records</p>
    </section>
    <section class="panel">
      <h2>How to Use Hearth</h2>
      <p class="hint">A short guide to adding books, bookstore checks, series, loans, Ada, quotes, and backups.</p>
      <button class="btn ghost" data-act="open-help">How to Use Hearth</button>
    </section>
    <div class="stack">
      <button class="btn" data-act="export-json">Export JSON backup</button>
      <label class="btn ghost file-btn">Import JSON<input id="importJson" type="file" accept="application/json,.json" /></label>
      <button class="btn ghost" data-act="export-csv">Export CSV</button>
      <label class="btn ghost file-btn">Import CSV<input id="importCsv" type="file" accept=".csv,text/csv" /></label>
    </div>
    <section class="panel" style="margin-top:16px">
      <h2>Ask Ada · optional AI</h2>
      <p class="hint">Hearth works without a key: Ada searches the shelf and shows catalog synopses. An OpenAI-compatible endpoint is optional. The key stays only on this device and is never packed into a backup.</p>
      ${field("Endpoint", "aiEndpoint", byok.endpoint || S.settings.aiEndpoint || "", 'placeholder="https://openrouter.ai/api/v1"')}
      ${field("Model", "aiModel", byok.model || S.settings.aiModel || "gpt-4o-mini")}
      ${field("API key", "aiKey", byok.apiKey || "", 'type="password" autocomplete="off" placeholder="Stored only on this phone"')}
      <button class="btn" data-act="save-ai">Save Ada settings</button>
      ${byok.apiKey ? `<button class="btn ghost" data-act="clear-ai">Remove key from this device</button>` : ""}
    </section>
    <section class="panel" style="margin-top:16px">
      <h2>Opening</h2>
      <p class="hint">Replay the candlelit Hearth opening whenever you want to see the books spell the name again.</p>
      <button class="btn ghost" data-act="replay-splash">Replay Opening</button>
    </section>
    <section class="panel" style="margin-top:16px">
      <h2>Sample shelf</h2>
      <p class="hint">${samples ? `${samples} sample books are on the shelf.` : "Load a small starter shelf to see how Hearth feels. It never mixes in silently."}</p>
      <div class="stack">
        <button class="btn ghost" data-act="sample">Load sample books</button>
        ${samples ? `<button class="btn bad" data-act="clear-sample">Clear sample data</button>` : ""}
      </div>
    </section>`;
}

function viewId(v) {
  return { home: "home", loans: "loans", stats: "statsView", people: "peopleView", settings: "settingsView" }[v];
}

function draw() {
  const activeLoans = S.loans.filter((l) => l.status === "active").length;
  const loansCount = $("#loansCount");
  if (loansCount) {
    loansCount.hidden = !activeLoans;
    loansCount.textContent = String(activeLoans);
  }
  $$(".nav button").forEach((b) => b.classList.toggle("on", b.dataset.view === S.view));
  $$(".screen").forEach((s) => s.classList.toggle("hidden", s.id !== viewId(S.view)));
  $("#searchWrap").classList.toggle("hidden", S.view !== "home" && S.view !== "loans" && S.view !== "people");
  $("#searchBox").placeholder = searchPlaceholder(S.view);
  if (S.view === "home") renderHome();
  if (S.view === "loans") renderLoans();
  if (S.view === "stats") renderStats();
  if (S.view === "people") renderPeople();
  if (S.view === "settings") renderSettings();
  $$("img[data-fallback]").forEach((img) => {
    const useFallback = () => {
      if (img.dataset.fallback && img.src !== img.dataset.fallback) img.src = img.dataset.fallback;
    };
    img.addEventListener("error", useFallback);
    img.addEventListener("load", () => {
      if (img.naturalWidth > 0 && img.naturalWidth < 3) useFallback();
    });
  });
}

function field(label, id, value, attrs = "") {
  return `<div class="field"><label for="${id}">${label}</label><input id="${id}" value="${esc(value ?? "")}" ${attrs} /></div>`;
}

function bookForm(book, { savingNew = false } = {}) {
  return `
    ${field("Title", "fTitle", book.title)}
    ${field("Author(s)", "fAuthors", authorsText(book), 'placeholder="Separate with commas"')}
    <div class="two">${field("ISBN", "fIsbn", book.isbn, 'inputmode="numeric"')}${field("Year", "fYear", book.year, 'inputmode="numeric"')}</div>
    <div class="two">${field("Publisher", "fPublisher", book.publisher)}${field("Pages", "fPages", book.pageCount, 'inputmode="numeric"')}</div>
    ${field("Genre / tags", "fTags", (book.tags || []).join(", "), 'placeholder="fantasy, cozy"')}
    <div class="two">
      <div class="field"><label for="fFormat">Format</label><select id="fFormat">${FORMATS.map((f) => `<option ${book.format === f || (book.format === "Ebook" && f === "Kindle / Ebook") ? "selected" : ""}>${f}</option>`).join("")}</select></div>
      ${field("Location / shelf", "fLocation", book.location, 'placeholder="Living Room" list="locationList"')}
    </div>
    <datalist id="locationList">${knownLocations().map((loc) => `<option value="${esc(loc)}"></option>`).join("")}</datalist>
    ${knownLocations().length ? `<div class="chips-line">${knownLocations().map((loc) => `<button type="button" class="chip" data-pick-location="${esc(loc)}">${esc(loc)}</button>`).join("")}</div>` : ""}
    <div class="two">${field("Series", "fSeries", book.seriesName)}${field("Book #", "fSeriesNum", book.seriesNumber, 'inputmode="decimal" placeholder="1 or 1.5"')}</div>
    ${field("Condition / edition notes", "fCondition", book.conditionNotes)}
    <div class="field"><label>Notes</label><textarea id="fNotes">${esc(book.notes)}</textarea></div>
    <div class="two">
      <div class="field"><label for="fOwn">Ownership</label><select id="fOwn">${OWNERSHIPS.map((o) => `<option value="${o.id}" ${book.ownership === o.id ? "selected" : ""}>${o.label}</option>`).join("")}</select></div>
      <div class="field"><label for="fRead">Reading</label><select id="fRead">${READING.map((o) => `<option value="${o.id}" ${book.readingStatus === o.id ? "selected" : ""}>${o.label}</option>`).join("")}</select></div>
    </div>
    <div class="field"><label>Cover photo</label><label class="btn ghost file-btn">Choose or snap a cover<input id="fCover" type="file" accept="image/*" capture="environment" /></label></div>
    <button class="btn" data-act="${savingNew ? "save-new" : "save-edit"}">${savingNew ? "Save to shelf" : "Save changes"}</button>`;
}

function readForm(book) {
  book.title = $("#fTitle").value.trim();
  book.authors = $("#fAuthors").value.split(",").map((s) => s.trim()).filter(Boolean);
  const isbn = normalizeIsbn($("#fIsbn").value);
  book.isbn = isbn.isbn || $("#fIsbn").value.trim();
  book.isbn10 = isbn.isbn10;
  book.isbn13 = isbn.isbn13;
  book.year = $("#fYear").value.trim();
  book.publisher = $("#fPublisher").value.trim();
  book.pageCount = $("#fPages").value.trim();
  book.tags = $("#fTags").value.split(",").map((s) => s.trim()).filter(Boolean);
  book.format = $("#fFormat").value;
  book.location = $("#fLocation").value.trim();
  book.seriesName = $("#fSeries").value.trim();
  book.seriesNumber = $("#fSeriesNum").value.trim();
  book.conditionNotes = $("#fCondition").value.trim();
  book.notes = $("#fNotes") ? $("#fNotes").value.trim() : book.notes;
  book.ownership = $("#fOwn").value;
  book.readingStatus = $("#fRead").value;
  return book;
}

async function fileToDataUrl(file) {
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.readAsDataURL(file);
  });
}

async function compressImage(file, max = 1200, quality = 0.72) {
  const data = await fileToDataUrl(file);
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = data;
  });
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

function bookstoreBannerHtml(match, candidate) {
  const book = match.book;
  if (match.kind === "owned") {
    const loan = activeLoanForBook(S.loans, book.id);
    const person = loan ? personById(loan.personId) : null;
    return `<section class="panel check-banner owned">
      <h2>Already on your shelf</h2>
      <p class="hint">${esc(book.title)} · ${esc(READING.find((o) => o.id === book.readingStatus)?.label || book.readingStatus)}${book.location ? " · " + esc(book.location) : ""}${book.rating ? " · " + esc(book.rating) + "★" : ""}</p>
      ${loan ? `<p class="hint">Currently with ${esc(person?.name || "someone")}.</p>` : ""}
      <button class="btn ghost" data-open="${book.id}">Open this book</button>
    </section>`;
  }
  if (match.kind === "wishlist" || match.kind === "tbr") {
    return `<section class="panel check-banner wish">
      <h2>${match.kind === "wishlist" ? "Already on your Wishlist" : "Already on your TBR"}</h2>
      <p class="hint">${esc(book.title)}</p>
      <button class="btn" data-act="check-own" data-id="${book.id}">Move to Owned / Shelf</button>
    </section>`;
  }
  S.draft = { ...blankBook(), ...candidate };
  return `<section class="panel check-banner missing">
    <h2>Not in your library yet</h2>
    <p class="hint">${esc(candidate.title || candidate.isbn || "Unknown title")}</p>
    <div class="btn-row">
      <button class="btn" data-act="check-add-shelf">Add to Shelf</button>
      <button class="btn ghost" data-act="check-add-wish">Add to Wishlist</button>
    </div>
  </section>`;
}

async function showBookstoreBanner(candidate) {
  const match = bookstoreMatch(candidate, S.books);
  S.checkHit = { match, candidate };
  const box = $("#checkBanner") || $("#hits");
  if (box) box.innerHTML = bookstoreBannerHtml(match, candidate);
}

async function runBookstoreCheck(raw) {
  const value = String(raw || "").trim();
  if (!value) return toast("Scan or type an ISBN or title.");
  const local = bookstoreMatch(looksLikeIsbn(value) ? { isbn: barcodeToIsbn(value).isbn || value, title: value } : { title: value }, S.books);
  if (local.kind !== "missing") return showBookstoreBanner(local.book);
  try {
    toast("Checking catalogs…");
    if (looksLikeIsbn(value)) {
      const book = await lookupIsbn(barcodeToIsbn(value).isbn || value);
      return showBookstoreBanner(book || { title: value, isbn: value });
    }
    const hits = await searchCatalog(value, "", value);
    return showBookstoreBanner(hits[0] || { title: value });
  } catch (err) {
    toast(err.message || "Could not check that book.");
  }
}

function confirmReturn(loanId) {
  const loan = S.loans.find((l) => l.id === loanId);
  const book = bookById(loan?.bookId);
  if (!loan || !book) return;
  openSheet(`<div class="sheet-head"><h2>Mark returned?</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    <p class="hint">${esc(book.title)}${book.location ? ` · Put back on: ${esc(book.location)}` : ""}</p>
    <button class="btn" data-act="confirm-return" data-id="${loan.id}">Mark returned</button>
    <button class="btn ghost" data-act="close">Not yet</button>`);
}

async function addSeriesGap(token) {
  const [seriesName, num] = String(token || "").split(":");
  if (!seriesName || !num) return;
  const existing = S.books.find((b) => b.seriesName === seriesName && String(b.seriesNumber) === String(num));
  if (existing) return openBook(existing.id);
  const book = blankBook({
    title: `${seriesName} #${num}`,
    seriesName,
    seriesNumber: String(num),
    ownership: "owned",
    readingStatus: "tbr",
    source: "series-gap",
  });
  await saveBook(book);
  S.books.unshift(book);
  toast(`Added ${seriesName} #${num} to TBR`);
  draw();
}

function addSheet(batch = false, { keepHits = false, bookstore = false } = {}) {
  S.draft = blankBook();
  if (!keepHits) S.hits = [];
  S.bookstore = bookstore;
  S.checkHit = null;
  S.addTab = bookstore ? "check" : batch ? "batch" : keepHits ? "isbn" : "scan";
  S.batch = batch;
  if (!batch && !keepHits) S.queue = [];
  openSheet(`
    <div class="sheet-head"><h2>${bookstore ? "Bookstore Check" : batch ? "Batch scan" : "Add a book"}</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    <div class="tabs">
      ${[
        ["check", "Check"],
        ["scan", "Scan"],
        ["coverscan", "Scan Cover"],
        ["batch", "Batch"],
        ["isbn", "ISBN"],
        ["search", "Search"],
        ["cover", "Cover"],
        ["manual", "Manual"],
      ]
        .map(([id, label]) => `<button class="tab ${S.addTab === id ? "on" : ""}" data-addtab="${id}">${label}</button>`)
        .join("")}
    </div>
    <div id="addPane"></div>
    <div id="hits" class="results"></div>
    <div id="queueBox"></div>`);
  renderAddPane();
}

function renderQueue() {
  const box = $("#queueBox");
  if (!box) return;
  if (!S.queue.length) {
    box.innerHTML = S.batch ? `<p class="hint">Scanned books wait here until you shelve the batch.</p>` : "";
    return;
  }
  box.innerHTML = `<h3 class="section-label">Queue · ${S.queue.length}</h3>
    <div class="list">${S.queue.map((b, i) => `<div class="row static"><div class="mini">${coverImg(b)}</div><div><h3>${esc(b.title || b.isbn)}</h3><p>${esc(authorsText(b) || b.isbn)}</p></div><button class="chip" data-unqueue="${i}">Remove</button></div>`).join("")}</div>
    <div class="btn-row">
      <button class="btn" data-act="shelve-queue">Add to shelf</button>
      <button class="btn ghost" data-act="tbr-queue">Add to TBR</button>
    </div>`;
}

function renderAddPane() {
  $$("[data-addtab]").forEach((t) => t.classList.toggle("on", t.dataset.addtab === S.addTab));
  const pane = $("#addPane");
  if (!pane) return;
  S.batch = S.addTab === "batch";
  if (S.addTab === "check") {
    S.bookstore = true;
    pane.innerHTML = `<p class="hint">Scan a barcode, snap the front cover, or type an ISBN or title. Hearth will say whether it is already on the shelf before you add anything.</p>
      <div id="liveScan" class="scanner"></div>
      <button class="btn" data-act="live-scan">${S.scanning ? "Scanning…" : "Start camera"}</button>
      <label class="btn ghost file-btn">Snap Cover<input id="coverScanFile" type="file" accept="image/*" capture="environment" /></label>
      ${field("ISBN or title", "checkQuery", S.coverQuery || "", 'placeholder="ISBN or title"')}
      <button class="btn ghost" data-act="bookstore-check">Check this book</button>
      <p class="hint" id="coverScanStatus"></p>
      <div id="coverScanPreview"></div>
      <div id="checkBanner"></div>`;
  } else if (S.addTab === "coverscan") {
    S.bookstore = false;
    pane.innerHTML = `<p class="hint">Point the rear camera at the front cover. Hearth will read the title and search the catalog, even for vintage books with no barcode.</p>
      <label class="btn file-btn">Snap Cover<input id="coverScanFile" type="file" accept="image/*" capture="environment" /></label>
      <label class="btn ghost file-btn">Upload cover photo<input id="coverScanUpload" type="file" accept="image/*" /></label>
      <div id="coverScanPreview"></div>
      <p class="hint" id="coverScanStatus">Snap a cover to begin.</p>
      ${field("Detected from cover", "coverQuery", S.coverQuery || "", 'placeholder="Title and author"')}
      <button class="btn ghost" data-act="cover-search">Search this cover</button>`;
  } else if (S.addTab === "scan" || S.addTab === "batch") {
    S.bookstore = false;
    pane.innerHTML = `<p class="hint">${S.batch ? "Scan several books in a row. Each hit joins the queue." : "Live camera, a photo of the barcode, or type the ISBN if the camera is fussy."}</p>
      <div id="liveScan" class="scanner"></div>
      <button class="btn" data-act="live-scan">${S.scanning ? "Scanning…" : "Start camera"}</button>
      <button class="btn ghost" data-act="switch-cam">Switch camera</button>
      <button class="btn ghost" data-act="open-cover-scan">Scan Cover</button>
      <label class="btn ghost file-btn">Photograph barcode<input id="barcodeFile" type="file" accept="image/*" capture="environment" /></label>
      <label class="btn ghost file-btn">Upload barcode photo<input id="barcodeUpload" type="file" accept="image/*" /></label>
      <p class="hint" id="scanStatus">${scannerAvailable() ? (nativeDetectorAvailable() ? "Using the phone barcode detector when it is available." : "Using the built-in scanner.") : "Scanner library unavailable — use ISBN lookup."}</p>`;
  } else if (S.addTab === "isbn") {
    pane.innerHTML = `${field("ISBN-10 or ISBN-13", "qi", "", 'inputmode="numeric"')}<button class="btn" data-act="lookup">Look up</button>`;
  } else if (S.addTab === "search") {
    pane.innerHTML = `${field("Title, author, or keyword", "qt", "")}${field("Author", "qa", "")}<button class="btn" data-act="search">Search catalogs</button>
      <p class="hint">Open Library first, then Google Books if the shelf needs a second opinion.</p>`;
  } else if (S.addTab === "cover") {
    pane.innerHTML = `<p class="hint">No barcode? Photograph the front cover and fill in what you know. The photo stays on this device.</p>
      <label class="btn file-btn">Photograph cover<input id="coverFile" type="file" accept="image/*" capture="environment" /></label>
      <label class="btn ghost file-btn">Upload cover photo<input id="coverUpload" type="file" accept="image/*" /></label>
      <div id="coverDraft"></div>
      ${bookForm(S.draft, { savingNew: true })}`;
  } else {
    pane.innerHTML = bookForm(S.draft, { savingNew: true });
  }
  renderQueue();
}

function discoverActions(book, { hitIndex = "" } = {}) {
  const author = (book.authors || [])[0] || "";
  return `<div class="action-bar">
    ${author ? `<button class="chip" data-research-author="${esc(author)}" type="button">Research Author</button>` : ""}
    <button class="chip" data-similar-book="${hitIndex !== "" ? "hit:" + hitIndex : esc(book.id || "")}" type="button">Books Like This</button>
  </div>`;
}

function renderHits(list) {
  S.hits = list;
  const box = $("#hits");
  if (!box) return;
  box.innerHTML = list
    .slice(0, 12)
    .map(
      (b, i) => `<div class="result-card">
        <button class="result" data-hit="${i}">${coverImg(b)}<div><h3>${esc(b.title)}</h3><p>${esc(authorsText(b))}${b.year ? " · " + esc(b.year) : ""}</p></div><span class="chip">${S.batch ? "Queue" : "Add"}</span></button>
        ${!b.coverUrl && S.coverSnap ? `<button class="btn ghost" data-use-cover="${i}">Use my cover photo</button>` : ""}
        ${discoverActions(b, { hitIndex: i })}
      </div>`
    )
    .join("");
}

function postAddSheet(book) {
  S.lastAdded = book;
  openSheet(`
    <div class="sheet-head"><h2>Shelved</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    <p class="ada">“${esc(book.title)}” is on the shelf.</p>
    ${bookRow(book, authorsText(book))}
    ${discoverActions(book)}
    <button class="btn" data-act="close">Done</button>`);
}

async function shelveBook(book, { close = true } = {}) {
  if (!book.title) {
    toast("A title is required.");
    return false;
  }
  if (book.isbn && S.books.some((b) => b.isbn && b.isbn === book.isbn && b.id !== book.id)) {
    toast("That ISBN is already on the shelf.");
    return false;
  }
  await saveBook(book);
  const i = S.books.findIndex((b) => b.id === book.id);
  if (i >= 0) S.books[i] = book;
  else S.books.unshift(book);
  if (close) {
    toast("Shelved “" + book.title + "”");
    draw();
    postAddSheet(book);
  }
  return true;
}

async function commitBook(book) {
  if (S.batch) {
    if (book.isbn && (S.queue.some((b) => b.isbn === book.isbn) || S.books.some((b) => b.isbn === book.isbn))) {
      toast("Already queued or shelved.");
      return;
    }
    S.queue.push({ ...book, id: uid(), dateAdded: today() });
    renderQueue();
    toast("Queued “" + (book.title || book.isbn) + "”");
    return;
  }
  return shelveBook(book);
}

let lastScan = "";
let lastScanAt = 0;

async function handleScanCode(code) {
  if (code === lastScan && Date.now() - lastScanAt < 2500) return;
  lastScan = code;
  lastScanAt = Date.now();
  const isbn = barcodeToIsbn(code);
  const value = isbn.isbn || code;
  if (!looksLikeIsbn(value) && !isbn.ok) {
    toast("That barcode is not an ISBN.");
    return;
  }
  toast("ISBN " + value);
  try {
    const book = await lookupIsbn(value);
    if (!book) {
      toast("No catalog hit. Add it from Cover or Manual.");
      S.draft = blankBook({ isbn: value, isbn13: isbn.isbn13, isbn10: isbn.isbn10 });
      return;
    }
    if (S.bookstore || S.addTab === "check") await showBookstoreBanner(book);
    else if (S.batch) await commitBook(book);
    else renderHits([book]);
  } catch (err) {
    toast(err.message || "Lookup failed.");
  }
}

async function openBook(id) {
  const book = bookById(id);
  if (!book) return;
  S.active = id;
  const loan = activeLoanForBook(S.loans, book.id);
  const person = loan ? personById(loan.personId) : null;
  const synopsis = book.description || "Ada is fetching a synopsis…";
  openSheet(`
    <div class="sheet-head"><h2>${esc(book.title)}</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    <div class="detail-cover">${coverImg(book, "cover-preview")}</div>
    <p class="hint center">${(book.authors || []).map((name) => `<button class="author-link" data-research-author="${esc(name)}">${esc(name)}</button>`).join(", ") || "Unknown author"}${book.year ? " · " + esc(book.year) : ""}${book.isbn ? " · " + esc(book.isbn) : ""}</p>
    ${seriesText(book) ? `<p class="ada">${esc(seriesText(book))}</p>` : ""}
    ${readCount(book) >= 2 ? `<p class="hint center"><span class="chip on">Read ${readCount(book)}×</span></p>` : ""}
    ${discoverActions(book)}
    ${
      S.lovedPrompt === book.id
        ? `<button class="loved-pill" data-similar-book="${esc(book.id)}">Loved this? See books like it</button>`
        : ""
    }
    <div class="chips-line">
      <span class="chip on">${esc(OWNERSHIPS.find((o) => o.id === book.ownership)?.label || book.ownership)}</span>
      <span class="chip">${esc(READING.find((o) => o.id === book.readingStatus)?.label || "")}</span>
      ${book.format ? `<span class="chip">${esc(book.format)}</span>` : ""}
      ${book.location ? `<span class="chip">${esc(book.location)}</span>` : ""}
    </div>
    <section class="panel synopsis"><h2>Synopsis</h2><p id="synopsisText">${esc(synopsis)}</p></section>
    <section class="panel"><h2>Why you might like this</h2><p class="hint" id="whyText">${esc(whyYouMightLike(book, S.books))}</p>
      <button class="btn ghost" data-act="ada-book">Ask Ada about this book</button>
      <button class="btn ghost" data-act="suggest-tags">Suggest tags</button>
    </section>
    ${book.readingStatus === "reading" ? `<p class="hint">${esc(progressLabel(book))}</p>
      <div class="two">${field("Page", "pPage", book.progressPage, 'inputmode="numeric"')}${field("Percent", "pPct", book.progressPercent, 'inputmode="numeric"')}</div>
      <button class="btn ghost" data-act="progress">Save progress</button>` : ""}
    ${book.readingStatus === "read" || book.readingStatus === "dnf" ? `${stars(book.rating, true)}
      <div class="field"><label>Finished / stopped</label><input id="pDate" type="date" value="${esc(book.dateFinished || "")}" /></div>
      <div class="field"><label>Review</label><textarea id="pReview">${esc(book.review)}</textarea></div>` : stars(book.rating, true)}
    <button class="btn ghost" data-act="fav">${book.favorite ? "★ Favorite" : "☆ Mark favorite"}</button>
    <div class="btn-row">
      <button class="btn ghost" data-act="to-reading">Start reading</button>
      <button class="btn ghost" data-act="to-read">Mark read</button>
    </div>
    <button class="btn ghost" data-act="to-dnf">Did not finish</button>
    <button class="btn ghost" data-act="log-reread">Log a re-read</button>
    ${
      (book.readHistory || []).length
        ? `<section class="panel"><h2>Re-reads</h2>${book.readHistory
            .map((r) => `<p class="hint">${esc(r.finishedAt || r.startedAt || "Logged")}${r.rating ? " · " + esc(r.rating) + "★" : ""}</p>`)
            .join("")}</section>`
        : ""
    }
    <section class="panel">
      <h2>Quotes & Notes</h2>
      ${(book.quotes || []).length ? book.quotes.map((q) => `<blockquote class="quote">${esc(q.text)}${q.page ? `<span class="hint"> · p. ${esc(q.page)}</span>` : ""}${q.photoDataUrl ? `<img class="quote-photo" src="${esc(q.photoDataUrl)}" alt="Page photo" />` : ""}<div class="btn-row"><button class="btn ghost" data-act="edit-quote" data-id="${esc(q.id)}">Edit quote</button><button class="btn ghost" data-act="delete-quote" data-id="${esc(q.id)}">Delete quote</button></div></blockquote>`).join("") : `<p class="hint">Save a favorite line, a page number, or a photo of the page.</p>`}
      <div class="field"><label for="quoteText">Favorite quote</label><textarea id="quoteText" placeholder="A line worth keeping">${esc((book.quotes || []).find((q) => q.id === S.editingQuoteId)?.text || "")}</textarea></div>
      ${field("Page", "quotePage", (book.quotes || []).find((q) => q.id === S.editingQuoteId)?.page || "", 'inputmode="numeric"')}
      <label class="btn ghost file-btn">Attach page photo<input id="quotePhoto" type="file" accept="image/*" capture="environment" /></label>
      <button class="btn" data-act="save-quote">${S.editingQuoteId ? "Update quote" : "Save quote"}</button>
    </section>
    <label class="btn ghost file-btn">Replace cover photo<input id="detailCover" type="file" accept="image/*" capture="environment" /></label>
    ${
      loan
        ? `<section class="panel"><h2>${loan.direction === "in" ? "Borrowed" : "Checked out"}</h2><p class="hint">${esc(person?.name || "Someone")} · since ${esc(loan.checkoutDate)}${loan.dueDate ? " · due " + esc(loan.dueDate) : ""}</p>
           <div class="field"><label>Borrower</label><select id="loanPersonEdit">${S.people.map((p) => `<option value="${p.id}" ${p.id === loan.personId ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></div>
           ${field("Due date", "editLoanDue", loan.dueDate || "", 'type="date"')}
           <button class="btn ghost" data-act="save-loan" data-id="${loan.id}">Save loan</button>
           <button class="btn" data-return="${loan.id}">Mark returned</button></section>`
        : `<section class="panel"><h2>Lending</h2>
            <div class="field"><label>Person</label><select id="loanPerson"><option value="">Choose…</option>${S.people.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></div>
            ${field("Or new name", "loanName", "")}
            <div class="two">${field("Due date", "loanDue", "", 'type="date"')}${field("Notes", "loanNotes", "")}</div>
            <div class="btn-row">
              <button class="btn" data-act="checkout-out">Lend to friend</button>
              <button class="btn ghost" data-act="checkout-in">I borrowed this</button>
            </div></section>`
    }
    ${book.notes ? `<p class="hint">${esc(book.notes)}</p>` : ""}
    <div class="stack">
      <button class="btn ghost" data-act="edit">Edit details</button>
      <button class="btn bad" data-act="delete-book">Remove from library</button>
    </div>`);
  if (!book.description) {
    const text = await fetchSynopsis(book);
    if (text) {
      book.description = text.replace(/\*\*/g, "").replace(/__/g, "");
      await saveBook(book);
      const el = $("#synopsisText");
      if (el) el.textContent = book.description;
    } else if ($("#synopsisText")) {
      $("#synopsisText").textContent = "No catalog synopsis yet. A cover photo and your own notes still keep the card useful.";
    }
  }
}

function editBook() {
  const book = bookById(S.active);
  if (!book) return;
  S.draft = { ...book, authors: [...(book.authors || [])], tags: [...(book.tags || [])] };
  openSheet(`<div class="sheet-head"><h2>Edit book</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>${bookForm(S.draft)}`);
}

function openPerson(id) {
  const p = personById(id);
  if (!p) return;
  const history = loanHistoryForPerson(S.loans, p.id);
  const available = S.books.filter((b) => b.ownership === "owned" && !activeLoanForBook(S.loans, b.id));
  openSheet(`
    <div class="sheet-head"><h2>${esc(p.name)}</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    ${field("Name", "pName", p.name)}
    ${field("Phone", "pPhone", p.phone, 'inputmode="tel"')}
    <div class="field"><label>Note</label><textarea id="pNotes">${esc(p.notes)}</textarea></div>
    <button class="btn" data-act="save-person" data-id="${p.id}">Save person</button>
    <button class="btn ghost" data-act="fav-person" data-id="${p.id}">${p.favorite ? "Unfavorite" : "Favorite"}</button>
    <section class="panel"><h2>Quick checkout</h2>
      <div class="field"><label>Owned book on the shelf</label>
        <select id="quickBook"><option value="">Choose a book…</option>${available.map((b) => `<option value="${b.id}">${esc(b.title)}</option>`).join("")}</select>
      </div>
      ${field("Due date", "quickDue", "", 'type="date"')}
      <button class="btn" data-act="quick-loan" data-id="${p.id}">Check out</button>
    </section>
    <h3 class="section-label">History</h3>
    ${
      history.length
        ? history
            .map((l) => {
              const book = bookById(l.bookId);
              return `<div class="row static"><div class="mini">${book ? coverImg(book) : ""}</div><div><h3>${esc(book?.title || "Removed")}</h3><p>${l.status === "active" ? "Out since " + esc(l.checkoutDate) : "Returned " + esc(l.returnedDate || "")}</p></div></div>`;
            })
            .join("")
        : `<p class="hint">No loans yet.</p>`
    }
    <button class="btn bad" data-act="delete-person" data-id="${p.id}">Remove person</button>`);
}

async function ensurePerson(name, id) {
  if (id) return personById(id);
  const trimmed = name.trim();
  if (!trimmed) return null;
  let p = S.people.find((x) => x.name.toLowerCase() === trimmed.toLowerCase());
  if (!p) {
    p = blankPerson({ name: trimmed });
    S.people.push(p);
    await savePerson(p);
  }
  return p;
}

async function checkout(direction) {
  const book = bookById(S.active);
  if (!book) return;
  if (direction === "out" && book.ownership !== "owned") return toast("Only owned books can be lent out.");
  const person = await ensurePerson($("#loanName")?.value || "", $("#loanPerson")?.value || "");
  if (!person) return toast("Choose or name a person.");
  if (activeLoanForBook(S.loans, book.id)) return toast("This book already has an open loan.");
  const loan = blankLoan({
    bookId: book.id,
    personId: person.id,
    direction,
    dueDate: $("#loanDue")?.value || "",
    notes: $("#loanNotes")?.value || "",
  });
  S.loans.unshift(loan);
  await saveLoan(loan);
  if (direction === "in") {
    book.ownership = "borrowed";
    await saveBook(book);
  }
  await closeSheet();
  toast(direction === "out" ? `Lent to ${person.name}` : `Borrowed from ${person.name}`);
  draw();
}

async function markReturned(loanId) {
  const loan = S.loans.find((l) => l.id === loanId);
  if (!loan) return;
  loan.status = "returned";
  loan.returnedDate = today();
  await saveLoan(loan);
  const book = bookById(loan.bookId);
  if (book && loan.direction === "in" && book.ownership === "borrowed") {
    book.ownership = "owned";
    await saveBook(book);
  }
  await closeSheet();
  toast(book?.location ? `Put back on: ${book.location}` : "Marked returned");
  draw();
}

async function remind(loanId) {
  const loan = S.loans.find((l) => l.id === loanId);
  const book = bookById(loan?.bookId);
  const person = personById(loan?.personId);
  if (!loan || !book) return;
  const body = reminderText(person?.name, book.title);
  if (navigator.share) {
    try {
      await navigator.share({ text: body, title: "Hearth reminder" });
      return;
    } catch {
      /* fall through */
    }
  }
  location.href = smsHref(person?.phone, body);
}

async function persistActive(patch) {
  const book = bookById(S.active);
  if (!book) return;
  Object.assign(book, patch);
  if (book.readingStatus === "read" && !book.dateFinished) book.dateFinished = today();
  if (book.readingStatus === "read" && !(book.readHistory || []).length) {
    book.readHistory = [{ startedAt: book.dateFinished || today(), finishedAt: book.dateFinished || today(), rating: book.rating || 0 }];
  }
  if (Number(book.rating) >= 4 || book.favorite) S.lovedPrompt = book.id;
  await saveBook(book);
  draw();
  openBook(book.id);
}

async function loadSample() {
  const existing = new Set(S.books.map((b) => b.isbn).filter(Boolean));
  let n = 0;
  for (const book of sampleBooks()) {
    if (book.isbn && existing.has(book.isbn)) continue;
    await saveBook(book);
    S.books.unshift(book);
    n++;
  }
  S.settings.sampleLoaded = true;
  await saveSettings(S.settings);
  toast(n ? `Loaded ${n} sample books` : "Sample books are already here");
  draw();
}

async function askAda(query) {
  const q = String(query || "").trim();
  if (!q) return toast("Ask Ada something about the shelves.");
  S.q = q;
  S.filter = "all";
  $("#searchBox").value = q;
  const local = localAdaAnswer(q, S);
  let answer = local;
  if (byokReady()) {
    try {
      answer = await askRemoteAda(q, libraryContext(S.books, S.loans, S.people));
    } catch (err) {
      answer = local + "\n\nAda could not reach the optional AI (" + (err.message || "network") + "). Local search still works.";
    }
  }
  if (S.view === "home") renderHome();
  openSheet(`<div class="sheet-head"><h2>Ada</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    <p class="ada">${esc(answer).replace(/\n/g, "<br>")}</p>
    <div class="list">${smartFilter(S.books, q, { loans: S.loans, people: S.people }).slice(0, 8).map((b) => bookRow(b)).join("")}</div>`);
}

function workRow(work, index, kind) {
  const missing = !work.matchId;
  return `<article class="work-card">
    <div class="row static">
      <div class="mini">${coverImg(work)}</div>
      <div>
        <h3>${esc(work.title)}</h3>
        <p>${esc(authorsText(work) || "")}${work.year ? " · " + esc(work.year) : ""}</p>
        ${work.similarReason ? `<p class="why">${esc(work.similarReason)}</p>` : ""}
      </div>
      <span class="chip ${missing ? "" : "on"}">${esc(work.badge?.label || (work.onTbr ? "Already on your TBR" : "Not in library"))}</span>
    </div>
    ${
      missing
        ? `<div class="btn-row">
            <button class="btn ghost" data-add-discover="${kind}:${index}:wishlist">Add to Wishlist</button>
            <button class="btn" data-add-discover="${kind}:${index}:tbr">Add to TBR</button>
          </div>`
        : work.matchId
          ? `<button class="btn ghost" data-open="${work.matchId}">Open in library</button>`
          : ""
    }
  </article>`;
}

async function openAuthorResearch(name) {
  const authorName = String(name || "").trim();
  if (!authorName) return toast("No author to research.");
  if (S.hits.length && $("#hits")) S.resumeAdd = true;
  openSheet(`<div class="sheet-head"><h2>${esc(authorName)}</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    <p class="hint" id="authorStatus">Looking up this author’s bibliography…</p>`);
  const id = cacheId("author", authorName);
  let pack = null;
  const cached = await readCache(id);
  if (cached && cached.value && (cached.value.works || []).length) pack = cached.value;
  if (!pack) {
    try {
      pack = await fetchAuthorBibliography(authorName);
      await writeCache(id, pack);
    } catch (err) {
      if (cached && cached.value) pack = cached.value;
      else {
        $("#authorStatus") && ($("#authorStatus").textContent = err.message || "Could not fetch this author.");
        return;
      }
    }
  }
  S.authorPack = pack;
  renderAuthorSheet();
}

function renderAuthorSheet() {
  const pack = S.authorPack;
  if (!pack) return;
  const works = annotateWorks(sortWorks(pack.works || [], S.authorSort), S.books);
  S.authorPack.view = works;
  const bio = pack.author?.bio || "Open Library has no biography on file yet.";
  openSheet(`
    <div class="sheet-head"><h2>${esc(pack.author?.name || "Author")}</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    <p class="hint">${esc(bio).slice(0, 600)}</p>
    <div class="toolbar">
      <span class="count">${works.length} works</span>
      <label class="sort">Sort
        <select id="authorSort">
          <option value="newest" ${S.authorSort === "newest" ? "selected" : ""}>Newest first</option>
          <option value="oldest" ${S.authorSort === "oldest" ? "selected" : ""}>Oldest first</option>
          <option value="title" ${S.authorSort === "title" ? "selected" : ""}>Title</option>
        </select>
      </label>
    </div>
    <div class="list">${works.map((work, i) => workRow(work, i, "author")).join("") || `<p class="hint">No publications found.</p>`}</div>`);
}

async function openSimilarBooks(book) {
  if (!book) return toast("Open a book first.");
  if (S.hits.length && $("#hits")) S.resumeAdd = true;
  S.active = book.id || S.active;
  openSheet(`<div class="sheet-head"><h2>Books like this</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    <p class="hint" id="similarStatus">Ada is looking for nearby shelves…</p>`);
  const id = cacheId("similar", book.isbn13 || book.isbn || book.title);
  let catalog = null;
  const cached = await readCache(id);
  if (cached && cached.value) catalog = cached.value;
  if (!catalog) {
    try {
      catalog = await fetchSimilarCatalog(book);
      await writeCache(id, catalog);
    } catch (err) {
      if (cached && cached.value) catalog = cached.value;
      else {
        $("#similarStatus") && ($("#similarStatus").textContent = err.message || "Could not fetch similar books.");
        return;
      }
    }
  }
  const ranked = rankSimilar(book, catalog.books || [], { limit: 14 });
  const split = splitRecommendations(book, ranked, S.books);
  S.similarPack = { source: book, subjects: catalog.subjects || [], ...split };
  renderSimilarSheet();
}

function renderSimilarSheet() {
  const pack = S.similarPack;
  if (!pack) return;
  openSheet(`
    <div class="sheet-head"><h2>Books like ${esc(pack.source.title)}</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    <p class="hint">${(pack.subjects || []).slice(0, 4).map(esc).join(" · ") || "Matched by theme and shelf mood."}</p>
    ${byokReady() ? `<button class="btn ghost" data-act="ada-similar">Ask Ada for tailored picks</button>` : ""}
    <h3 class="section-label">Already on your TBR</h3>
    ${pack.onTbr.length ? pack.onTbr.map((work, i) => workRow({ ...work, badge: { label: "Already on your TBR" }, matchId: work.id }, i, "tbr")).join("") : `<p class="hint">Nothing unread on the TBR shares this mood yet.</p>`}
    <h3 class="section-label">New discoveries</h3>
    ${pack.discoveries.length ? pack.discoveries.map((work, i) => workRow(work, i, "similar")).join("") : `<p class="hint">No new discoveries yet. Try again when the catalogs are reachable.</p>`}`);
}

async function addDiscoverBook(kind, index, dest) {
  const list = kind === "author" ? S.authorPack?.view : kind === "similar" ? S.similarPack?.discoveries : S.similarPack?.onTbr;
  const work = list && list[index];
  if (!work) return;
  if (work.matchId && bookById(work.matchId)) return openBook(work.matchId);
  const book = bookFromWork(work, {
    id: uid(),
    ownership: dest === "wishlist" ? "wishlist" : "owned",
    readingStatus: dest === "wishlist" ? "none" : "tbr",
    dateAdded: today(),
  });
  await saveBook(book);
  S.books.unshift(book);
  toast(dest === "wishlist" ? `Wishlisted “${book.title}”` : `Added “${book.title}” to TBR`);
  draw();
  if (kind === "author") renderAuthorSheet();
  else renderSimilarSheet();
}

async function enrichSimilarWithAda() {
  if (!byokReady() || !S.similarPack) return;
  toast("Ada is writing reasons…");
  try {
    const picks = [...S.similarPack.onTbr, ...S.similarPack.discoveries].slice(0, 8).map((b) => ({
      title: b.title,
      authors: b.authors,
      tags: b.tags,
    }));
    const text = await askRemoteAda(
      `Give a one-sentence spoiler-free reason Amber would like each candidate because she liked "${S.similarPack.source.title}". Return JSON only: [{"title":"...","reason":"..."}]`,
      { source: S.similarPack.source, candidates: picks, library: libraryContext(S.books, S.loans, S.people) }
    );
    const json = JSON.parse(text.replace(/```json|```/g, "").trim());
    const reasons = new Map((json || []).map((row) => [String(row.title || "").toLowerCase(), row.reason]));
    const apply = (list) =>
      list.map((book) => ({ ...book, similarReason: reasons.get(String(book.title).toLowerCase()) || book.similarReason }));
    S.similarPack.onTbr = apply(S.similarPack.onTbr);
    S.similarPack.discoveries = apply(S.similarPack.discoveries);
    renderSimilarSheet();
  } catch (err) {
    toast(err.message || "Ada could not enrich these picks. Local reasons still stand.");
  }
}

function bookForSimilar(token) {
  if (!token) return bookById(S.active) || S.lastAdded;
  if (String(token).startsWith("hit:")) return S.hits[+String(token).slice(4)] || null;
  return bookById(token) || S.hits.find((b) => b.id === token) || S.lastAdded;
}

function openHelp() {
  openSheet(helpSheetHtml());
}

async function goToBackupData() {
  await closeSheet();
  S.view = "settings";
  draw();
  requestAnimationFrame(() => {
    document.querySelector("#settingsView [data-act='export-json']")?.scrollIntoView({ block: "nearest" });
  });
}

async function onAction(act, el) {
  if (act === "close") return closeSheet();
  if (act === "open-help") return openHelp();
  if (act === "help-replay") {
    await closeSheet();
    return replayOpening();
  }
  if (act === "help-backup") return goToBackupData();
  if (act === "add") return addSheet(false);
  if (act === "bookstore") return addSheet(false, { bookstore: true });
  if (act === "bookstore-check") return runBookstoreCheck($("#checkQuery")?.value || "");
  if (act === "open-cover-scan") {
    S.addTab = "coverscan";
    return renderAddPane();
  }
  if (act === "cover-search") return searchDetectedCover($("#coverQuery")?.value || S.coverQuery);
  if (act === "check-own") {
    const book = bookById(el.dataset.id);
    if (!book) return;
    book.ownership = "owned";
    if (book.readingStatus === "none") book.readingStatus = "tbr";
    await saveBook(book);
    toast("Moved to the shelf");
    draw();
    return openBook(book.id);
  }
  if (act === "check-add-shelf" || act === "check-add-wish") {
    const book = { ...(S.draft || blankBook()), id: uid(), dateAdded: today() };
    book.ownership = act === "check-add-wish" ? "wishlist" : "owned";
    book.readingStatus = act === "check-add-wish" ? "none" : "tbr";
    return shelveBook(book);
  }
  if (act === "confirm-return") return markReturned(el.dataset.id);
  if (act === "save-quote") {
    const book = bookById(S.active);
    const text = $("#quoteText")?.value.trim();
    if (!book || !text) return toast("Write the quote first.");
    const photo = $("#quotePhoto")?.files?.[0];
    const page = $("#quotePage")?.value.trim() || "";
    if (S.editingQuoteId) {
      book.quotes = (book.quotes || []).map((q) =>
        q.id === S.editingQuoteId
          ? { ...q, text, page, photoDataUrl: photo ? undefined : q.photoDataUrl }
          : q
      );
      if (photo) {
        const compressed = await compressImage(photo);
        book.quotes = book.quotes.map((q) => (q.id === S.editingQuoteId ? { ...q, photoDataUrl: compressed } : q));
      }
      S.editingQuoteId = "";
      await saveBook(book);
      toast("Quote updated");
      return openBook(book.id);
    }
    book.quotes = [...(book.quotes || []), { id: uid(), text, page, photoDataUrl: photo ? await compressImage(photo) : "" }];
    await saveBook(book);
    toast("Quote saved");
    return openBook(book.id);
  }
  if (act === "edit-quote") {
    S.editingQuoteId = el.dataset.id;
    return openBook(S.active);
  }
  if (act === "delete-quote") {
    const book = bookById(S.active);
    if (!book) return;
    book.quotes = (book.quotes || []).filter((q) => q.id !== el.dataset.id);
    if (S.editingQuoteId === el.dataset.id) S.editingQuoteId = "";
    await saveBook(book);
    toast("Quote deleted");
    draw();
    return openBook(book.id);
  }
  if (act === "save-loan") {
    const loan = S.loans.find((l) => l.id === el.dataset.id);
    if (!loan) return;
    loan.personId = $("#loanPersonEdit")?.value || loan.personId;
    loan.dueDate = $("#editLoanDue")?.value || "";
    await saveLoan(loan);
    toast("Loan updated");
    draw();
    return openBook(loan.bookId);
  }
  if (act === "log-reread") {
    const book = bookById(S.active);
    if (!book) return;
    book.readHistory = [...(book.readHistory || []), { startedAt: today(), finishedAt: today(), rating: book.rating || 0 }];
    book.readingStatus = "read";
    book.dateFinished = today();
    await saveBook(book);
    toast("Re-read logged");
    draw();
    return openBook(book.id);
  }
  if (act === "share-backup") return shareBackup();
  if (act === "snooze-backup") {
    snoozeBackupNudge();
    toast("I’ll ask again next week");
    return draw();
  }
  if (act === "show-all") {
    S.filter = "all";
    S.q = "";
    $("#searchBox").value = "";
    return renderHome();
  }
  if (act === "replay-splash") return replayOpening();
  if (act === "sample") return loadSample();
  if (act === "clear-sample") {
    const ids = await clearSampleBooks(S.books);
    S.books = S.books.filter((b) => !ids.includes(b.id));
    S.loans = S.loans.filter((l) => S.books.some((b) => b.id === l.bookId));
    S.settings.sampleLoaded = false;
    await saveSettings(S.settings);
    toast("Sample books cleared");
    return draw();
  }
  if (act === "pick") {
    S.tonight = { mood: $("#moodInput")?.value || "", genre: $("#genreInput")?.value || "", maxPages: $("#pagesInput")?.value || "" };
    const picks = pickTonight(S.books, { ...S.tonight, loans: S.loans });
    if (!picks.length) return toast("No TBR book matches that mood.");
    const [first, ...rest] = picks;
    openSheet(`<div class="sheet-head"><h2>Tonight</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
      <p class="ada">Ada pulled “${esc(first.title)}” from the pile.</p>
      ${bookRow(first, authorsText(first))}
      ${rest.length ? `<h3 class="section-label">Also close</h3><div class="list">${rest.map((b) => bookRow(b)).join("")}</div>` : ""}`);
    return;
  }
  if (act === "ask-ada") return askAda($("#adaInput")?.value || S.q);
  if (act === "lookup") {
    try {
      toast("Looking up ISBN…");
      const raw = $("#qi").value;
      const isbn = barcodeToIsbn(raw);
      const book = await lookupIsbn(isbn.isbn || raw);
      if (!book) return toast("No catalog record. Add it from Cover or Manual.");
      renderHits([book]);
    } catch (err) {
      toast(err.message || "Lookup failed. Try again or add manually.");
    }
    return;
  }
  if (act === "search") {
    try {
      toast("Searching catalogs…");
      const hits = await searchCatalog($("#qt").value.trim(), $("#qa").value.trim(), $("#qt").value.trim());
      if (!hits.length) return toast("No hits. Try another spelling or add manually.");
      renderHits(hits);
    } catch {
      toast("Search failed. Check the connection or add manually.");
    }
    return;
  }
  if (act === "live-scan") {
    try {
      $("#scanStatus").textContent = "Looking for a barcode…";
      S.scanning = true;
      await startLiveScan("liveScan", async (code) => {
        if (!S.batch) await stopLiveScan();
        S.scanning = S.batch;
        await handleScanCode(code);
        if (S.batch && $("#scanStatus")) $("#scanStatus").textContent = "Queued. Scan the next barcode.";
      });
    } catch (err) {
      S.scanning = false;
      $("#scanStatus").textContent = err.message || "Camera unavailable. Photograph the barcode or type the ISBN.";
    }
    return;
  }
  if (act === "switch-cam") {
    try {
      await switchLiveCamera("liveScan", async (code) => {
        if (!S.batch) await stopLiveScan();
        await handleScanCode(code);
      });
      toast("Switched camera");
    } catch (err) {
      toast(err.message || "Could not switch cameras.");
    }
    return;
  }
  if (act === "save-new") {
    const book = readForm(S.draft);
    const file = $("#fCover")?.files?.[0];
    if (file) book.coverDataUrl = await fileToDataUrl(file);
    else if (S.draft.coverDataUrl) book.coverDataUrl = S.draft.coverDataUrl;
    return commitBook(book);
  }
  if (act === "save-edit") {
    const book = readForm({ ...bookById(S.active), ...S.draft });
    book.id = S.active;
    const file = $("#fCover")?.files?.[0];
    if (file) book.coverDataUrl = await fileToDataUrl(file);
    await saveBook(book);
    const i = S.books.findIndex((b) => b.id === book.id);
    S.books[i] = book;
    toast("Saved");
    draw();
    return openBook(book.id);
  }
  if (act === "edit") return editBook();
  if (act === "delete-book") {
    const book = bookById(S.active);
    if (!book) return;
    openSheet(`<div class="sheet-head"><h2>Remove this book?</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
      <p class="hint">“${esc(book.title)}” will leave this device. You can add it again later.</p>
      <button class="btn bad" data-act="delete-book-confirm">Remove from library</button>
      <button class="btn ghost" data-act="close">Keep it</button>`);
    return;
  }
  if (act === "delete-book-confirm") {
    const id = S.active;
    S.books = S.books.filter((b) => b.id !== id);
    S.loans = S.loans.filter((l) => l.bookId !== id);
    S.editingQuoteId = "";
    await deleteBook(id);
    await closeSheet();
    toast("Removed");
    return draw();
  }
  if (act === "fav") {
    const book = bookById(S.active);
    return persistActive({ favorite: !book.favorite });
  }
  if (act === "to-reading") return persistActive({ readingStatus: "reading", ownership: bookById(S.active).ownership === "wishlist" ? "owned" : bookById(S.active).ownership });
  if (act === "to-read") return persistActive({ readingStatus: "read", dateFinished: $("#pDate")?.value || today(), review: $("#pReview")?.value || bookById(S.active).review });
  if (act === "to-dnf") return persistActive({ readingStatus: "dnf", dateFinished: today() });
  if (act === "progress") {
    return persistActive({ progressPage: $("#pPage").value, progressPercent: $("#pPct").value, readingStatus: "reading" });
  }
  if (act === "checkout-out") return checkout("out");
  if (act === "checkout-in") return checkout("in");
  if (act === "add-person") {
    const name = $("#newPerson").value.trim();
    if (!name) return;
    const p = blankPerson({ name });
    S.people.push(p);
    await savePerson(p);
    return draw();
  }
  if (act === "save-person") {
    const p = personById(el.dataset.id);
    p.name = $("#pName").value.trim() || p.name;
    p.phone = $("#pPhone").value.trim();
    p.notes = $("#pNotes").value.trim();
    await savePerson(p);
    toast("Saved");
    draw();
    return openPerson(p.id);
  }
  if (act === "fav-person") {
    const p = personById(el.dataset.id);
    p.favorite = !p.favorite;
    await savePerson(p);
    draw();
    return openPerson(p.id);
  }
  if (act === "quick-loan") {
    const bookId = $("#quickBook").value;
    if (!bookId) return toast("Choose a book.");
    const loan = blankLoan({ bookId, personId: el.dataset.id, direction: "out", dueDate: $("#quickDue").value });
    S.loans.unshift(loan);
    await saveLoan(loan);
    toast("Checked out");
    draw();
    return openPerson(el.dataset.id);
  }
  if (act === "delete-person") {
    const id = el.dataset.id;
    if (activeLoansForPerson(S.loans, id).length) return toast("Mark their books returned first.");
    S.people = S.people.filter((p) => p.id !== id);
    await deletePerson(id);
    await closeSheet();
    return draw();
  }
  if (act === "goal") {
    S.settings.yearlyGoal = Number($("#goalInput").value) || 0;
    await saveSettings(S.settings);
    toast("Goal saved");
    return draw();
  }
  if (act === "export-json") {
    downloadFile(`hearth-${today()}.json`, JSON.stringify(makeBackup(S), null, 2), "application/json");
    markBackupDone();
    S.settings.lastBackupAt = new Date().toISOString();
    await saveSettings(S.settings);
    return toast("Backup downloaded");
  }
  if (act === "export-csv") {
    downloadFile(`hearth-${today()}.csv`, booksToCsv(S.books), "text/csv");
    return toast("CSV downloaded");
  }
  if (act === "save-ai") {
    const cfg = saveByok({
      endpoint: $("#aiEndpoint").value,
      model: $("#aiModel").value,
      apiKey: $("#aiKey").value,
    });
    S.settings.aiEndpoint = cfg.endpoint;
    S.settings.aiModel = cfg.model;
    await saveSettings(S.settings);
    toast(cfg.apiKey ? "Ada’s key stays on this device" : "Ada will keep using local search");
    return draw();
  }
  if (act === "clear-ai") {
    saveByok({ endpoint: "", model: "gpt-4o-mini", apiKey: "" });
    toast("Key removed from this device");
    return draw();
  }
  if (act === "shelve-queue" || act === "tbr-queue") {
    let n = 0;
    for (const book of S.queue) {
      if (act === "tbr-queue") {
        book.readingStatus = "tbr";
        book.ownership = book.ownership === "wishlist" ? "owned" : book.ownership || "owned";
      }
      if (await shelveBook(book, { close: false })) n++;
    }
    S.queue = [];
    await closeSheet();
    toast(`Shelved ${n} book${n === 1 ? "" : "s"}`);
    return draw();
  }
  if (act === "suggest-tags") {
    const book = bookById(S.active);
    const tags = suggestTags(book);
    return persistActive({ tags });
  }
  if (act === "ada-similar") return enrichSimilarWithAda();
  if (act === "ada-book") {
    const book = bookById(S.active);
    let text = `${book.title} is ${book.readingStatus || "on the shelf"}. ${whyYouMightLike(book, S.books)}`;
    if (book.description) text += " " + book.description.slice(0, 280);
    if (byokReady()) {
      try {
        text = await askRemoteAda(
          `Give a spoiler-free summary and why Amber might like "${book.title}".`,
          { book, taste: libraryContext(S.books, S.loans, S.people) }
        );
      } catch (err) {
        text += " Optional AI was unavailable: " + (err.message || "network");
      }
    }
    openSheet(`<div class="sheet-head"><h2>Ada on ${esc(book.title)}</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div><p class="ada">${esc(text)}</p><button class="btn ghost" data-open="${book.id}">Back to the book</button>`);
  }
}

async function importJsonFile(file, mode) {
  const data = JSON.parse(await file.text());
  const check = validateBackup(data);
  if (!check.ok) throw new Error(check.error);
  if (mode === "replace") {
    await replaceLibrary({
      books: data.books || [],
      people: data.people || [],
      loans: data.loans || [],
      settings: { ...defaultSettings(), ...(data.settings || {}) },
    });
  } else {
    const merged = mergeLibrary(S, data);
    await replaceLibrary(merged);
  }
  const lib = await loadLibrary();
  Object.assign(S, lib);
}

async function readBarcodeFile(file) {
  try {
    const code = await scanImageFile(file);
    if (!looksLikeIsbn(code) && !barcodeToIsbn(code).ok) return toast("No ISBN barcode found.");
    await handleScanCode(code);
  } catch (err) {
    toast(err.message || "Could not read that photo.");
  }
}

async function readCoverFile(file) {
  if (!file) return;
  const data = await fileToDataUrl(file);
  if (S.draft) S.draft.coverDataUrl = data;
  const preview = $("#coverDraft");
  if (preview) preview.innerHTML = `<img class="cover-preview" src="${data}" alt="Cover preview" />`;
  toast("Cover photo saved on this device");
}

async function searchDetectedCover(raw) {
  const value = String(raw || "").trim();
  if (!value) return toast("Edit the detected title, then search.");
  S.coverQuery = value;
  if (S.bookstore || S.addTab === "check") return runBookstoreCheck(value);
  try {
    toast("Searching catalogs…");
    const hits = looksLikeIsbn(value) ? [await lookupIsbn(value)].filter(Boolean) : await searchCatalog(value, "", value);
    if (!hits.length) return toast("No hits. Edit the detected title or add the book by hand.");
    renderHits(hits);
  } catch {
    toast("Search failed. Check the connection or edit the detected title.");
  }
}

async function readCoverScanFile(file) {
  if (!file) return;
  const status = $("#coverScanStatus");
  try {
    if (status) status.textContent = "Reading cover…";
    const raw = await fileToCoverDataUrl(file);
    S.coverSnap = await resizeCoverPhoto(raw, 900, 0.74);
    const preview = $("#coverScanPreview");
    if (preview) preview.innerHTML = `<img class="cover-preview" src="${S.coverSnap}" alt="Snapped cover" />`;
    const identity = await identifyCover(S.coverSnap, {
      onStatus: (text) => {
        if (status) status.textContent = text;
      },
    });
    S.coverQuery = identity.query || identity.title || "";
    const queryField = $("#coverQuery") || $("#checkQuery");
    if (queryField) queryField.value = S.coverQuery;
    if (status) status.textContent = S.coverQuery ? `Detected from cover: ${S.coverQuery}` : "Could not read the cover. Type the title and search.";
    if (S.coverQuery) await searchDetectedCover(S.coverQuery);
  } catch (err) {
    if (status) status.textContent = err.message || "Could not read that cover. Type the title instead.";
    toast(err.message || "Could not read that cover.");
  }
}

function bind() {
  $("#addBtn").onclick = () => addSheet(false);
  $("#checkBtn").onclick = () => addSheet(false, { bookstore: true });
  $("#helpBtn").onclick = () => openHelp();
  $("#replaySplash").onclick = () => replayOpening();
  $("#searchBox").addEventListener("input", (e) => {
    S.q = e.target.value;
    if (S.view === "home") renderHome();
    if (S.view === "loans") renderLoans();
    if (S.view === "people") {
      const q = S.q.toLowerCase();
      renderPeople();
      if (q) {
        $$(".person-card").forEach((card) => {
          const p = personById(card.dataset.person);
          card.classList.toggle("hidden", !(p && p.name.toLowerCase().includes(q)));
        });
      }
    }
  });
  $("#searchBox").addEventListener("keydown", (e) => {
    if (e.key === "Enter") askAda(S.q);
  });
  $$(".nav button").forEach((b) => {
    b.onclick = () => {
      S.view = b.dataset.view;
      draw();
    };
  });
  $("#sheet").addEventListener("click", (e) => {
    if (e.target.id === "sheet") closeSheet();
  });
  document.body.addEventListener("click", async (e) => {
    const open = e.target.closest("[data-open]");
    if (open) return openBook(open.dataset.open);
    const filter = e.target.closest("[data-filter]");
    if (filter) {
      S.filter = filter.dataset.filter;
      return renderHome();
    }
    const tab = e.target.closest("[data-addtab]");
    if (tab) {
      S.addTab = tab.dataset.addtab;
      await stopLiveScan();
      S.scanning = false;
      return renderAddPane();
    }
    const useCover = e.target.closest("[data-use-cover]");
    if (useCover) {
      const hitBook = S.hits[+useCover.dataset.useCover];
      if (hitBook && S.coverSnap) hitBook.coverDataUrl = S.coverSnap;
      toast("Cover photo will be used for this book");
      return renderHits(S.hits);
    }
    const hit = e.target.closest("[data-hit]");
    if (hit) {
      const book = { ...S.hits[+hit.dataset.hit], id: uid(), dateAdded: today() };
      if (!book.coverUrl && !book.coverDataUrl && S.coverSnap) book.coverDataUrl = S.coverSnap;
      return commitBook(book);
    }
    const research = e.target.closest("[data-research-author]");
    if (research) return openAuthorResearch(research.dataset.researchAuthor);
    const similar = e.target.closest("[data-similar-book]");
    if (similar) return openSimilarBooks(bookForSimilar(similar.dataset.similarBook));
    const addDiscover = e.target.closest("[data-add-discover]");
    if (addDiscover) {
      const [kind, index, dest] = addDiscover.dataset.addDiscover.split(":");
      return addDiscoverBook(kind, Number(index), dest);
    }
    const unqueue = e.target.closest("[data-unqueue]");
    if (unqueue) {
      S.queue.splice(Number(unqueue.dataset.unqueue), 1);
      return renderQueue();
    }
    const person = e.target.closest("[data-person]");
    if (person) return openPerson(person.dataset.person);
    const ret = e.target.closest("[data-return]");
    if (ret) return confirmReturn(ret.dataset.return);
    const loc = e.target.closest("[data-location]");
    if (loc) {
      S.location = loc.dataset.location || "";
      return renderHome();
    }
    const format = e.target.closest("[data-format]");
    if (format) {
      S.format = format.dataset.format || "";
      return renderHome();
    }
    const pickLoc = e.target.closest("[data-pick-location]");
    if (pickLoc && $("#fLocation")) {
      $("#fLocation").value = pickLoc.dataset.pickLocation;
      return;
    }
    const gap = e.target.closest("[data-series-gap]");
    if (gap) return addSeriesGap(gap.dataset.seriesGap);
    const rem = e.target.closest("[data-remind]");
    if (rem) return remind(rem.dataset.remind);
    const star = e.target.closest("[data-star]");
    if (star && $("#starPick")) {
      const book = bookById(S.active);
      const n = Number(star.dataset.star);
      const next = book.rating === n ? n - 0.5 : n;
      return persistActive({ rating: clampRating(next) });
    }
    const act = e.target.closest("[data-act]");
    if (act) return onAction(act.dataset.act, act);
  });
  document.body.addEventListener("change", async (e) => {
    if (e.target.id === "sortSel") {
      S.settings.sort = e.target.value;
      await saveSettings(S.settings);
      renderHome();
    }
    if (e.target.id === "authorSort") {
      S.authorSort = e.target.value;
      renderAuthorSheet();
    }
    if ((e.target.id === "barcodeFile" || e.target.id === "barcodeUpload") && e.target.files[0]) {
      await readBarcodeFile(e.target.files[0]);
    }
    if ((e.target.id === "coverFile" || e.target.id === "coverUpload") && e.target.files[0]) {
      await readCoverFile(e.target.files[0]);
    }
    if ((e.target.id === "coverScanFile" || e.target.id === "coverScanUpload") && e.target.files[0]) {
      await readCoverScanFile(e.target.files[0]);
    }
    if (e.target.id === "detailCover" && e.target.files[0]) {
      const book = bookById(S.active);
      book.coverDataUrl = await fileToDataUrl(e.target.files[0]);
      await saveBook(book);
      toast("Cover updated");
      draw();
      openBook(book.id);
    }
    if (e.target.id === "importJson" && e.target.files[0]) {
      const file = e.target.files[0];
      openSheet(`<div class="sheet-head"><h2>Import backup</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
        <p class="hint">Merge keeps the current shelf and adds anything new. Replace overwrites this device.</p>
        <button class="btn" id="mergeGo">Merge</button>
        <button class="btn bad" id="replaceGo">Replace library</button>`);
      $("#mergeGo").onclick = async () => {
        try {
          await importJsonFile(file, "merge");
          await closeSheet();
          toast("Merged backup");
          draw();
        } catch (err) {
          toast(err.message || "Import failed");
        }
      };
      $("#replaceGo").onclick = async () => {
        try {
          await importJsonFile(file, "replace");
          await closeSheet();
          toast("Library replaced");
          draw();
        } catch (err) {
          toast(err.message || "Import failed");
        }
      };
    }
    if (e.target.id === "importCsv" && e.target.files[0]) {
      try {
        const text = await e.target.files[0].text();
        const books = csvToBooks(text);
        if (!books.length) return toast("No rows found in that CSV.");
        const result = importCsvIntoLibrary(S.books, books);
        await replaceLibrary({ books: result.books, people: S.people, loans: S.loans, settings: S.settings });
        Object.assign(S, await loadLibrary());
        const kind = detectCsvKind(text);
        toast(`Imported ${result.imported} books, skipped ${result.skipped} duplicates${kind !== "hearth" ? " · " + kind : ""}`);
        draw();
      } catch {
        toast("CSV import failed");
      }
    }
  });
}

async function replayOpening() {
  await playSplash({ force: true });
}

async function shareBackup() {
  const json = JSON.stringify(makeBackup(S), null, 2);
  const file = new File([json], `hearth-${today()}.json`, { type: "application/json" });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
      await navigator.share({ files: [file], title: "Hearth Library Backup" });
    } else {
      downloadFile(`hearth-${today()}.json`, json, "application/json");
    }
    markBackupDone();
    S.settings.lastBackupAt = new Date().toISOString();
    await saveSettings(S.settings);
    toast("Backup ready");
    draw();
  } catch (err) {
    if (err && err.name === "AbortError") return;
    downloadFile(`hearth-${today()}.json`, json, "application/json");
    markBackupDone();
    toast("Backup downloaded");
  }
}

async function boot() {
  const splash = playSplash();
  const library = loadLibrary()
    .then((lib) => {
      Object.assign(S, lib);
    })
    .catch((err) => {
      console.error(err);
      toast("Could not open the local library.");
    });
  ensureFirstSeen();
  bind();
  await library;
  draw();
  await splash;
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

document.addEventListener("DOMContentLoaded", boot);
