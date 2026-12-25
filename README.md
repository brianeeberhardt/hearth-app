# Hearth

Hearth is Amber’s personal library: a warm, offline-first Progressive Web App for cataloging books, tracking reading, and remembering who has what. Ada sits on the desk for tonight’s pick and shelf questions.

The earlier `hearth` project was consolidated into **hearth-app**. This repository is the home for the app.

## Live app

https://brianeeberhardt.github.io/hearth-app/

Hearth is a static site. It needs no server, no account, and no API keys. Catalog lookups use the public Open Library APIs, with Google Books as a fallback. Optional “Ask Ada” AI is bring-your-own-key and stays on the device.

## Add to the iPhone Home Screen

1. Open the live link in **Safari** (not Chrome or an in-app browser).
2. Tap **Share**.
3. Tap **Add to Home Screen**, then **Add**.
4. Open Hearth from the new icon. It runs standalone, keeps the library on the phone, and still works offline after the first load.

## What it does

- Catalog books with title, authors, ISBN, cover, year, publisher, pages, tags, format, shelf location, series, condition, and ownership.
- Add books by live barcode scan, barcode photo, batch scan, ISBN lookup, title/author/keyword search, cover photo, or manual entry.
- Track TBR, currently reading (with progress), read (date, half-star rating, favorite, review), DNF, and wishlist.
- Lend books to friends, mark returns, send a reminder, and track books borrowed from others.
- Keep a people directory, reading stats, and a yearly goal.
- Ask Ada in ordinary language: “short fantasy under 350 pages”, “unread by Novik”, “overdue”, “next in series”.
- Research an author for a full bibliography, and ask for books like the one in hand. Missing titles can go straight to Wishlist or TBR.
- Store everything in IndexedDB so hundreds of books and cover photos fit comfortably offline.
- Open Help (`?`) from any tab, or How to Use Hearth on the Data tab, for a short guide to cataloging, bookstore checks, series, loans, Ada, and backups.

## Backup and transfer

The library lives only on the device that saved it.

- **Export JSON** from Data for a full backup of books, people, loans, and settings. API keys are left out on purpose.
- **Import JSON** and choose merge or replace.
- **Export CSV** for spreadsheets, Goodreads, or StoryGraph. **Import CSV** accepts Hearth columns, Goodreads exports (including `="ISBN"` wrappers), and StoryGraph exports.
- To move phones: export JSON on the old device, open Hearth on the new one, import, then Add to Home Screen again.

## Local use

```bash
python3 -m http.server 4173
```

Then open `http://localhost:4173`. Service workers need HTTP, not a `file://` URL.

## Tests

```bash
npm test
npm run test:e2e
```
