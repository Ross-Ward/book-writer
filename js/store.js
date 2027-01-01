/**
 * Saving. Books and chapter versions live in this browser's IndexedDB.
 * Every save checks that nobody else (another tab) has saved since we loaded,
 * so an old tab can never quietly overwrite newer writing.
 */
let opening;
function open() {
  return (opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("book-writer", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("books", { keyPath: "id" });
      req.result.createObjectStore("versions", { keyPath: "id" }).createIndex("chapter", "chapterId");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
const result = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function work(mode, run) {
  const tx = (await open()).transaction(["books", "versions"], mode);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("The browser stopped the save."));
  });
  const value = await run(tx.objectStore("books"), tx.objectStore("versions"), tx);
  await done;
  return value;
}

export class ConflictError extends Error {}

export const listBooks = () => work("readonly", (books) => result(books.getAll()));
export const loadBook = (id) => work("readonly", (books) => result(books.get(id)));

/** Save and move `book.rev` on. Throws ConflictError if the stored copy is newer. */
export async function saveBook(book) {
  const copy = structuredClone(book);
  const conflict = await work("readwrite", async (books) => {
    const stored = await result(books.get(copy.id));
    if (stored && stored.rev !== copy.rev) return true;
    copy.rev++;
    books.put(copy);
    return false;
  });
  if (conflict) throw new ConflictError("This book was changed in another tab.");
  book.rev = copy.rev;
}

export const deleteBook = (id) => work("readwrite", async (books, versions) => {
  books.delete(id);
  for (const v of await result(versions.getAll())) if (v.bookId === id) versions.delete(v.id);
});

const KEEP = 40;
export const listVersions = async (chapterId) =>
  (await work("readonly", (_, versions) => result(versions.index("chapter").getAll(chapterId)))).sort((a, b) => b.at - a.at);

/** Keep a copy of a chapter's text, unless it is empty or the same as the last copy. */
export const addVersion = (bookId, chapter, label) => {
  const entry = { id: crypto.randomUUID(), bookId, chapterId: chapter.id, title: chapter.title, text: chapter.text, label, at: Date.now() };
  return work("readwrite", async (_, versions) => {
    if (!entry.text.trim()) return false;
    const all = (await result(versions.index("chapter").getAll(entry.chapterId))).sort((a, b) => b.at - a.at);
    if (all[0]?.text === entry.text) return false;
    versions.put(entry);
    for (const old of all.slice(KEEP - 1)) versions.delete(old.id);
    return true;
  });
};
