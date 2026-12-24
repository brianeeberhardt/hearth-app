import {
  activeLoanForBook,
  authorsText,
  isOverdue,
  matchesQuery,
} from "./model.js";

const BYOK_KEY = "hearth-ada-byok";

export function loadByok() {
  try {
    return { endpoint: "", model: "gpt-4o-mini", apiKey: "", ...JSON.parse(localStorage.getItem(BYOK_KEY) || "{}") };
  } catch {
    return { endpoint: "", model: "gpt-4o-mini", apiKey: "" };
  }
}

export function saveByok(cfg) {
  const next = {
    endpoint: String(cfg.endpoint || "").trim().replace(/\/$/, ""),
    model: String(cfg.model || "gpt-4o-mini").trim(),
    apiKey: String(cfg.apiKey || "").trim(),
  };
  localStorage.setItem(BYOK_KEY, JSON.stringify(next));
  return next;
}

export function byokReady(cfg = loadByok()) {
  return !!(cfg.endpoint && cfg.model && cfg.apiKey);
}

export function parseAdaQuery(raw) {
  const q = String(raw || "").trim();
  const lower = q.toLowerCase();
  const parsed = {
    raw: q,
    text: q,
    overdue: /\boverdue\b/.test(lower),
    unread: /\bunread\b|\btbr\b|\bto be read\b|\bnot read\b/.test(lower),
    reading: /\bcurrently reading\b|\breading now\b/.test(lower),
    wishlist: /\bwishlist\b|\bwant to (buy|read)\b/.test(lower),
    nextInSeries: /\bnext in series\b|\bnext book\b/.test(lower),
    maxPages: 0,
    minPages: 0,
    author: "",
    genre: "",
  };
  const under = lower.match(/\b(?:under|below|less than|<)\s*(\d{2,4})\s*pages?\b/);
  const over = lower.match(/\b(?:over|above|more than|>)\s*(\d{2,4})\s*pages?\b/);
  const short = /\bshort\b/.test(lower);
  if (under) parsed.maxPages = Number(under[1]);
  else if (short) parsed.maxPages = 350;
  if (over) parsed.minPages = Number(over[1]);
  const by = q.match(/\b(?:by|from)\s+([^,]+)$/i) || q.match(/\bunread by\s+(.+)$/i);
  if (by) parsed.author = by[1].replace(/\b(unread|read|books?)\b/gi, "").trim();
  const genres = ["fantasy", "romance", "mystery", "thriller", "horror", "cozy", "literary", "science fiction", "sci-fi", "memoir", "history", "ya", "young adult"];
  parsed.genre = genres.find((g) => lower.includes(g)) || "";
  parsed.text = lower
    .replace(/\b(short|unread|overdue|next in series|next book|currently reading|wishlist)\b/g, " ")
    .replace(/\b(?:under|below|less than|over|above|more than)\s*\d{2,4}\s*pages?\b/g, " ")
    .replace(/\bunread by\s+.+$/i, " ")
    .replace(/\b(?:by|from)\s+.+$/i, " ")
    .trim();
  return parsed;
}

function seriesNext(books) {
  const groups = new Map();
  books.forEach((b) => {
    if (!b.seriesName) return;
    const key = b.seriesName.toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  });
  const next = [];
  for (const list of groups.values()) {
    const numbered = list
      .map((b) => ({ b, n: Number(b.seriesNumber) }))
      .filter((x) => Number.isFinite(x.n))
      .sort((a, b) => a.n - b.n);
    const lastRead = [...numbered].reverse().find((x) => x.b.readingStatus === "read");
    if (!lastRead) continue;
    const candidate = numbered.find((x) => x.n === lastRead.n + 1 && x.b.readingStatus !== "read");
    if (candidate) next.push(candidate.b);
  }
  return next;
}

export function smartFilter(books, query, { loans = [], people = [] } = {}) {
  const parsed = parseAdaQuery(query);
  if (!parsed.raw) return books.slice();
  const peopleById = Object.fromEntries((people || []).map((p) => [p.id, p]));
  let list = books.slice();
  if (parsed.nextInSeries) list = seriesNext(list);
  if (parsed.overdue) {
    const overdueIds = new Set((loans || []).filter((l) => isOverdue(l)).map((l) => l.bookId));
    list = list.filter((b) => overdueIds.has(b.id));
  }
  if (parsed.unread) list = list.filter((b) => b.readingStatus === "tbr" || b.readingStatus === "none");
  if (parsed.reading) list = list.filter((b) => b.readingStatus === "reading");
  if (parsed.wishlist) list = list.filter((b) => b.ownership === "wishlist");
  if (parsed.author) {
    const a = parsed.author.toLowerCase();
    list = list.filter((b) => authorsText(b).toLowerCase().includes(a));
  }
  if (parsed.genre) {
    list = list.filter((b) => (b.tags || []).join(" ").toLowerCase().includes(parsed.genre) || (b.description || "").toLowerCase().includes(parsed.genre));
  }
  if (parsed.maxPages) list = list.filter((b) => !Number(b.pageCount) || Number(b.pageCount) <= parsed.maxPages);
  if (parsed.minPages) list = list.filter((b) => Number(b.pageCount) >= parsed.minPages);
  if (parsed.text) {
    list = list.filter((book) => {
      const loan = activeLoanForBook(loans, book.id);
      const person = loan ? peopleById[loan.personId] : null;
      return matchesQuery(book, parsed.text, person ? person.name : "");
    });
  }
  return list;
}

