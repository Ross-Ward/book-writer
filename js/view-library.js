/** All books, and the ways to start one. */
import { app } from "./app.js";
import { bookWords, docxToText, newBook, normalizeBook, splitChapters, streak, TEMPLATES } from "./book.js";
import { drawCover } from "./cover.js";
import { $main, settings } from "./shell.js";
import * as store from "./store.js";
import { button, dialog, field, h, plural, toast } from "./ui.js";

export async function libraryView() {
  const books = (await store.listBooks()).sort((a, b) => b.updatedAt - a.updatedAt);
  const files = h("input", { type: "file", accept: ".docx,.md,.markdown,.txt,.json", hidden: true });
  files.onchange = () => { if (files.files[0]) void importFile(files.files[0]); files.value = ""; };
  const actions = h("div", { className: "buttons" },
    button("Import a manuscript", () => files.click()),
    button("New book", createBook, { className: "primary" }), files);

  if (!books.length) {
    $main.replaceChildren(h("div", { className: "empty" },
      h("h1", {}, "Write your book"),
      h("p", {}, "Plan it, write it, and turn it into a real EPUB, print-ready PDF or Word file. Everything stays in this browser: no account, and nothing is uploaded."),
      actions));
  } else {
    $main.replaceChildren(h("div", { className: "library" },
      h("div", { className: "head" }, h("h1", {}, "Your books"), actions),
      h("ul", { className: "books" }, books.map((b) => {
        const cover = h("canvas", { "aria-hidden": "true" });
        drawCover(cover, b);
        const days = streak(b.log);
        return h("li", {}, h("button", { type: "button", className: "book", onclick: () => app.open(b.id) }, cover,
          h("strong", {}, b.title),
          h("span", {}, `${plural(bookWords(b), "word")} · ${plural(b.chapters.length, "chapter")}`),
          h("span", {}, days > 1 ? `${days} days in a row` : `Edited ${new Date(b.updatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`)));
      }))));
  }
  $main.ondragover = (e) => e.preventDefault();
  $main.ondrop = (e) => {
    e.preventDefault();
    if (!app.book && e.dataTransfer.files[0]) void importFile(e.dataTransfer.files[0]);
  };
}

async function createBook() {
  const title = h("input", { autofocus: true, maxLength: 200, placeholder: "Untitled book" });
  const author = h("input", { maxLength: 200, value: settings.author ?? "", autocomplete: "name" });
  const options = Object.entries(TEMPLATES).map(([key, t], i) => h("label", { className: "choice" },
    h("input", { type: "radio", name: "template", value: key, checked: !i }),
    h("span", {}, h("strong", {}, t.name), h("small", {}, t.about))));
  const chosen = await dialog("New book", (close) => {
    const form = h("form", { onsubmit: (e) => { e.preventDefault(); close(form.elements.template.value); } },
      field("Title", title), field("Author", author),
      h("fieldset", {}, h("legend", {}, "Start from"), options),
      h("div", { className: "buttons" }, button("Cancel", () => close()), h("button", { className: "primary" }, "Create")));
    return [form];
  });
  if (!chosen) return;
  settings.author = author.value.trim();
  await app.add(newBook({ title: title.value.trim() || undefined, author: author.value.trim(), template: chosen }), chosen === "blank" ? "write" : "outline");
}

async function importFile(file) {
  try {
    const name = file.name.replace(/\.[^.]+$/, "");
    if (/\.json$/i.test(file.name)) {
      let data;
      try { data = JSON.parse(await file.text()); } catch { throw new Error("This is not a Book Writer backup."); }
      const book = normalizeBook(data);
      await app.add(book, "write");
      return toast(`Restored “${book.title}”.`);
    }
    if (/\.doc$|\.pdf$|\.epub$/i.test(file.name)) throw new Error("Import takes Word (.docx), Markdown, plain text or a Book Writer backup.");
    const text = /\.docx$/i.test(file.name) ? await docxToText(new Uint8Array(await file.arrayBuffer())) : await file.text();
    const chapters = splitChapters(text);
    if (!chapters.length) throw new Error("There is no text in that file.");
    const book = newBook({ title: name, author: settings.author ?? "" });
    book.chapters = chapters;
    await app.add(book, "write");
    toast(`Imported ${plural(chapters.length, "chapter")}.`);
  } catch (e) {
    toast(`Could not import ${file.name}: ${e.message}`);
  }
}
