const PALETTES = [
  ["#3a2a20", "#c4a574", "#f3eadc"],
  ["#2a2420", "#8b5a3c", "#e2c79a"],
  ["#1f2a28", "#7d9b6f", "#f3eadc"],
  ["#2a2230", "#6e8cae", "#f3eadc"],
  ["#301f1c", "#c47a4a", "#f3eadc"],
  ["#242018", "#d4b896", "#1a140e"],
];

function hash(str) {
  let h = 2166136261;
  for (const ch of String(str || "")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function placeholderCover(title, author) {
  const key = `${title}|${author}`;
  const [bg, accent, ink] = PALETTES[hash(key) % PALETTES.length];
  const lines = wrapTitle(title || "Untitled");
  const a = String(author || "").slice(0, 28);
  const titleSvg = lines
    .map((line, i) => `<text x="36" y="${198 + i * 32}" fill="${ink}" font-family="Georgia, serif" font-size="24">${escapeXml(line)}</text>`)
    .join("");
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450">
  <rect width="300" height="450" fill="${bg}"/>
  <rect x="18" y="18" width="264" height="414" fill="none" stroke="${accent}" stroke-width="2"/>
  <rect x="0" y="0" width="14" height="450" fill="${accent}"/>
  ${titleSvg}
  <text x="36" y="${214 + lines.length * 32}" fill="${accent}" font-family="Georgia, serif" font-size="16">${escapeXml(a)}</text>
</svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function wrapTitle(title) {
  const words = String(title || "Untitled").split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > 16 && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
    if (lines.length === 3) break;
  }
  if (current && lines.length < 4) lines.push(current);
  return lines.slice(0, 4);
}

function escapeXml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;",
  }[c]));
}

export function openLibraryCover(isbn, size = "L") {
  if (!isbn) return "";
  return `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(isbn)}-${size}.jpg?default=false`;
}

export function coverSrc(book) {
  if (book.coverDataUrl) return book.coverDataUrl;
  if (book.coverUrl) return book.coverUrl;
  if (book.isbn) return openLibraryCover(book.isbn13 || book.isbn, "M");
  return placeholderCover(book.title, (book.authors || [])[0] || "");
}