export function whyYouMightLike(book, books) {
  const liked = books.filter((b) => b.id !== book.id && (b.favorite || Number(b.rating) >= 4));
  if (!liked.length) {
    return book.description
      ? "Ada only has the catalog note so far. Mark a few favorites and she can compare this to your taste."
      : "Add a few ratings or favorites and Ada can say why this might fit the shelf.";
  }
  const tags = new Set((book.tags || []).map((t) => t.toLowerCase()));
  const authors = new Set((book.authors || []).map((a) => a.toLowerCase()));
  const matches = liked.filter((b) => {
    const tagHit = (b.tags || []).some((t) => tags.has(t.toLowerCase()));
    const authorHit = (b.authors || []).some((a) => authors.has(a.toLowerCase()));
    return tagHit || authorHit;
  });
  if (!matches.length) return "This one sits a little off your usual favorites — a good palate cleanser if you want a change.";
  const sample = matches.slice(0, 2).map((b) => b.title).join(" and ");
  return `If ${sample} worked for you, this shares a similar author or mood.`;
}

export function suggestTags(book) {
  const hay = [book.title, authorsText(book), book.description, (book.tags || []).join(" ")].join(" ").toLowerCase();
  const rules = [
    ["fantasy", "Fantasy"],
    ["magic", "Fantasy"],
    ["dragon", "Fantasy"],
    ["romance", "Romance"],
    ["mystery", "Mystery"],
    ["space", "Science fiction"],
    ["science fiction", "Science fiction"],
    ["cozy", "Cozy"],
    ["memoir", "Memoir"],
    ["history", "History"],
  ];
  const tags = new Set(book.tags || []);
  rules.forEach(([needle, tag]) => {
    if (hay.includes(needle)) tags.add(tag);
  });
  return [...tags].slice(0, 8);
}

export function localAdaAnswer(query, { books, loans, people }) {
  const parsed = parseAdaQuery(query);
  const hits = smartFilter(books, query, { loans, people });
  if (parsed.overdue) {
    return hits.length
      ? `Overdue on the desk: ${hits.map((b) => b.title).join(", ")}.`
      : "Nothing is overdue. The loans are all still in good standing.";
  }
  if (parsed.nextInSeries) {
    return hits.length
      ? `Next in series: ${hits.map((b) => `${b.title}${b.seriesNumber ? " (#" + b.seriesNumber + ")" : ""}`).join(", ")}.`
      : "Ada doesn't see a numbered next volume waiting on the shelf.";
  }
  if (!hits.length) return "Ada looked through the shelves and didn't find a match. Try a title, author, mood, or “short fantasy under 350 pages.”";
  const lines = hits.slice(0, 6).map((b) => `• ${b.title}${authorsText(b) ? " — " + authorsText(b) : ""}`);
  return `Ada found ${hits.length} on the shelf:\n${lines.join("\n")}`;
}

function shelfDigest(books, loans, people) {
  return books.slice(0, 80).map((b) => ({
    title: b.title,
    authors: b.authors,
    status: b.readingStatus,
    ownership: b.ownership,
    rating: b.rating,
    tags: b.tags,
    pages: b.pageCount,
    series: b.seriesName,
    seriesNumber: b.seriesNumber,
    favorite: b.favorite,
  }));
}

export async function askRemoteAda(prompt, context, cfg = loadByok()) {
  if (!byokReady(cfg)) throw new Error("Add an optional AI key in Data to let Ada talk in full sentences.");
  const url = cfg.endpoint.replace(/\/$/, "") + "/chat/completions";
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + cfg.apiKey,
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0.4,
      messages: [
        {
          role: "system",
          content:
            "You are Ada, a quiet librarian sitting on Amber's desk. Answer only from the provided library JSON. Never invent books that are not listed. Keep summaries spoiler-free. Be concise and warm.",
        },
        {
          role: "user",
          content: JSON.stringify({ prompt, library: context }),
        },
      ],
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text.slice(0, 180) || "Ada could not reach that AI endpoint.");
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || "Ada had nothing to add.";
}

export function libraryContext(books, loans, people) {
  return {
    books: shelfDigest(books, loans, people),
    overdue: (loans || []).filter((l) => isOverdue(l)).length,
    people: (people || []).map((p) => p.name),
  };
}
