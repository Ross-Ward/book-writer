/** The book itself: plain data, templates, statistics, import and backup. */
import { countWords } from "./text.js";
import { readZipEntry } from "./zip.js";

export const STATUSES = ["Idea", "Draft", "Revised", "Done"];
export const id = () => crypto.randomUUID();

export function newChapter(title = "Untitled chapter", summary = "", text = "") {
  return { id: id(), title, summary, text, status: text ? 1 : 0, target: 0 };
}

/** Starting shapes. Each chapter comes with a prompt, never with filler text. */
export const TEMPLATES = {
  blank: { name: "Blank book", about: "One empty chapter.", chapters: [["Chapter 1", ""]] },
  novel: {
    name: "Novel", about: "Three acts in twelve chapters.", chapters: [
      ["An ordinary day", "Show the main character's normal life, and what is missing from it."],
      ["The disturbance", "Something happens that cannot be ignored."],
      ["Refusal", "Why would a sensible person walk away? Let them try."],
      ["Crossing over", "A choice that cannot be taken back. Act one ends."],
      ["New rules", "The world has changed. Who helps? Who lies?"],
      ["Trials", "Small wins and costly mistakes."],
      ["Midpoint", "A discovery turns everything around."],
      ["Closing in", "The opposition gets organised. Trust breaks."],
      ["The low point", "What they were counting on is lost. Act two ends."],
      ["A way through", "What have they learned that they could not have seen before?"],
      ["The climax", "They face it, using who they have become."],
      ["Afterwards", "A new ordinary day. What is different?"],
    ],
  },
  guide: {
    name: "How-to or business book", about: "One promise, kept step by step.", chapters: [
      ["The problem", "Who is this for, and what is it costing them?"],
      ["Why the usual advice fails", "What have they already tried?"],
      ["The idea", "Your approach in one sentence, then in one story."],
      ["Step one", "The smallest useful action."],
      ["Step two", "Build on it, with an example."],
      ["Step three", "The hard part. Be honest about it."],
      ["When it goes wrong", "Common mistakes and how to recover."],
      ["Making it last", "What to do next week, and next year."],
    ],
  },
  memoir: {
    name: "Memoir", about: "A life told around one question.", chapters: [
      ["The moment", "Open inside one scene that the whole book turns on."],
      ["Where I came from", "People, place, and what was never said."],
      ["The first crack", "When did the story you were told stop fitting?"],
      ["Leaving", "What you took with you and what you left."],
      ["The years between", "Choose three scenes, not a list of events."],
      ["Going back", "See the opening moment again, knowing more."],
      ["What I know now", "And what you still do not."],
    ],
  },
  essays: {
    name: "Essays or stories", about: "Separate pieces on one theme.",
    chapters: [["Introduction", "What ties these together?"], ["First piece", ""], ["Second piece", ""], ["Third piece", ""]],
  },
};

export function newBook({ title = "Untitled book", author = "", template = "blank" } = {}) {
  const now = Date.now();
  return {
    id: id(), rev: 0, title, subtitle: "", author, description: "", language: "en",
    createdAt: now, updatedAt: now, dailyGoal: 500, log: {}, notes: [],
    cover: { style: "frame", palette: 0 },
    chapters: (TEMPLATES[template] ?? TEMPLATES.blank).chapters.map(([t, s]) => newChapter(t, s)),
  };
}

export const bookWords = (book) => book.chapters.reduce((n, c) => n + countWords(c.text), 0);

/** Local calendar day, as YYYY-MM-DD. */
export function day(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}

/** Days in a row with writing, counting back from today (or from yesterday, if today has not started). */
export function streak(log, today = new Date()) {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let n = 0;
  if (!(log[day(d)] > 0)) d.setDate(d.getDate() - 1);
  for (; log[day(d)] > 0; d.setDate(d.getDate() - 1)) n++;
  return n;
}

/** Find text across the book. `chapters` is a list of {id, count}. */
export function pattern(query, { matchCase = false, wholeWord = false } = {}) {
  const safe = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['’]/g, "['’]").replace(/["“”]/g, '["“”]');
  return new RegExp(wholeWord ? `(?<![\\p{L}\\p{N}])${safe}(?![\\p{L}\\p{N}])` : safe, matchCase ? "gu" : "giu");
}

// --- backup and import ---------------------------------------------------------

const str = (v, max = 2e7) => (typeof v === "string" ? v.slice(0, max) : "");
const int = (v, lo, hi, fallback) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : fallback);

