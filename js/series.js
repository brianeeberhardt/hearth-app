export function parseSeriesHint(title) {
  const raw = String(title || "");
  const match = raw.match(/\(([^)]+),\s*#\s*([0-9]+(?:\.[0-9]+)?)\)\s*$/);
  if (!match) return { seriesName: "", seriesNumber: "" };
  return { seriesName: match[1].trim(), seriesNumber: match[2] };
}

export function seriesNumberValue(value) {
  const n = Number(String(value || "").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
}

export function groupSeries(books) {
  const map = new Map();
  for (const book of books || []) {
    const name = String(book.seriesName || "").trim();
    if (!name) continue;
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(book);
  }
  return [...map.entries()]
    .map(([name, list]) => {
      const ordered = list.slice().sort((a, b) => seriesNumberValue(a.seriesNumber) - seriesNumberValue(b.seriesNumber) || a.title.localeCompare(b.title));
      const owned = ordered.filter((b) => b.ownership === "owned" || b.ownership === "borrowed");
      const numbered = ordered.map((b) => String(b.seriesNumber || "").trim()).filter(Boolean);
      const gaps = missingSeriesGaps(ordered, name);
      return {
        name,
        books: ordered,
        ownedCount: owned.length,
        total: ordered.length,
        gaps,
        progressLabel: numbered.length ? `Book ${numbered.join(", ")}` : `${owned.length} of ${ordered.length} owned`,
        ownedLabel: `${owned.length} of ${ordered.length} owned`,
        completionPct: ordered.length ? Math.round((owned.length / ordered.length) * 100) : 0,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function missingSeriesGaps(books, seriesName) {
  const nums = (books || [])
    .filter((b) => !seriesName || b.seriesName === seriesName)
    .map((b) => seriesNumberValue(b.seriesNumber))
    .filter((n) => Number.isFinite(n) && n >= 1 && Number.isInteger(n));
  if (!nums.length) return [];
  const have = new Set(nums);
  const max = Math.max(...nums);
  const gaps = [];
  for (let i = 1; i <= max; i++) {
    if (!have.has(i)) gaps.push(i);
  }
  return gaps;
}
