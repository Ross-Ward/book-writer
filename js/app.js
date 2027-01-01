/** The app shell: which book and view is open, saving, and the top bar. */
import { bookWords, day, normalizeBook } from "./book.js";
import * as store from "./store.js";
import { $bar, $main, settings } from "./shell.js";
import { confirmBox, button, h, iconButton, number, toast } from "./ui.js";
import { libraryView } from "./view-library.js";
import { outlineView } from "./view-outline.js";
import { publishView } from "./view-publish.js";
import { writeView } from "./view-write.js";

const VIEWS = { write: ["Write", writeView], outline: ["Outline", outlineView], publish: ["Publish", publishView] };

/** Shared with the views. */
export const app = {
  book: null,
  view: "library",
  chapterId: null,
  /** Words in the book when last counted, for the daily log. */
  counted: 0,
  dirty: false,
  blocked: false,
  leave: null, // the open view's clean-up

  get chapter() {
    return this.book.chapters.find((c) => c.id === this.chapterId) ?? this.book.chapters[0];
  },
  /** Something changed: count words, log today's writing, save shortly. */
  touch() {
    const total = bookWords(this.book);
    const delta = total - this.counted;
    if (delta) {
      const today = day();
      this.book.log[today] = (this.book.log[today] ?? 0) + delta;
      this.counted = total;
    }
    this.book.updatedAt = Date.now();
    this.dirty = true;
    saveLabel("Saving…");
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), 500);
    progress();
  },
  /** Count words that were moved in or out (import, restore, delete) without logging them as writing. */
  recount() {
    this.counted = bookWords(this.book);
  },
  async save() {
    clearTimeout(this.timer);
    if (!this.book || !this.dirty || this.blocked) return this.saving;
    await this.saving;
    if (!this.dirty) return;
    this.dirty = false;
    const { book } = this;
    this.saving = store.saveBook(book).then(() => saveLabel("Saved"), (e) => {
      this.dirty = true;
      saveLabel("Not saved");
      if (e instanceof store.ConflictError) conflict();
      else toast(`Could not save: ${e.message}. Use Publish > Backup to keep a copy.`);
    });
    return this.saving;
  },
  async open(id, view = "write", chapterId = null) {
    await this.save();
    const book = await store.loadBook(id);
    if (!book) return this.library();
    Object.assign(this, { book, chapterId: chapterId ?? localStorage.getItem(`chapter:${id}`), dirty: false, blocked: false });
    this.recount();
    this.show(view);
  },
  show(view) {
    this.leave?.();
    this.leave = null;
    this.view = view;
    location.hash = `${this.book.id}/${view}`;
    document.title = `${this.book.title} · Book Writer`;
    bar();
    this.leave = VIEWS[view][1]() ?? null;
  },
  goto(chapterId, view = "write") {
    this.chapterId = chapterId;
    localStorage.setItem(`chapter:${this.book.id}`, chapterId);
    this.show(view);
  },
  async library() {
    await this.save();
    this.leave?.();
    Object.assign(this, { book: null, view: "library", leave: null });
    history.replaceState(null, "", location.pathname);
    document.title = "Book Writer";
    bar();
    await libraryView();
  },
  /** Store a new book and open it. */
  async add(book, view) {
    await store.saveBook(book);
    await this.open(book.id, view);
  },
};

async function conflict() {
  app.blocked = true;
  const reload = await confirmBox("This book is open in another tab",
    "It was changed there after you opened it here, so this tab has stopped saving. Open the newer copy? What you typed here will be kept as a separate book.", "Open the newer copy");
  if (!reload) return toast("This tab is not saving. Your text here is not safe yet.", { label: "Fix", run: conflict });
  const mine = normalizeBook(app.book);
  mine.title += " (from the other tab)";
  await store.saveBook(mine);
  app.dirty = false;
  await app.open(app.book.id, app.view);
  toast(`Your text from this tab is in the library as “${mine.title}”.`);
}

// --- top bar -------------------------------------------------------------------

const saved = h("span", { id: "saved" });
const saveLabel = (text) => { saved.textContent = text; };
const total = h("span", { id: "total" });
const today = h("span", { id: "today", role: "img" });

function progress() {
  const { book } = app;
  const words = Math.max(0, book.log[day()] ?? 0);
  total.textContent = `${number(app.counted)} words`;
  const share = book.dailyGoal ? Math.min(1, words / book.dailyGoal) : 0;
  today.style.setProperty("--share", share);
  today.classList.toggle("met", share >= 1);
  today.title = book.dailyGoal ? `${number(words)} of ${number(book.dailyGoal)} words today` : `${number(words)} words today`;
  today.setAttribute("aria-label", today.title);
}

function bar() {
  const { book } = app;
  const theme = iconButton("sun", "Light or dark", () => {
    settings.theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme();
  });
  if (!book) {
    $bar.replaceChildren(h("div", { className: "brand" }, h("img", { src: "public/icon.svg", alt: "", width: 28, height: 28 }), "Book Writer"), h("span", { className: "grow" }), theme);
    return;
  }
  saveLabel(app.dirty ? "Saving…" : "Saved");
  $bar.replaceChildren(
    iconButton("back", "Library", () => app.library()),
    h("strong", { className: "book-title", title: book.title }, book.title),
    h("nav", { "aria-label": "Views" }, Object.entries(VIEWS).map(([key, [label]]) =>
      button(label, () => app.show(key), { "aria-current": key === app.view ? "page" : undefined }))),
    h("span", { className: "grow" }),
    h("span", { className: "stats" }, saved, total, today),
    theme,
  );
  progress();
}

function applyTheme() {
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = settings.theme ?? (dark ? "dark" : "light");
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);

document.addEventListener("visibilitychange", () => { if (document.hidden) void app.save(); });
addEventListener("beforeunload", (e) => {
  if (!app.dirty) return;
  void app.save();
  e.preventDefault();
});
addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    void app.save();
  }
});

applyTheme();
try {
  const [, id, view] = /^#([0-9a-f-]{36})\/(\w+)$/.exec(location.hash) ?? [];
  if (id) await app.open(id, VIEWS[view] ? view : "write");
  else await app.library();
} catch (e) {
  $main.replaceChildren(h("div", { className: "empty" }, h("h1", {}, "Your library could not be opened"),
    h("p", {}, `The browser said: ${e.message}. Private windows and blocked site data both cause this.`)));
}
void navigator.storage?.persist?.(); // ask the browser not to clear the library when space is short