/** Turn untrusted JSON into a valid book with fresh ids. */
export function normalizeBook(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.chapters)) throw new Error("This is not a Book Writer backup.");
  const book = newBook({ title: str(raw.title, 300) || "Untitled book", author: str(raw.author, 300) });
  book.subtitle = str(raw.subtitle, 300);
  book.description = str(raw.description, 10000);
  book.language = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(raw.language) ? raw.language : "en";
  book.dailyGoal = int(raw.dailyGoal, 0, 100000, 500);
  book.cover = { style: str(raw.cover?.style, 20) || "frame", palette: int(raw.cover?.palette, 0, 99, 0) };
  for (const [k, v] of Object.entries(raw.log ?? {})) if (/^\d{4}-\d\d-\d\d$/.test(k) && Number.isFinite(v)) book.log[k] = Math.round(v);
  book.chapters = raw.chapters.filter((c) => c && typeof c === "object").map((c) => ({
    ...newChapter(str(c.title, 300) || "Untitled chapter", str(c.summary, 20000), str(c.text)),
    status: int(c.status, 0, STATUSES.length - 1, 0),
    target: int(c.target, 0, 1e6, 0),
  }));
  if (!book.chapters.length) book.chapters.push(newChapter("Chapter 1"));
  book.notes = (Array.isArray(raw.notes) ? raw.notes : []).filter((n) => n && typeof n === "object")
    .map((n) => ({ id: id(), title: str(n.title, 300), text: str(n.text, 200000) }));
  return book;
}

/**
 * Split a manuscript into chapters. Top-level headings win; without any, lines
 * such as "Chapter 7" or "Prologue" do the job. Text before the first one is kept.
 */
export function splitChapters(text) {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  const level = (re) => lines.filter((l) => re.test(l)).length;
  const plain = /^\s*((?:chapter|part)\s+(?:\d+|[ivxlc]+|[a-z]+(?:-[a-z]+)?)\b.{0,80}|prologue|epilogue|introduction|foreword|afterword)\s*$/i;
  const re = level(/^#\s+\S/) > 1 ? /^#\s+(.+)$/ : level(/^##\s+\S/) > 1 ? /^##\s+(.+)$/ : level(/^#\s+\S/) ? /^#\s+(.+)$/ : plain;
  const found = [];
  let current = { title: "", lines: [] };
  for (const line of lines) {
    const m = re.exec(line);
    if (m) {
      found.push(current);
      current = { title: m[1].replace(/\s*#+\s*$/, "").trim(), lines: [] };
    } else current.lines.push(line);
  }
  found.push(current);
  return found.map((c) => ({ title: c.title, text: c.lines.join("\n").trim() })).filter((c) => c.title || c.text)
    .map((c, i) => newChapter(c.title || (found.length > 2 ? "Opening" : `Chapter ${i + 1}`), "", c.text));
}

/** The text of a Word document, as our manuscript format. */
export async function docxToText(bytes) {
  const file = await readZipEntry(bytes, "word/document.xml");
  if (!file) throw new Error("This is not a Word document.");
  const xml = new TextDecoder().decode(file).replace(/<w:del\b[\s\S]*?<\/w:del>/g, "");
  const decode = (s) => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (_, e) =>
    ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[e] ?? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)));
  const on = (props, tag) => new RegExp(`<w:${tag}(?:\\s*/>|\\s+w:val="(?!0"|false"|none")[^"]*"\\s*/>)`).test(props);
  const out = [];
  for (const [, , p] of xml.matchAll(/<w:p(\s[^>]*)?>([\s\S]*?)<\/w:p>/g)) {
    const style = /<w:pStyle w:val="([^"]+)"/.exec(p)?.[1] ?? "";
    let line = "";
    for (const [, r] of p.matchAll(/<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g)) {
      const props = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(r)?.[1] ?? "";
      let t = "";
      for (const m of r.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br)\b[^>]*>/g)) t += m[1] !== undefined ? decode(m[1]) : " ";
      const mark = (on(props, "b") ? "**" : "") + (on(props, "i") ? "*" : "");
      const [, a, core, z] = /^(\s*)([\s\S]*?)(\s*)$/.exec(t);
      line += core && mark ? a + mark + core + [...mark].reverse().join("") + z : t;
    }
    line = line.replace(/\*\*\*\*|(?<!\*)\*\*(?=\s*$)(?<=\s\*\*)/g, "").trim();
    if (!line) continue;
    const heading = /^(?:heading|title)\s?(\d?)/i.exec(style);
    if (heading) line = `${"#".repeat(Math.min(3, +heading[1] || 1))} ${line.replace(/\*+/g, "")}`;
    else if (/quote/i.test(style)) line = `> ${line}`;
    else if (/<w:numPr>/.test(p) || /^list/i.test(style)) line = `- ${line.replace(/^•\s*/, "")}`;
    out.push(line);
  }
  return out.join("\n\n");
}
