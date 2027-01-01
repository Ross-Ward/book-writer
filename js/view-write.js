/** Writing: chapter list, editor, and a side panel with notes, checks, help and versions. */
import { DEFAULT_URL, listModels, runTask, TASKS } from "./ai.js";
import { app } from "./app.js";
import { id, newChapter, pattern, STATUSES } from "./book.js";
import { $main, settings } from "./shell.js";
import { addVersion, listVersions } from "./store.js";
import { countWords, parse, review, toHtml } from "./text.js";
import { button, dialog, field, h, iconButton, number, plural, toast } from "./ui.js";

const VERSION_EVERY = 10 * 60 * 1000;
let panel = "chapter";

export function writeView() {
  const { book } = app;
  const chapter = app.chapter;
  app.chapterId = chapter.id;
  let versionAt = Date.now();
  let job = null; // a running AI request
  let preview = false;
  let reviewTimer;

  // --- editor ---
  const editor = h("textarea", {
    id: "editor", value: chapter.text, spellcheck: true, lang: book.language, "aria-label": `Text of ${chapter.title}`,
    placeholder: chapter.summary || "Start writing…",
  });
  const page = h("article", { className: "manuscript", hidden: true, tabIndex: 0 });
  const count = h("span", { className: "count" });
  const showCount = () => {
    const { selectionStart: a, selectionEnd: b } = editor;
    const words = countWords(chapter.text);
    const goal = chapter.target ? ` of ${number(chapter.target)}` : "";
    count.textContent = b > a ? `${plural(countWords(editor.value.slice(a, b)), "word")} selected` : `${number(words)}${goal} words`;
  };
  editor.oninput = () => {
    chapter.text = editor.value;
    if (chapter.text && !chapter.status) {
      chapter.status = 1;
      drawList();
      if (panel === "chapter") drawPanel();
    }
    if (Date.now() - versionAt > VERSION_EVERY) {
      versionAt = Date.now();
      void addVersion(book.id, chapter, "Automatic");
    }
    app.touch();
    showCount();
    listCount.textContent = number(countWords(chapter.text));
    clearTimeout(reviewTimer);
    if (panel === "review") reviewTimer = setTimeout(reviewPanel, 700);
  };
  editor.onselect = editor.onkeyup = editor.onclick = showCount;

  /** Type text over a range so that the browser's own undo still works. */
  const type = (text, start = editor.selectionStart, end = editor.selectionEnd) => {
    if (preview) togglePreview();
    editor.focus();
    editor.setSelectionRange(start, end);
    const done = text ? document.execCommand("insertText", false, text) : document.execCommand("delete");
    if (!done) {
      editor.setRangeText(text, start, end, "end");
      editor.oninput();
    }
  };
  const wrap = (mark) => {
    const { selectionStart: a, selectionEnd: b, value } = editor;
    const inside = value.slice(a, b);
    const n = mark.length;
    if (value.slice(a - n, a) === mark && value.slice(b, b + n) === mark) {
      type(inside, a - n, b + n);
      editor.setSelectionRange(a - n, b - n);
    } else {
      const [, lead, core, tail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(inside);
      type(lead + mark + core + mark + tail);
      editor.setSelectionRange(a + lead.length + n, a + lead.length + n + core.length);
    }
  };
  const startLine = (prefix) => {
    const at = editor.value.lastIndexOf("\n", editor.selectionStart - 1) + 1;
    if (editor.value.startsWith(prefix, at)) type("", at, at + prefix.length);
    else type(prefix, at, at);
  };
  const sceneBreak = () => {
    const before = editor.value.slice(0, editor.selectionStart);
    type(`${!before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n"}***\n\n`);
  };
  const reveal = (start, end) => {
    if (preview) togglePreview();
    editor.focus();
    // Selecting after a caret move makes browsers scroll to it.
    editor.setSelectionRange(start, start);
    editor.blur();
    editor.focus();
    editor.setSelectionRange(start, end);
    showCount();
  };
  const previewButton = button("Preview", () => togglePreview(), { "aria-pressed": "false" });
  function togglePreview() {
    preview = !preview;
    previewButton.setAttribute("aria-pressed", String(preview));
    if (preview) page.innerHTML = `<h1></h1>${toHtml(parse(chapter.text, { smart: true }))}`; // toHtml escapes all text
    if (preview) page.firstChild.textContent = chapter.title;
    page.hidden = !preview;
    editor.hidden = heading.hidden = preview;
  }

  editor.onkeydown = (e) => {
    const key = e.key.toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (key === "b") e.preventDefault(), wrap("**");
    else if (key === "i") e.preventDefault(), wrap("*");
  };
  const keys = (e) => {
    if (document.querySelector("dialog[open]")) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === "f") e.preventDefault(), void find();
    else if (e.key === "Escape" && document.body.classList.contains("focus")) focusMode(false);
    else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const next = book.chapters[book.chapters.indexOf(chapter) + (e.key === "ArrowUp" ? -1 : 1)];
      if (next) app.goto(next.id);
    }
  };
  addEventListener("keydown", keys);
  const focusMode = (on) => {
    document.body.classList.toggle("focus", on);
    (preview ? page : editor).focus();
    if (on) toast("Focus mode. Press Esc to leave.");
  };
  const toggle = (name) => document.body.classList.toggle(name);

  // --- chapter list ---
  const list = h("ol", {});
  let listCount = h("span");
  function drawList() {
    list.replaceChildren(...book.chapters.map((c, i) => {
      const words = h("span", { className: "count" }, number(countWords(c.text)));
      if (c === chapter) listCount = words;
      return h("li", {}, h("button", {
        type: "button", className: `s${c.status}`, title: `${c.title} (${STATUSES[c.status]})`, "aria-current": c === chapter ? "true" : undefined,
        onclick: () => { document.body.classList.remove("show-list"); app.goto(c.id); },
      }, h("i", { "aria-hidden": "true" }), h("span", { className: "name" }, c.title || `Chapter ${i + 1}`), words));
    }));
  }

  // --- side panel ---
  const side = h("div", { className: "panel-body" });
  const tabs = h("div", { className: "tabs", role: "tablist" });
  const PANELS = { chapter: ["Chapter", chapterPanel], notes: ["Notes", notesPanel], review: ["Review", reviewPanel], help: ["Help", helpPanel], versions: ["Versions", versionsPanel] };
  function drawPanel(key = panel) {
    panel = key;
    tabs.replaceChildren(...Object.entries(PANELS).map(([k, [label]]) =>
      button(label, () => drawPanel(k), { role: "tab", "aria-selected": String(k === panel) })));
    side.replaceChildren();
    void PANELS[panel][1]();
  }

  function chapterPanel() {
    side.append(
      field("Title", h("input", { value: chapter.title, maxLength: 300, oninput: (e) => { chapter.title = heading.value = e.target.value; app.touch(); drawList(); } })),
      field("Summary", h("textarea", { value: chapter.summary, rows: 6, placeholder: "What happens here?", oninput: (e) => {
        chapter.summary = e.target.value;
        editor.placeholder = chapter.summary || "Start writing…";
        app.touch();
      } })),
      field("Status", h("select", { onchange: (e) => { chapter.status = +e.target.value; app.touch(); drawList(); } },
        STATUSES.map((s, i) => h("option", { value: i, selected: i === chapter.status }, s)))),
      field("Word target for this chapter", h("input", { type: "number", min: 0, step: 100, value: chapter.target || "", placeholder: "None", oninput: (e) => {
        chapter.target = Math.max(0, Math.round(e.target.valueAsNumber) || 0);
        app.touch();
        showCount();
      } })),
      field("Words a day for this book", h("input", { type: "number", min: 0, step: 50, value: book.dailyGoal, oninput: (e) => {
        book.dailyGoal = Math.max(0, Math.round(e.target.valueAsNumber) || 0);
        app.touch();
      } })));
  }

  function notesPanel() {
    const draw = (focusLast) => {
      side.replaceChildren(
        h("p", { className: "hint" }, "People, places, timelines: anything to keep beside you. Notes are not part of the book."),
        ...book.notes.map((n) => h("div", { className: "note" },
          h("div", { className: "row" },
            h("input", { value: n.title, placeholder: "Name", "aria-label": "Note name", maxLength: 300, oninput: (e) => { n.title = e.target.value; app.touch(); } }),
            iconButton("trash", `Delete note ${n.title}`, () => {
              const at = book.notes.indexOf(n);
              book.notes.splice(at, 1);
              app.touch();
              draw();
              toast("Note deleted.", { label: "Undo", run: () => { book.notes.splice(at, 0, n); app.touch(); if (panel === "notes") draw(); } });
            })),
          h("textarea", { value: n.text, rows: 4, "aria-label": "Note text", oninput: (e) => { n.text = e.target.value; app.touch(); } }))),
        button("Add a note", () => { book.notes.push({ id: id(), title: "", text: "" }); app.touch(); draw(true); }));
      if (focusLast) side.querySelector(".note:last-of-type input").focus();
    };
    draw();
  }

  function reviewPanel() {
    const r = review(chapter.text);
    const jump = (x) => button(x.text.length > 90 ? `${x.text.slice(0, 90)}…` : x.text, () => reveal(x.index, x.index + x.length), { className: "jump" });
    const section = (title, items, none) => [h("h3", {}, title), items.length ? h("ul", {}, items.map((i) => h("li", {}, i))) : h("p", { className: "hint" }, none)];
    side.replaceChildren(
      h("p", {}, r.words ? `${plural(r.words, "word")}, about ${plural(r.minutes, "minute")} to read. Sentences average ${plural(r.average, "word")}.` : "Nothing to review yet."),
      ...section("Repeated by accident?", r.doubled.map(jump), "No doubled words."),
      ...section("Very long sentences", r.long.map(jump), "None over 40 words."),
      ...section("Words you use a lot", r.frequent.map((f) => button(`${f.word} × ${f.count}`, () => find(f.word), { className: "jump" })), "Nothing stands out."));
  }

  async function versionsPanel() {
    const all = await listVersions(chapter.id);
    if (panel !== "versions") return;
    side.replaceChildren(
      h("p", { className: "hint" }, "Copies of this chapter are kept as you write, and before anything large is replaced."),
      button("Keep a copy now", async () => {
        toast((await addVersion(book.id, chapter, "Saved by you")) ? "Copy kept." : "Nothing has changed since the last copy.");
        void versionsPanel();
      }),
      h("ul", { className: "versions" }, all.map((v) => h("li", {}, button("", () => void showVersion(v), { className: "jump" })))));
    side.querySelectorAll(".versions button").forEach((b, i) => b.append(
      h("strong", {}, new Date(all[i].at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })), h("span", {}, `${all[i].label} · ${plural(countWords(all[i].text), "word")}`)));
  }
  async function showVersion(v) {
    const restore = await dialog(`${v.title}, ${new Date(v.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`, (close) => [
      h("pre", { className: "old", tabIndex: 0 }, v.text),
      h("div", { className: "buttons" }, button("Close", () => close()), button("Bring this back", () => close(true), { className: "primary" }))], { wide: true });
    if (!restore) return;
    await addVersion(book.id, chapter, "Before restoring");
    replaceAll(v.text);
    toast("Restored. What was here before is in the list too.");
    void versionsPanel();
  }
  /** Swap the whole chapter without counting it as today's writing. */
  function replaceAll(text) {
    chapter.text = text;
    editor.value = text;
    if (preview) togglePreview();
    app.recount();
    app.touch();
    showCount();
    drawList();
  }

  async function helpPanel() {
    const url = settings.ollama ?? DEFAULT_URL;
    side.replaceChildren(h("p", { className: "hint" }, "Looking for Ollama…"));
    let models;
    try {
      models = await listModels(url);
    } catch {
      models = null;
    }
    if (panel !== "help") return;
    const address = field("Ollama address", h("input", { value: url, onchange: (e) => { settings.ollama = e.target.value.trim().replace(/\/+$/, "") || DEFAULT_URL; void helpPanel(); } }));
    if (!models?.length) {
      side.replaceChildren(
        h("p", {}, models ? "Ollama is running but has no models yet. In a terminal, run: ollama pull llama3.2" : "Writing help is optional. It uses a model on your own computer through Ollama, which is not answering right now."),
        h("p", { className: "hint" }, "Get it free from ollama.com, start it, then try again. If this page is not on localhost, Ollama also has to be told to allow it (OLLAMA_ORIGINS)."),
        address, button("Try again", () => void helpPanel()));
      return;
    }
    if (!models.includes(settings.model)) settings.model = models.find((m) => /^(llama3|gemma|qwen)/.test(m) && !/cod/.test(m)) ?? models[0];
    const out = h("div", { className: "answer", hidden: true });
    const run = (key) => button(TASKS[key].label, () => void help(key, out));
    side.replaceChildren(
      h("p", { className: "hint" }, "Runs on your computer. You see every suggestion before it touches your text."),
      field("Model", h("select", { onchange: (e) => { settings.model = e.target.value; } }, models.map((m) => h("option", { value: m, selected: m === settings.model }, m)))),
      run("continue"),
      h("h3", {}, "On the selected text"), h("div", { className: "buttons" }, run("tighten"), run("grammar"), run("vivid")),
      h("h3", {}, "On the whole chapter"), h("div", { className: "buttons" }, run("summary"), run("feedback")),
      out);
  }

  async function help(key, out) {
    const task = TASKS[key];
    const { selectionStart: start, selectionEnd: end } = editor;
    const selection = chapter.text.slice(start, end);
    if (task.kind === "replace" && !selection.trim()) return toast("Select some text first.");
    if (task.kind === "replace" && selection.length > 12000) return toast("That is a lot at once. Select a page or two.");
    if ((key === "summary" || key === "feedback") && !chapter.text.trim()) return toast("There is no text in this chapter yet.");
    job?.abort();
    const mine = (job = new AbortController());
    const text = h("div", { className: "text", tabIndex: 0 }, "Thinking…");
    const controls = h("div", { className: "buttons" }, button("Stop", () => mine.abort()));
    out.hidden = false;
    out.replaceChildren(h("h3", {}, task.label), text, controls);
    out.scrollIntoView({ block: "nearest" });
    let answer = "";
    let note = "";
    try {
      answer = await runTask(key, {
        url: settings.ollama ?? DEFAULT_URL, model: settings.model, signal: mine.signal,
        book, chapter, before: chapter.text.slice(0, start), selection, onText: (t) => { answer = t; text.textContent = t || "Thinking…"; },
      });
    } catch (e) {
      if (job !== mine) return; // replaced by a newer request, or the view closed
      note = mine.signal.aborted ? "Stopped." : e.message;
    }
    if (job !== mine) return;
    job = null;
    text.textContent = answer || note || "The model sent nothing back. Try again or pick another model.";
    const drop = button("Discard", () => { out.hidden = true; out.replaceChildren(); });
    if (!answer) return controls.replaceChildren(drop);
    const use = {
      insert: ["Insert", () => {
        const before = chapter.text.slice(0, start);
        type((before && !/\s$/.test(before) && /[.!?”"’]$/.test(before) ? "\n\n" : before && !/\s$/.test(before) ? " " : "") + answer, start, start);
      }],
      replace: ["Replace the selection", () => {
        // The text may have moved while the model was writing.
        const at = chapter.text.slice(start, end) === selection ? start : chapter.text.indexOf(selection);
        if (at < 0) return toast("That passage has changed since. Copy the suggestion instead."), false;
        void addVersion(book.id, chapter, `Before “${task.label}”`);
        const tail = /\s*$/.exec(selection)[0];
        type(answer + tail, at, at + selection.length);
      }],
      summary: ["Use as the summary", () => { chapter.summary = answer; app.touch(); toast("Summary updated."); }],
    }[task.kind];
    controls.replaceChildren(
      ...(use ? [button(use[0], () => { if (use[1]() !== false) drop.click(); }, { className: "primary" })] : []),
      button("Copy", () => navigator.clipboard.writeText(answer).then(() => toast("Copied."), () => toast("The browser blocked copying."))), drop);
  }

  // --- find and replace, across the book ---
  async function find(start = editor.value.slice(editor.selectionStart, editor.selectionEnd)) {
    const query = h("input", { value: start.includes("\n") ? "" : start, autofocus: true });
    const swap = h("input");
    const matchCase = h("input", { type: "checkbox" });
    const wholeWord = h("input", { type: "checkbox" });
    const results = h("div", { className: "results" });
    const state = h("p", { role: "status" });
    const re = () => pattern(query.value, { matchCase: matchCase.checked, wholeWord: wholeWord.checked });
    await dialog("Find in the book", (close) => {
      const replace = button("Replace all", async () => {
        const hits = book.chapters.filter((c) => re().test(c.text));
        for (const c of hits) {
          await addVersion(book.id, c, `Before replacing “${query.value}”`);
          c.text = c.text.replace(re(), () => swap.value);
        }
        replaceAll(chapter.text);
        close();
        toast(`Replaced in ${plural(hits.length, "chapter")}. The old text is under Versions.`);
      });
      const search = () => {
        results.replaceChildren();
        let total = 0;
        for (const c of query.value ? book.chapters : []) {
          const found = [...c.text.matchAll(re())];
          total += found.length;
          if (!found.length) continue;
          results.append(h("h3", {}, `${c.title} (${found.length})`), ...found.slice(0, 20).map((m) => {
            const end = m.index + m[0].length;
            return h("button", { type: "button", className: "jump", onclick: () => {
              close();
              if (c === chapter) return reveal(m.index, end);
              app.goto(c.id);
              const next = document.getElementById("editor");
              next.focus();
              next.setSelectionRange(m.index, end);
            } }, c.text.slice(Math.max(0, m.index - 40), m.index), h("mark", {}, m[0]), c.text.slice(end, end + 50));
          }));
        }
        state.textContent = query.value ? (total ? `${number(total)} match${total === 1 ? "" : "es"}` : "No matches.") : "";
        replace.disabled = !total;
      };
      for (const el of [query, matchCase, wholeWord]) el.oninput = search;
      search();
      return [field("Find", query), field("Replace with", swap),
        h("div", { className: "row" }, h("label", { className: "check" }, matchCase, "Match case"), h("label", { className: "check" }, wholeWord, "Whole words")),
        state, results, h("div", { className: "buttons" }, button("Close", () => close()), replace)];
    }, { wide: true });
  }

  // --- put it together ---
  const heading = h("input", { className: "heading", value: chapter.title, maxLength: 300, "aria-label": "Chapter title", oninput: (e) => {
    chapter.title = e.target.value;
    app.touch();
    drawList();
  }, onchange: () => { if (panel === "chapter") drawPanel(); }, onkeydown: (e) => { if (e.key === "Enter") editor.focus(); } });
  const tool = (label, title, run, className = "") => button(label, run, { title, "aria-label": title, className, onmousedown: (e) => e.preventDefault() });
  $main.replaceChildren(h("div", { className: "write" },
    h("aside", { className: "chapters", "aria-label": "Chapters" }, list,
      button("Add a chapter", () => {
        const c = newChapter();
        book.chapters.splice(book.chapters.indexOf(chapter) + 1, 0, c);
        app.touch();
        app.goto(c.id);
        document.querySelector(".heading").select();
      })),
    h("section", { className: "desk", "aria-label": "Editor" },
      h("div", { className: "tools", role: "toolbar", "aria-label": "Formatting" },
        iconButton("list", "Chapters", () => toggle("show-list"), { className: "icon narrow" }),
        tool("B", "Bold (Ctrl+B)", () => wrap("**"), "b"), tool("I", "Italic (Ctrl+I)", () => wrap("*"), "i"),
        tool("Heading", "Heading", () => startLine("## ")), tool("Quote", "Quote", () => startLine("> ")), tool("* * *", "Scene break", sceneBreak),
        h("span", { className: "grow" }), count, previewButton,
        iconButton("search", "Find and replace (Ctrl+F)", () => void find()), iconButton("focus", "Focus mode", () => focusMode(true)),
        iconButton("panel", "Side panel", () => toggle("show-panel"), { className: "icon medium" })),
      h("div", { className: "sheet" }, heading, editor, page)),
    h("aside", { className: "panel", "aria-label": "Chapter tools" }, tabs, side)));
  drawList();
  drawPanel();
  showCount();

  return () => {
    removeEventListener("keydown", keys);
    clearTimeout(reviewTimer);
    document.body.classList.remove("focus", "show-list", "show-panel");
    const running = job;
    job = null;
    running?.abort();
    if (Date.now() - versionAt > VERSION_EVERY / 5) void addVersion(book.id, chapter, "Automatic");
  };
}
