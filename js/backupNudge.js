const DAY = 86400000;

export function daysSince(iso, now = Date.now()) {
  if (!iso) return Infinity;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return Infinity;
  return (now - t) / DAY;
}

export function shouldShowBackupNudge({
  bookCount = 0,
  lastBackupAt = "",
  firstSeenAt = "",
  snoozedUntil = "",
  now = Date.now(),
} = {}) {
  if (bookCount < 5) return false;
  if (snoozedUntil && Date.parse(snoozedUntil) > now) return false;
  if (!lastBackupAt) return daysSince(firstSeenAt, now) >= 14;
  return daysSince(lastBackupAt, now) >= 30;
}

export function readBackupMeta(storage = globalThis.localStorage) {
  try {
    return {
      lastBackupAt: storage?.getItem("hearth-last-backup-at") || "",
      firstSeenAt: storage?.getItem("hearth-first-seen-at") || "",
      snoozedUntil: storage?.getItem("hearth-backup-snooze-until") || "",
    };
  } catch {
    return { lastBackupAt: "", firstSeenAt: "", snoozedUntil: "" };
  }
}

export function markBackupDone(storage = globalThis.localStorage, when = new Date().toISOString()) {
  try {
    storage?.setItem("hearth-last-backup-at", when);
  } catch {
    /* private mode */
  }
  return when;
}

export function ensureFirstSeen(storage = globalThis.localStorage, when = new Date().toISOString()) {
  try {
    if (!storage?.getItem("hearth-first-seen-at")) storage?.setItem("hearth-first-seen-at", when);
    return storage?.getItem("hearth-first-seen-at") || when;
  } catch {
    return when;
  }
}

export function snoozeBackupNudge(storage = globalThis.localStorage, days = 7, now = Date.now()) {
  const until = new Date(now + days * DAY).toISOString().slice(0, 10);
  try {
    storage?.setItem("hearth-backup-snooze-until", until);
  } catch {
    /* private mode */
  }
  return until;
}
