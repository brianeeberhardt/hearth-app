import { byokReady, loadByok } from "./ada.js";
import { looksLikeIsbn, normalizeIsbn } from "./model.js";

const COVER_NOISE = [
  /new york times bestseller/gi,
  /international bestseller/gi,
  /sunday times bestseller/gi,
  /#\s*1\s*bestseller/gi,
  /a novel\b/gi,
  /\bnovel\b/gi,
  /\bedition\b/gi,
  /\bunabridged\b/gi,
  /\billustrated\b/gi,
  /\banniversary\b/gi,
  /\bbestseller\b/gi,
  /\bwith a new introduction\b/gi,
];

export function cleanCoverText(raw) {
  let text = String(raw || "")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^A-Za-z0-9#'"&\-\s.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const pattern of COVER_NOISE) text = text.replace(pattern, " ");
  return text.replace(/\s+/g, " ").trim();
}

export function extractCoverQuery(raw) {
  const cleaned = cleanCoverText(raw);
  const lines = String(raw || "")
    .split(/\n+/)
    .map((line) => cleanCoverText(line))
    .filter((line) => line.length >= 3);
  const isbnMatch = String(raw || "").match(/(?:97[89][-\s]?)?\d[-\s]?\d{2,5}[-\s]?\d{2,7}[-\s]?\d{1,7}[-\s]?[\dXx]/);
  const isbn = isbnMatch ? normalizeIsbn(isbnMatch[0]).isbn || isbnMatch[0].replace(/[^0-9Xx]/g, "") : "";
  const title = lines[0] || cleaned.split(" ").slice(0, 8).join(" ");
  const authorLine = lines.find((line, i) => i > 0 && /[A-Za-z]/.test(line) && line.split(" ").length <= 6) || "";
  const query = [title, authorLine].filter(Boolean).join(" ").trim() || cleaned;
  return { title, author: authorLine, isbn, query, cleaned };
}

export function parseVisionResponse(raw) {
  const text = String(raw || "")
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("Vision did not return JSON.");
  const data = JSON.parse(match[0]);
  const title = String(data.title || "").trim();
  const author = String(data.author || data.authors || "").trim();
  const isbn = String(data.isbn || "").trim();
  if (!title && !isbn) throw new Error("Vision JSON was missing a title or ISBN.");
  return { title, author, isbn };
}

export function coverQueryFromIdentity(identity) {
  if (!identity) return "";
  if (identity.isbn && looksLikeIsbn(identity.isbn)) return identity.isbn;
  return [identity.title, identity.author].filter(Boolean).join(" ").trim();
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read that cover photo."));
    img.src = src;
  });
}

export async function fileToCoverDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Could not read that cover photo."));
    reader.readAsDataURL(file);
  });
}

export async function resizeCoverPhoto(dataUrl, max = 768, quality = 0.78) {
  const img = await loadImage(dataUrl);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

export async function enhanceCoverForOcr(dataUrl) {
  const img = await loadImage(dataUrl);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 4) {
    const gray = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
    const contrast = gray > 148 ? 255 : gray < 96 ? 0 : gray;
    data[i] = data[i + 1] = data[i + 2] = contrast;
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/png");
}

async function loadTesseract() {
  if (globalThis.Tesseract) return globalThis.Tesseract;
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "./vendor/tesseract.min.js";
    script.onload = resolve;
    script.onerror = () => reject(new Error("Cover reader did not load. Type the title instead."));
    document.head.appendChild(script);
  });
  if (!globalThis.Tesseract) throw new Error("Cover reader did not load. Type the title instead.");
  return globalThis.Tesseract;
}

export async function readCoverWithOcr(dataUrl, onProgress) {
  const Tesseract = await loadTesseract();
  const enhanced = await enhanceCoverForOcr(dataUrl);
  const result = await Tesseract.recognize(enhanced, "eng", {
    logger: (msg) => {
      if (msg?.status && onProgress) onProgress(msg);
    },
  });
  return extractCoverQuery(result?.data?.text || "");
}

export async function readCoverWithVision(dataUrl, cfg = loadByok()) {
  if (!byokReady(cfg)) throw new Error("No AI key configured.");
  const image = await resizeCoverPhoto(dataUrl, 768, 0.78);
  const url = cfg.endpoint.replace(/\/$/, "") + "/chat/completions";
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + cfg.apiKey,
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: 'Identify this book cover. Reply with strict JSON only: {"title":"...","author":"...","isbn":""}',
            },
            { type: "image_url", image_url: { url: image } },
          ],
        },
      ],
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text.slice(0, 180) || "Vision lookup failed.");
  }
  const data = await res.json();
  return parseVisionResponse(data.choices?.[0]?.message?.content || "");
}

export async function identifyCover(dataUrl, { onStatus } = {}) {
  const cfg = loadByok();
  if (byokReady(cfg)) {
    try {
      onStatus?.("Reading cover with Ada…");
      const vision = await readCoverWithVision(dataUrl, cfg);
      return { ...vision, query: coverQueryFromIdentity(vision), source: "vision" };
    } catch {
      onStatus?.("Reading cover…");
    }
  } else {
    onStatus?.("Reading cover…");
  }
  const ocr = await readCoverWithOcr(dataUrl, (msg) => {
    if (msg.status === "recognizing text") onStatus?.("Reading cover…");
  });
  return { ...ocr, source: "ocr" };
}
