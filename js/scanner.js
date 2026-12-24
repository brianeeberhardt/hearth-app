import { barcodeToIsbn, isbnDigits, looksLikeIsbn } from "./model.js";

let live = null;
let mediaStream = null;
let detectTimer = 0;
let currentFacing = "environment";
let currentDeviceId = "";

export function scannerAvailable() {
  return typeof window !== "undefined" && (!!window.Html5Qrcode || "BarcodeDetector" in window);
}

export function nativeDetectorAvailable() {
  return typeof window !== "undefined" && "BarcodeDetector" in window;
}

function friendlyCameraError(err) {
  const name = err && (err.name || err.message || "");
  if (/NotAllowed|Permission|denied/i.test(name)) {
    return "Camera permission was blocked. Allow camera access, or photograph the barcode instead.";
  }
  if (/NotFound|DevicesNotFound|no camera/i.test(name)) {
    return "No camera was found. Photograph the barcode or type the ISBN.";
  }
  if (/NotReadable|TrackStart|in use/i.test(name)) {
    return "The camera is busy. Close other camera apps, or photograph the barcode.";
  }
  return (err && err.message) || "Camera unavailable. Photograph the barcode or type the ISBN.";
}

export async function listCameras() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === "videoinput");
}

async function decodeWithNative(source) {
  if (!nativeDetectorAvailable()) return "";
  const detector = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"] });
  const codes = await detector.detect(source);
  for (const item of codes || []) {
    const isbn = barcodeToIsbn(item.rawValue);
    if (isbn.ok || looksLikeIsbn(item.rawValue)) return isbn.isbn || isbnDigits(item.rawValue);
  }
  return "";
}

export async function scanImageFile(file) {
  if (!file) return "";
  if (nativeDetectorAvailable()) {
    try {
      const bitmap = await createImageBitmap(file);
      const code = await decodeWithNative(bitmap);
      bitmap.close && bitmap.close();
      if (code) return code;
    } catch {
      /* fall through to html5-qrcode */
    }
  }
  if (!window.Html5Qrcode) throw new Error("Scanner library did not load. Type the ISBN instead.");
  const id = "qr-file-" + Date.now();
  const holder = document.createElement("div");
  holder.id = id;
  holder.style.display = "none";
  document.body.appendChild(holder);
  try {
    const scanner = new window.Html5Qrcode(id);
    const decoded = await scanner.scanFile(file, true);
    const isbn = barcodeToIsbn(decoded);
    return isbn.isbn || isbnDigits(decoded);
  } finally {
    holder.remove();
  }
}

async function stopNative() {
  if (detectTimer) {
    cancelAnimationFrame(detectTimer);
    detectTimer = 0;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
}

export async function startLiveScan(elementId, onCode, options = {}) {
  await stopLiveScan();
  currentFacing = options.facingMode || currentFacing || "environment";
  currentDeviceId = options.deviceId || "";
  const host = document.getElementById(elementId);
  if (!host) throw new Error("Scanner view is missing.");

  if (nativeDetectorAvailable() && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    try {
      const constraints = currentDeviceId
        ? { video: { deviceId: { exact: currentDeviceId } }, audio: false }
        : { video: { facingMode: { ideal: currentFacing } }, audio: false };
      mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
      host.innerHTML = `<video id="hearthScanVideo" playsinline muted autoplay></video>`;
      const video = host.querySelector("video");
      video.srcObject = mediaStream;
      await video.play();
      let locked = false;
      const tick = async () => {
        if (!mediaStream) return;
        if (!locked && video.readyState >= 2) {
          try {
            const code = await decodeWithNative(video);
            if (code) {
              locked = true;
              onCode(code);
              return;
            }
          } catch {
            /* keep scanning */
          }
        }
        detectTimer = requestAnimationFrame(tick);
      };
      detectTimer = requestAnimationFrame(tick);
      live = { kind: "native" };
      return { engine: "native", facingMode: currentFacing };
    } catch (err) {
      await stopNative();
      if (!window.Html5Qrcode) throw new Error(friendlyCameraError(err));
    }
  }

  if (!window.Html5Qrcode) throw new Error("Scanner library did not load. Type the ISBN instead.");
  try {
    live = new window.Html5Qrcode(elementId);
    const camera = currentDeviceId || { facingMode: currentFacing };
    await live.start(
      camera,
      { fps: 8, qrbox: { width: 240, height: 120 }, aspectRatio: 1.4 },
      (decoded) => {
        const isbn = barcodeToIsbn(decoded);
        if (isbn.ok || looksLikeIsbn(decoded)) onCode(isbn.isbn || isbnDigits(decoded));
      },
      () => {}
    );
    live.kind = "html5";
    return { engine: "html5-qrcode", facingMode: currentFacing };
  } catch (err) {
    live = null;
    throw new Error(friendlyCameraError(err));
  }
}

export async function switchLiveCamera(elementId, onCode) {
  const cameras = await listCameras();
  if (cameras.length > 1) {
    const idx = Math.max(0, cameras.findIndex((c) => c.deviceId === currentDeviceId));
    const next = cameras[(idx + 1) % cameras.length];
    currentDeviceId = next.deviceId;
    return startLiveScan(elementId, onCode, { deviceId: next.deviceId });
  }
  currentFacing = currentFacing === "environment" ? "user" : "environment";
  currentDeviceId = "";
  return startLiveScan(elementId, onCode, { facingMode: currentFacing });
}

export async function stopLiveScan() {
  await stopNative();
  if (!live || live.kind === "native") {
    live = null;
    return;
  }
  try {
    await live.stop();
  } catch {
    /* already stopped */
  }
  try {
    await live.clear();
  } catch {
    /* ignore */
  }
  live = null;
}
