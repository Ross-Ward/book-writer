/** Everything that does not need a browser. Run: npm test */
import test from "node:test";
import assert from "node:assert/strict";
import { countWords, curly, inline, parse, review, toHtml } from "../js/text.js";
import { day, docxToText, newBook, newChapter, normalizeBook, pattern, splitChapters, streak, TEMPLATES } from "../js/book.js";
import { crc32, readZipEntry, writeZip } from "../js/zip.js";
import { toEpub } from "../js/export-epub.js";
import { toDocx } from "../js/export-docx.js";
import { PAGE_SIZES, toPdf } from "../js/export-pdf.js";
import { toMarkdown, toWebPage } from "../js/export-plain.js";

const text = (bytes) => new TextDecoder().decode(bytes);
const latin1 = (bytes) => Buffer.from(bytes).toString("latin1");
const SAMPLE = `She said "wait" -- and *then* ran.\n\nA second **bold & <odd>** line\nthat continues.\n\n***\n\n## A heading\n\n> Quoted words\n\n- one\n- two\n\n3. three\n4. four`;
function sample() {
  const b = newBook({ title: 'Salt & "Iron"', author: "Áine Ó Sé" });
  b.chapters = [newChapter("The Tide", "", SAMPLE), newChapter("Ebb <2>", "", "Short.")];
  return b;
}

test("inline styles, including ones that are not closed", () => {
  assert.deepEqual(inline("a *b* **c** ***d***"), [
    { text: "a " }, { text: "b", italic: true }, { text: " " }, { text: "c", bold: true }, { text: " " }, { text: "d", bold: true, italic: true }]);
  assert.deepEqual(inline("2 * 3 * 4 and snake_case_name"), [{ text: "2 * 3 * 4 and snake_case_name" }]);
  assert.deepEqual(inline("**a *b* c**"), [{ text: "a ", bold: true }, { text: "b", bold: true, italic: true }, { text: " c", bold: true }]);
  assert.deepEqual(inline("\\*not\\*"), [{ text: "*not*" }]);
});

test("blocks", () => {
  assert.deepEqual(parse(SAMPLE).map((b) => b.type), ["p", "p", "break", "h2", "quote", "li", "li", "li", "li"]);
  assert.deepEqual(parse("It was\n1984. Cold.").map((b) => b.type), ["p"]);
  assert.match(toHtml(parse(SAMPLE)), /<ul>\n<li>one<\/li>\n<li>two<\/li>\n<\/ul>\n<ol start="3">/);
  assert.match(toHtml(parse("<script>alert(1)</script>")), /&lt;script&gt;/);
});

test("curly quotes", () => {
  assert.equal(curly(`"It's," he said, "the '90s."`), "“It’s,” he said, “the ’90s.”");
  assert.equal(curly(`*"Go!"* -- 'now'`), "*“Go!”* — ‘now’");
  assert.equal(curly("---"), "---");
});

test("word counts cope with accents, hyphens and apostrophes", () => {
  assert.equal(countWords("Seán’s well-known café — isn't it?"), 5);
  assert.equal(countWords("  \n * * * "), 0);
});

test("review points at real places in the text", () => {
  const t = `He went to the the shop. ${"word ".repeat(45)}end. She had had enough.`;
  const r = review(t);
  assert.deepEqual(r.doubled.map((d) => t.slice(d.index, d.index + d.length))[0], "the the");
  assert.ok(!r.doubled.some((d) => d.text === "had had"));
  assert.equal(r.long.length, 1);
  assert.equal(t.slice(r.long[0].index, r.long[0].index + 9), "word word");
  assert.equal(r.frequent[0].word, "word");
  assert.deepEqual(review("").words, 0);
});

test("find treats the query as plain text and quotes as equal", () => {
  assert.equal("a.b a+b A.B".match(pattern("a.b")).length, 2);
  assert.equal("don’t don't".match(pattern("don't")).length, 2);
  assert.equal("cat concat cat.".match(pattern("cat", { wholeWord: true })).length, 2);
});

test("streak counts back from today or yesterday", () => {
  const today = new Date(2027, 0, 2);
  assert.equal(day(today), "2027-01-02");
  assert.equal(streak({ "2027-01-02": 5, "2027-01-01": 9, "2026-12-31": 1, "2026-12-29": 4 }, today), 3);
  assert.equal(streak({ "2027-01-01": 9 }, today), 1);
  assert.equal(streak({ "2026-12-31": 9, "2027-01-02": 0 }, today), 0);
});

test("manuscripts split into chapters", () => {
  const titles = (s) => splitChapters(s).map((c) => c.title);
  assert.deepEqual(titles("# One\na\n# Two\nb"), ["One", "Two"]);
  assert.deepEqual(titles("# My Book\n\n## One\na\n## Two\nb"), ["Opening", "One", "Two"]);
  assert.deepEqual(titles("Prologue\n\nx\n\nChapter 1\n\ny\n\nCHAPTER TWO: Rain\n\nz"), ["Prologue", "Chapter 1", "CHAPTER TWO: Rain"]);
  assert.deepEqual(titles("Just text. Chapter 1 is mentioned here."), ["Chapter 1"]);
  assert.match(splitChapters("# My Book\n\nhello\n\n## One\na\n## Two\nb")[0].text, /hello/);
});

