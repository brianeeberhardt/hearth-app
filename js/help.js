export const HELP_SECTIONS = [
  {
    id: "catalog",
    title: "Cataloging Your Books",
    body: "Add a book with Scan Barcode from the live camera or a photo, Scan Cover by pointing the camera at any front cover—Hearth reads the text on-device automatically, or uses AI vision if an AI key is added—Search by Title/Author/ISBN, or bulk import from a Goodreads / StoryGraph CSV on the Data tab.",
  },
  {
    id: "bookstore",
    title: "At the Bookstore",
    body: "Tap Check, then scan a barcode or cover before you buy. Hearth tells you instantly if the book is already Owned, on TBR, or Lent out, and you can add it in one tap if it is not on the shelf yet.",
  },
  {
    id: "series",
    title: "Series Tracker & Missing Gaps",
    body: "Adding a series name and volume number automatically tracks your progress and flags missing volumes. Open Series on the shelf, then tap any missing volume to add it straight to TBR.",
  },
  {
    id: "lending",
    title: "Lending to Friends",
    body: "Open a book and mark it Lent with the borrower name and due date. Edit those details anytime, or mark Returned when the book comes home. Overdue books highlight automatically on the Loans tab.",
  },
  {
    id: "discover",
    title: "Author Research, Books Like This & Ask Ada",
    body: "Tap any book to explore the author's full bibliography, including what you already own, or ask for similar reads with Books Like This. Use Ask Ada for natural-language shelf questions such as “short fantasy under 350 pages” or “overdue”.",
  },
  {
    id: "notes",
    title: "Quotes, Rooms, Formats & Re-reads",
    body: "On a book's page you can save favorite quotes and edit them anytime, tag a physical room or shelf location, filter the library by format, and log re-reads so Hearth remembers every pass through a story.",
  },
  {
    id: "backups",
    title: "Backups, Updates & Opening Sequence",
    body: "Everything stays private on your phone. Use Backup & Restore in Data to save a copy to iPhone Files. Tap Replay Opening anytime. iPhone Low Power Mode or Reduce Motion pauses video autoplay, so the opening may hold on the still poster instead. After Hearth updates, reopen the Home Screen icon so this copy can refresh.",
  },
];

export function helpSheetHtml() {
  const sections = HELP_SECTIONS.map(
    (section, index) => `<details class="help-section" id="help-${section.id}"${index === 0 ? " open" : ""}>
      <summary>${section.title}</summary>
      <p>${section.body}</p>
    </details>`
  ).join("");
  return `<div class="help-guide">
    <div class="sheet-head"><h2>How to Use Hearth</h2><button class="icon-btn" data-act="close" aria-label="Close">✕</button></div>
    <p class="hint">Tap a heading for a short answer. Amber can find the next step in a few seconds.</p>
    ${sections}
    <div class="stack help-actions">
      <button class="btn" type="button" data-act="help-replay">Replay Opening</button>
      <button class="btn ghost" type="button" data-act="help-backup">Go to Backup &amp; Data</button>
    </div>
  </div>`;
}
