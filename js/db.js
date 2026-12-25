import {
  blankLoan,
  blankPerson,
  defaultSettings,
  migrateLegacyBook,
  normalizeBook,
  today,
  uid,
} from "./model.js";

const DB_NAME = "hearth-v2";
const DB_VERSION = 2;
const LEGACY_DB = "hearth-amber-v1";
const STORES = ["books", "people", "loans", "settings", "cache"];

function openNamed(name, version, upgrade) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = () => upgrade && upgrade(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function openDb() {
  return openNamed(DB_NAME, DB_VERSION, (db) => {
    STORES.forEach((name) => {
      if (!db.objectStoreNames.contains(name)) {
        db.createObjectStore(name, { keyPath: name === "settings" ? "id" : "id" });
      }
    });
  });
}

async function getAll(store) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function put(store, value) {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).put(value);
  await txDone(tx);
}

async function putMany(store, values) {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  const os = tx.objectStore(store);
  values.forEach((v) => os.put(v));
  await txDone(tx);
}

async function del(store, id) {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).delete(id);
  await txDone(tx);
}

async function clearStore(store) {
  const db = await openDb();
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).clear();
  await txDone(tx);
}

async function readLegacyDb() {
  if (!indexedDB.databases) {
    try {
      const db = await openNamed(LEGACY_DB, 1);
      const names = [...db.objectStoreNames];
      if (!names.includes("books")) {
        db.close();
        return null;
      }
      const books = await new Promise((resolve, reject) => {
        const tx = db.transaction("books", "readonly");
        const req = tx.objectStore("books").getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      let people = [];
      if (names.includes("people")) {
        people = await new Promise((resolve, reject) => {
          const tx = db.transaction("people", "readonly");
          const req = tx.objectStore("people").getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        });
      }
      db.close();
      return { books, people };
    } catch {
      return null;
    }
  }
  const listed = await indexedDB.databases();
  if (!listed.some((d) => d.name === LEGACY_DB)) return null;
  const db = await openNamed(LEGACY_DB, 1);
  const books = db.objectStoreNames.contains("books")
    ? await new Promise((resolve, reject) => {
        const tx = db.transaction("books", "readonly");
        const req = tx.objectStore("books").getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      })
    : [];
  const people = db.objectStoreNames.contains("people")
    ? await new Promise((resolve, reject) => {
        const tx = db.transaction("people", "readonly");
        const req = tx.objectStore("people").getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      })
    : [];
  db.close();
  return { books, people };
}

function readLegacyLocalStorage() {
  const keys = ["hearth-amber-v1", "hearth", "hearth-library"];
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const data = JSON.parse(raw);
      if (Array.isArray(data)) return { books: data, people: [] };
      if (data && Array.isArray(data.books)) return { books: data.books, people: data.people || [] };
    } catch {
      /* ignore */
    }
  }
  return null;
}

export async function loadLibrary() {
  let books = await getAll("books");
  let people = await getAll("people");
  let loans = await getAll("loans");
  const settingsRows = await getAll("settings");
  let settings = { ...defaultSettings(), ...(settingsRows[0] || {}), id: "app" };

  if (!books.length && !people.length) {
    const legacy = (await readLegacyDb()) || readLegacyLocalStorage();
    if (legacy && ((legacy.books && legacy.books.length) || (legacy.people && legacy.people.length))) {
      const migrated = migrateLegacyLibrary(legacy);
      books = migrated.books;
      people = migrated.people;
      loans = migrated.loans;
      settings = { ...settings, migratedFrom: LEGACY_DB };
      await replaceLibrary({ books, people, loans, settings });
    }
  }

  return { books: books.map((b) => normalizeBook(b)), people, loans, settings };
}

export function migrateLegacyLibrary(legacy) {
  const people = (legacy.people || []).map((p) =>
    blankPerson({ id: p.id || uid(), name: p.name || "Friend", favorite: !!p.favorite, phone: p.phone || "", notes: p.notes || "" })
  );
  const books = [];
  const loans = [];
  for (const raw of legacy.books || []) {
    if (raw.ownership || raw.readingStatus) {
      books.push(raw);
      continue;
    }
    const { book, loanedTo, loanedAt } = migrateLegacyBook(raw);
    books.push(book);
    if (loanedTo) {
      let person = people.find((p) => p.name.toLowerCase() === loanedTo.toLowerCase());
      if (!person) {
        person = blankPerson({ name: loanedTo });
        people.push(person);
      }
      loans.push(
        blankLoan({
          bookId: book.id,
          personId: person.id,
          direction: "out",
          checkoutDate: loanedAt || today(),
          status: "active",
        })
      );
    }
  }
  return { books, people, loans };
}

export async function saveBook(book) {
  book.updatedAt = Date.now();
  await put("books", book);
  return book;
}

export async function deleteLoan(id) {
  await del("loans", id);
}

export async function deleteBook(id) {
  const loans = await getAll("loans");
  for (const loan of loans.filter((item) => item.bookId === id)) {
    await del("loans", loan.id);
  }
  await del("books", id);
}

export async function savePerson(person) {
  await put("people", person);
  return person;
}

export async function deletePerson(id) {
  await del("people", id);
}

export async function saveLoan(loan) {
  await put("loans", loan);
  return loan;
}

export async function saveSettings(settings) {
  await put("settings", { ...settings, id: "app" });
}

export async function replaceLibrary({ books, people, loans, settings }) {
  await clearStore("books");
  await clearStore("people");
  await clearStore("loans");
  await putMany("books", books || []);
  await putMany("people", people || []);
  await putMany("loans", loans || []);
  await saveSettings(settings || defaultSettings());
}

export async function mergeIntoLibrary(partial) {
  if (partial.books) await putMany("books", partial.books);
  if (partial.people) await putMany("people", partial.people);
  if (partial.loans) await putMany("loans", partial.loans);
  if (partial.settings) await saveSettings(partial.settings);
}

export async function clearSampleBooks(books) {
  const sampleIds = books.filter((b) => b.isSample).map((b) => b.id);
  const loans = await getAll("loans");
  for (const loan of loans.filter((item) => sampleIds.includes(item.bookId))) {
    await del("loans", loan.id);
  }
  for (const id of sampleIds) await del("books", id);
  return sampleIds;
}

export async function readCache(id) {
  try {
    const db = await openDb();
    const row = await new Promise((resolve, reject) => {
      const tx = db.transaction("cache", "readonly");
      const req = tx.objectStore("cache").get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (row) return row;
  } catch {
    /* fall through to localStorage */
  }
  try {
    const raw = localStorage.getItem("hearth-cache:" + id);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function writeCache(id, value) {
  const row = { id, value, savedAt: Date.now() };
  try {
    await put("cache", row);
  } catch {
    /* localStorage still keeps a copy */
  }
  try {
    localStorage.setItem("hearth-cache:" + id, JSON.stringify(row));
  } catch {
    /* quota or private mode */
  }
  return row;
}
