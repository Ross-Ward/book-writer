/** Details, cover, and every way out of the app. */
import { app } from "./app.js";
import { bookWords, streak } from "./book.js";
import { coverJpeg, drawCover, PALETTES, STYLES } from "./cover.js";
import { toDocx } from "./export-docx.js";
import { toEpub } from "./export-epub.js";
import { PAGE_SIZES, toPdf } from "./export-pdf.js";
import { toMarkdown, toWebPage } from "./export-plain.js";
import { $main, settings } from "./shell.js";
import { deleteBook } from "./store.js";
import { button, confirmBox, download, field, fileName, h, number, plural, toast } from "./ui.js";

export function publishView() {
  const { book } = app;
  const canvas = h("canvas", { className: "cover", role: "img", "aria-label": "Cover preview" });
  const redraw = () => drawCover(canvas, book);
  const detail = (label, key, props = {}, hint) => field(label, h("input", { value: book[key], maxLength: 300, ...props, oninput: (e) => {
    book[key] = e.target.value;
    app.touch();
    redraw();
  } }), hint);

  const size = h("select", { onchange: (e) => { settings.page = e.target.value; } },
    Object.entries(PAGE_SIZES).map(([k, p]) => h("option", { value: k, selected: k === (settings.page ?? "trade") }, p.name)));
  const option = (key, label, fallback) => {
    const input = h("input", { type: "checkbox", checked: (settings[key] ?? fallback) === "yes", onchange: () => { settings[key] = input.checked ? "yes" : "no"; } });
    return { input, label: h("label", { className: "check" }, input, label) };
  };
  const smart = option("smart", "Turn straight quotes and -- into “curly quotes” and dashes", "yes");
  const cover = option("cover", "Include the cover (EPUB and PDF)", "yes");
  const report = h("p", { role: "status", className: "report" });

  const make = {
    epub: async () => {
      const c = cover.input.checked ? (await coverJpeg(book)).jpeg : undefined;
      return [toEpub(book, { cover: c, smart: smart.input.checked }), "epub", "application/epub+zip", "Opens in Apple Books, Kobo and Google Play Books, and can be sent to Kindle."];
    },
    pdf: async () => {
      const c = cover.input.checked ? await coverJpeg(book) : undefined;
      const { bytes, pages, missing } = toPdf(book, { page: size.value, cover: c, smart: smart.input.checked });
      const lost = missing.length ? ` ${plural(missing.length, "character")} could not be shown and became “?”: ${missing.slice(0, 12).join(" ")}. Use the web page and print it to PDF instead.` : "";
      return [bytes, "pdf", "application/pdf", `${plural(pages, "page")}.${lost}`];
    },
    docx: () => [toDocx(book, { smart: smart.input.checked }), "docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Chapters use Word's own headings, as most agents and editors ask for."],
    html: () => [toWebPage(book, { smart: smart.input.checked }), "html", "text/html", "One file you can open, print or put online."],
    md: () => [toMarkdown(book), "md", "text/markdown", "Plain text, for any other tool."],
    json: () => [JSON.stringify(book), "json", "application/json", "Keep this somewhere safe. Import it from the library to get the book back."],
  };
  const get = (key, label, about, props) => h("li", {},
    h("div", {}, h("strong", {}, label), h("small", {}, about)),
    button("Download", async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      report.textContent = "Working…";
      try {
        const [data, extension, type, note] = await make[key]();
        download(data, `${fileName(book.title)}.${extension}`, type);
        report.textContent = `${label} ready. ${note}`;
      } catch (err) {
        report.textContent = `Could not make the ${label}: ${err.message}`;
      }
      b.disabled = false;
    }, { "aria-label": `Download ${label}`, ...props }));

  const written = Object.entries(book.log).filter(([, n]) => n > 0).sort().slice(-14);
  const most = Math.max(1, ...written.map(([, n]) => n));
  const days = streak(book.log);

  $main.replaceChildren(h("div", { className: "publish" },
    h("section", {}, h("h2", {}, "Cover"), canvas,
      h("div", { className: "swatches", role: "group", "aria-label": "Cover colours" }, PALETTES.map((p, i) => {
        const b = button("", () => {
          book.cover.palette = i;
          app.touch();
          redraw();
          b.parentElement.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        }, { "aria-label": p.name, title: p.name, "aria-pressed": String(i === book.cover.palette), style: `background:linear-gradient(135deg, ${p.back} 55%, ${p.mark} 55%)` });
        return b;
      })),
      field("Layout", h("select", { onchange: (e) => { book.cover.style = e.target.value; app.touch(); redraw(); } },
        Object.entries(STYLES).map(([k, label]) => h("option", { value: k, selected: k === book.cover.style }, label)))),
      button("Download the cover", async () => download((await coverJpeg(book)).jpeg, `${fileName(book.title)} cover.jpg`, "image/jpeg"))),
    h("section", {}, h("h2", {}, "Details"),
      detail("Title", "title", { onchange: () => app.show("publish") }), detail("Subtitle", "subtitle"), detail("Author", "author"),
      field("Language", h("input", { value: book.language, pattern: "[a-z]{2,3}(-[A-Za-z0-9]{2,8})*", maxLength: 12, onchange: (e) => {
        if (e.target.validity.valid && e.target.value) { book.language = e.target.value; app.touch(); } else { e.target.value = book.language; toast("Use a language code such as en, en-IE or ga."); }
      } }), "A code such as en, en-IE or ga. E-readers use it for dictionaries and hyphenation."),
      field("Description", h("textarea", { value: book.description, rows: 4, maxLength: 10000, oninput: (e) => { book.description = e.target.value; app.touch(); } })),
      h("h2", {}, "Progress"),
      h("p", {}, `${plural(bookWords(book), "word")} in ${plural(book.chapters.length, "chapter")}.${days > 1 ? ` ${days} days in a row.` : ""}`),
      written.length > 0 && h("ol", { className: "days", "aria-label": "Words written per day" }, written.map(([d, n]) =>
        h("li", { title: `${d}: ${number(n)} words`, style: `--h:${n / most}` }, h("span", {}, `${d}: ${number(n)} words`))))),
    h("section", {}, h("h2", {}, "Download"),
      field("PDF page size", size), cover.label, smart.label,
      h("ul", { className: "formats" },
        get("epub", "EPUB", "For e-readers and bookshops", { className: "primary" }),
        get("pdf", "PDF", "Typeset pages, ready to print", { className: "primary" }),
        get("docx", "Word", "For editors and agents"),
        get("html", "Web page", "One self-contained file"),
        get("md", "Markdown", "Plain text"),
        get("json", "Backup", "The whole book, notes included")),
      report,
      h("h2", {}, "Delete"),
      h("p", { className: "hint" }, "Removes the book and its versions from this browser."),
      button("Delete this book", async () => {
        if (!(await confirmBox(`Delete “${book.title}”?`, `All ${plural(bookWords(book), "word")}, notes and versions will be gone for good. Download a backup first if you might want it again.`, "Delete for good"))) return;
        await app.save();
        await deleteBook(book.id);
        app.dirty = false;
        await app.library();
        toast("Book deleted.");
      }, { className: "danger" }))));
  redraw();
}
