/** The whole book at a glance: chapters as cards to fill in, reorder and plan. */
import { DEFAULT_URL, suggestOutline } from "./ai.js";
import { app } from "./app.js";
import { newChapter, STATUSES } from "./book.js";
import { $main, settings } from "./shell.js";
import { addVersion } from "./store.js";
import { countWords } from "./text.js";
import { button, confirmBox, dialog, field, h, iconButton, plural, toast } from "./ui.js";

export function outlineView() {
  const { book } = app;
  const cards = h("ol", { className: "cards" });
  const redraw = (focusId, selector = ".up") => {
    cards.replaceChildren(...book.chapters.map(card));
    const el = focusId && document.getElementById(`card-${focusId}`);
    el?.querySelector(`${selector}:not(:disabled)`)?.focus() ?? el?.querySelector(".open")?.focus();
  };
  const move = (c, to) => {
    const from = book.chapters.indexOf(c);
    if (to < 0 || to >= book.chapters.length || to === from) return;
    book.chapters.splice(from, 1);
    book.chapters.splice(to, 0, c);
    app.touch();
  };

  function card(c, i) {
    const words = countWords(c.text);
    const li = h("li", { id: `card-${c.id}`, className: `card s${c.status}` },
      h("div", { className: "row" },
        h("span", { className: "grip", draggable: true, title: "Drag to reorder", "aria-hidden": "true",
          ondragstart: (e) => { e.dataTransfer.setData("text/plain", c.id); e.dataTransfer.setDragImage(li, 20, 20); } }, String(i + 1)),
        h("input", { className: "title", value: c.title, maxLength: 300, "aria-label": `Title of chapter ${i + 1}`, oninput: (e) => { c.title = e.target.value; app.touch(); } })),
      h("textarea", { value: c.summary, rows: 4, placeholder: "What happens here?", "aria-label": `Summary of ${c.title}`, oninput: (e) => { c.summary = e.target.value; app.touch(); } }),
      h("div", { className: "row" },
        h("select", { "aria-label": `Status of ${c.title}`, onchange: (e) => { c.status = +e.target.value; li.className = `card s${c.status}`; app.touch(); } },
          STATUSES.map((s, n) => h("option", { value: n, selected: n === c.status }, s))),
        h("span", { className: "count" }, plural(words, "word")),
        h("span", { className: "grow" }),
        iconButton("up", `Move ${c.title} earlier`, () => { move(c, i - 1); redraw(c.id, ".up"); }, { className: "icon up", disabled: i === 0 }),
        iconButton("down", `Move ${c.title} later`, () => { move(c, i + 1); redraw(c.id, ".down"); }, { className: "icon down", disabled: i === book.chapters.length - 1 }),
        iconButton("trash", `Delete ${c.title}`, () => removeChapter(c, redraw)),
        button("Write", () => app.goto(c.id), { className: "open" })));
    li.ondragover = (e) => { e.preventDefault(); li.classList.add("over"); };
    li.ondragleave = () => li.classList.remove("over");
    li.ondrop = (e) => {
      e.preventDefault();
      li.classList.remove("over");
      const dragged = book.chapters.find((x) => x.id === e.dataTransfer.getData("text/plain"));
      if (dragged) { move(dragged, book.chapters.indexOf(c)); redraw(dragged.id); }
    };
    return li;
  }

  const idea = h("textarea", {
    value: book.description, rows: 3, maxLength: 10000, placeholder: "What is this book about, and who is it for?",
    oninput: (e) => { book.description = e.target.value; app.touch(); },
  });
  $main.replaceChildren(h("div", { className: "outline" },
    field("About this book", idea, "Also used as the description in the EPUB, and as background for writing help."),
    h("div", { className: "head" }, h("h1", {}, "Chapters"),
      h("div", { className: "buttons" },
        button("Suggest chapters", () => suggest(redraw), { title: "Uses a model on this computer, if you have Ollama" }),
        button("Add a chapter", () => { const c = newChapter(); book.chapters.push(c); app.touch(); redraw(c.id, ".title"); }, { className: "primary" }))),
    cards));
  redraw();
}

/** Delete with Undo; the text is also kept as a version. */
export async function removeChapter(c, redraw) {
  const { book } = app;
  if (book.chapters.length === 1) return toast("A book needs at least one chapter.");
  if (c.text.trim() && !(await confirmBox(`Delete “${c.title}”?`, `It has ${plural(countWords(c.text), "word")}. You can undo this for a few seconds.`, "Delete"))) return;
  const at = book.chapters.indexOf(c);
  await addVersion(book.id, c, "Before deleting");
  book.chapters.splice(at, 1);
  app.recount();
  app.touch();
  redraw(book.chapters[Math.min(at, book.chapters.length - 1)].id);
  toast(`Deleted “${c.title}”.`, { label: "Undo", run: () => {
    if (app.book !== book) return toast("Open the book again first.");
    book.chapters.splice(at, 0, c);
    app.recount();
    app.touch();
    app.show(app.view);
  } });
}

async function suggest(redraw) {
  const { book } = app;
  if (!settings.model) return toast("Choose a model first: open Write, then Help in the side panel.");
  const idea = h("textarea", { rows: 5, value: book.description, autofocus: true });
  const count = h("input", { type: "number", min: 2, max: 40, value: 12 });
  const list = h("ol", { className: "suggested" });
  const state = h("p", { role: "status" });
  const stop = new AbortController();
  let found = [];
  const accepted = await dialog("Suggest chapters", (close) => {
    const add = button("Add these chapters", () => close(true), { className: "primary", hidden: true });
    const go = button("Suggest", async () => {
      go.disabled = true;
      state.textContent = `Asking ${settings.model}…`;
      try {
        found = await suggestOutline({
          url: settings.ollama ?? DEFAULT_URL, model: settings.model, signal: stop.signal, book,
          idea: idea.value, count: Math.max(2, Math.min(40, count.valueAsNumber || 12)),
          onText: (t) => { state.textContent = `Writing… ${(t.match(/"title"/g) ?? []).length} chapters so far`; },
        });
        list.replaceChildren(...found.map((c) => h("li", {}, h("strong", {}, c.title), " ", c.summary)));
        state.textContent = "They will be added after your existing chapters. Empty ones you no longer want can be deleted.";
        add.hidden = false;
        go.textContent = "Try again";
      } catch (e) {
        if (!stop.signal.aborted) state.textContent = e.message;
      }
      go.disabled = false;
    });
    return [field("Your idea", idea), field("How many chapters", count), state, list,
      h("div", { className: "buttons" }, button("Cancel", () => close()), go, add)];
  }, { wide: true });
  stop.abort();
  if (!accepted) return;
  book.chapters.push(...found.map((c) => newChapter(c.title, c.summary)));
  app.touch();
  redraw();
  toast(`Added ${plural(found.length, "chapter")}.`);
}