test("backups are checked and given new ids", () => {
  const b = sample();
  const back = normalizeBook(JSON.parse(JSON.stringify(b)));
  assert.equal(back.chapters[0].text, b.chapters[0].text);
  assert.notEqual(back.id, b.id);
  assert.throws(() => normalizeBook({ hello: 1 }), /not a Book Writer backup/);
  const odd = normalizeBook({ title: 5, language: '"><x', dailyGoal: -4, chapters: [null, { status: 99, text: 7 }] });
  assert.deepEqual([odd.title, odd.language, odd.dailyGoal, odd.chapters.length, odd.chapters[0].status, odd.chapters[0].text], ["Untitled book", "en", 0, 1, 3, ""]);
});

test("zip files round-trip", async () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const z = writeZip([{ name: "a.txt", data: "hi" }, { name: "b/ü.txt", data: "there" }]);
  assert.equal(text(await readZipEntry(z, "b/ü.txt")), "there");
  assert.equal(await readZipEntry(z, "nope"), null);
  await assert.rejects(readZipEntry(new Uint8Array(50), "a"), /not a valid document/);
});

test("epub has its parts, in order, with everything escaped", async () => {
  const e = toEpub(sample(), { cover: Uint8Array.of(0xff, 0xd8) });
  assert.equal(latin1(e.subarray(30, 58)), "mimetypeapplication/epub+zip");
  const opf = text(await readZipEntry(e, "OEBPS/content.opf"));
  assert.match(opf, /<dc:title>Salt &amp; &quot;Iron&quot;<\/dc:title>/);
  for (const [, id] of opf.matchAll(/idref="([^"]+)"/g)) assert.ok(opf.includes(`<item id="${id}"`), id);
  for (const [, href] of opf.matchAll(/href="([^"]+)"/g)) assert.ok(await readZipEntry(e, `OEBPS/${href}`), href);
  assert.match(text(await readZipEntry(e, "OEBPS/chapter-2.xhtml")), /<h1>Ebb &lt;2&gt;<\/h1>/);
  assert.match(text(await readZipEntry(e, "OEBPS/chapter-1.xhtml")), /“wait” — and <em>then<\/em>/);
});

test("a Word export can be imported again", async () => {
  const back = splitChapters(await docxToText(toDocx(sample(), { smart: false })));
  assert.deepEqual(back.slice(-2).map((c) => c.title), ["The Tide", "Ebb <2>"]);
  assert.match(back.at(-2).text, /and \*then\* ran\./);
  assert.match(back.at(-2).text, /\*\*bold & <odd>\*\*/);
  assert.match(back.at(-2).text, /## A heading\n\n> \*?Quoted words/);
});

test("the pdf index points at every object, for every page size", () => {
  const b = sample();
  b.chapters[0].text += `\n\n${"The rain came in sideways over the harbour wall. ".repeat(900)}`;
  for (const page of Object.keys(PAGE_SIZES)) {
    const { bytes, pages, missing } = toPdf(b, { page });
    const s = latin1(bytes);
    const start = +/startxref\n(\d+)/.exec(s)[1];
    const rows = s.slice(start).match(/\d{10} 00000 n /g);
    rows.forEach((r, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, +r.slice(0, 10)), `${page}: object ${i + 1}`));
    assert.equal(s.match(/\/Type \/Page /g).length, pages);
    assert.ok(pages > 10);
    assert.deepEqual(missing, []);
  }
});

test("pdf lines stay inside the margins", () => {
  const b = sample();
  b.chapters[0].text = `${"Seánadóir wandered *slowly* “homeward” past **unbelievably** long boats. ".repeat(300)}\n\nhttps://example.com/${"x".repeat(300)}`;
  const s = latin1(toPdf(b).bytes);
  const starts = [...s.matchAll(/BT (\S+) (\S+) Td (\S+) Tw/g)].map((m) => m.slice(1).map(Number));
  assert.ok(starts.length > 200);
  for (const [x, y, gap] of starts) assert.ok(x > 20 && x < 400 && y > 20 && y < 640 && gap >= 0 && gap < 40, `${x} ${y} ${gap}`);
});

test("characters the pdf cannot show are reported", () => {
  const b = sample();
  b.chapters[1].text = "Łódź and 東京, but café is fine.";
  assert.deepEqual(toPdf(b).missing.sort(), ["Ł", "ź", "京", "東"].sort());
});

test("an empty book still exports", () => {
  const b = newBook();
  for (const out of [toPdf(b).bytes, toEpub(b), toDocx(b)]) assert.ok(out.length > 500);
  assert.match(toWebPage(sample()), /<h1>Salt &amp; &quot;Iron&quot;<\/h1>/);
  assert.deepEqual(splitChapters(toMarkdown(sample())).slice(-2).map((c) => c.title), ["The Tide", "Ebb <2>"]);
});

test("templates give prompts, not filler", () => {
  for (const key of Object.keys(TEMPLATES)) assert.ok(newBook({ template: key }).chapters.every((c) => c.text === ""));
});
