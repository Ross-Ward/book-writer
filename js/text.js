/**
 * The manuscript format: a small, predictable part of Markdown.
 *
 *   ## Heading     *italic*   **bold**   > quote   - list   1. list   *** scene break
 *
 * `parse` turns text into blocks; every export and the preview are built from
 * those same blocks, so they always agree with each other.
 */

/** @typedef {{text: string, bold?: boolean, italic?: boolean}} Run */
/** @typedef {{type: "p"|"h2"|"h3"|"quote"|"li"|"break", runs: Run[], number?: number}} Block */

/** Split a line into bold / italic runs. Unmatched asterisks stay as text. */
export function inline(text) {
  const runs = [];
  const add = (t, style) => t && runs.push({ text: t.replace(/\\([*_>#\\-])/g, "$1"), ...style });
  const re = /(?<!\\)(?:\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*|\*\*(?=\S)(.+?)(?<=\S)\*\*|\*(?=\S)(.+?)(?<=\S)\*|(?<!\w)_(?=\S)(.+?)(?<=\S)_(?!\w))/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    add(text.slice(at, m.index));
    const bold = m[1] !== undefined || m[2] !== undefined;
    const italic = m[2] === undefined;
    const inner = m[1] ?? m[2] ?? m[3] ?? m[4];
    for (const r of inline(inner)) {
      const run = { text: r.text };
      if (bold || r.bold) run.bold = true;
      if (italic || r.italic) run.italic = true;
      runs.push(run);
    }
    at = m.index + m[0].length;
  }
  add(text.slice(at));
  return runs;
}

/** @returns {Block[]} */
export function parse(source, { smart = false } = {}) {
  const blocks = [];
  let open = null; // paragraph or quote being collected
  const close = () => {
    if (open) blocks.push({ type: open.type, runs: inline(open.lines.join(" ")) });
    open = null;
  };
  for (const raw of (smart ? curly(source) : source).replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    let m;
    if (!line) close();
    else if (/^(\*\s*\*\s*\*|-\s*-\s*-|#|—)[\s*-]*$/.test(line)) close(), blocks.push({ type: "break", runs: [] });
    else if ((m = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line))) close(), blocks.push({ type: m[1].length > 2 ? "h3" : "h2", runs: inline(m[2]) });
    else if ((m = /^[-*+•]\s+(.+)$/.exec(line))) close(), blocks.push({ type: "li", runs: inline(m[1]) });
    else if ((m = /^(\d{1,3})[.)]\s+(.+)$/.exec(line)) && !open) blocks.push({ type: "li", number: +m[1], runs: inline(m[2]) });
    else {
      const quote = line.startsWith(">");
      const type = quote ? "quote" : "p";
      const text = quote ? line.replace(/^>\s?/, "") : line;
      if (!text) { close(); continue; }
      if (open?.type !== type) close(), (open = { type, lines: [] });
      open.lines.push(text);
    }
  }
  close();
  return blocks;
}

/** Straight quotes to curly ones, and -- to a dash. */
export function curly(text) {
  return text
    .replace(/(?<!-)--(?!-)/g, "—")
    .replace(/(^|[\s([{—–“‘*_>])"/gm, "$1“").replace(/"/g, "”")
    .replace(/(^|[\s([{—–“*_>])'(?=\d\ds?\b|(?:tis|twas|em|til|cause)\b)/gim, "$1’")
    .replace(/(^|[\s([{—–“*_>])'/gm, "$1‘").replace(/'/g, "’");
}

const WORD = /[\p{L}\p{N}]+(?:[’'‑-][\p{L}\p{N}]+)*/gu;
export const words = (text) => text.match(WORD) ?? [];
export const countWords = (text) => words(text).length;

export const escapeXml = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
    .replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "");

/** Blocks as XHTML, for the preview, the web page and the EPUB. */
export function toHtml(blocks) {
  const run = (r) => {
    let s = escapeXml(r.text);
    if (r.italic) s = `<em>${s}</em>`;
    return r.bold ? `<strong>${s}</strong>` : s;
  };
  let html = "";
  let list = "";
  for (const b of blocks) {
    const want = b.type === "li" ? (b.number ? "ol" : "ul") : "";
    if (list !== want) {
      if (list) html += `</${list}>\n`;
      if (want) html += b.number > 1 ? `<ol start="${b.number}">\n` : `<${want}>\n`;
      list = want;
    }
    const inner = b.runs.map(run).join("");
    if (b.type === "break") html += `<p class="break">* * *</p>\n`;
    else if (b.type === "quote") html += `<blockquote><p>${inner}</p></blockquote>\n`;
    else html += `<${b.type}>${inner}</${b.type}>\n`;
  }
  return html + (list ? `</${list}>\n` : "");
}

const COMMON = new Set(("about after again all also always and another any are around asked away back because been before being both but came can " +
  "come could did didn't does don't down each even ever every few first for from get give going had has have having her here hers herself him himself his how " +
  "i'd i'll i'm i've into it's its itself just knew know like little long look looked made make many maybe might more most much must myself never next not nothing now off " +
  "once one only onto other our out over own people really said same saw say says she should some something still such take tell than that that's the their them themselves " +
  "then there there's these they thing things think this those though thought three through time too took toward towards turned two under until upon very want wanted was wasn't " +
  "way well went were what when where which while who whole whose why will with without would yet you you're your yours").split(" "));

/** Plain checks a careful reader would make. No AI and no scores, just places to look. */
export function review(text) {
  const plain = text.replace(/’/g, "'");
  const doubled = [...plain.matchAll(/\b([\p{L}']+)(\s+)\1\b/giu)]
    .filter((m) => !/^(had|that|ha|no|very|so|yes|bye|long|her)$/i.test(m[1]))
    .map((m) => ({ text: m[0].replace(/\s+/g, " "), index: m.index, length: m[0].length }));
  const sentences = [];
  for (const m of plain.matchAll(/[^.!?\n]+[.!?]*["'”)]*/g)) {
    const count = countWords(m[0]);
    if (count) sentences.push({ text: m[0].trim(), index: m.index + m[0].search(/\S/), length: m[0].trim().length, count });
  }
  const tally = new Map();
  for (const w of words(plain.toLowerCase())) if (w.length > 2 && !COMMON.has(w)) tally.set(w, (tally.get(w) ?? 0) + 1);
  const total = countWords(plain);
  const floor = Math.max(4, total / 250);
  return {
    words: total,
    minutes: Math.max(total ? 1 : 0, Math.round(total / 240)),
    average: sentences.length ? Math.round(total / sentences.length) : 0,
    doubled,
    long: sentences.filter((s) => s.count > 40),
    frequent: [...tally].filter(([, n]) => n >= floor).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([word, count]) => ({ word, count })),
  };
}
