/**
 * Print-ready PDF, typeset and written from scratch: justified lines using real
 * font widths, mirrored margins, running heads, page numbers, a contents page
 * and bookmarks. Uses the Times faces built into every PDF reader, so the text
 * is limited to Western European characters; anything else is reported back.
 */
import { curly, parse } from "./text.js";
import { join } from "./zip.js";
import { WIDTHS } from "./font-widths.js";

const IN = 72;
const MM = 72 / 25.4;
export const PAGE_SIZES = {
  trade: { name: "6 × 9 in (most paperbacks)", w: 6 * IN, h: 9 * IN, size: 11 },
  pocket: { name: "5 × 8 in (small paperback)", w: 5 * IN, h: 8 * IN, size: 10.5 },
  a5: { name: "A5", w: 148 * MM, h: 210 * MM, size: 11 },
  a4: { name: "A4 (reading copy)", w: 210 * MM, h: 297 * MM, size: 12 },
  letter: { name: "US Letter (reading copy)", w: 8.5 * IN, h: 11 * IN, size: 12 },
};

const FACES = ["Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic"];
const HIGH = "€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ";

/** Unicode -> WinAnsi codes. Characters the font lacks go into `missing`. */
function encode(text, missing) {
  const out = [];
  for (const ch of text.normalize("NFC")) {
    const c = ch.codePointAt(0);
    const high = ch === "\0" ? -1 : HIGH.indexOf(ch);
    if ((c >= 32 && c < 127) || (c >= 160 && c < 256)) out.push(c);
    else if (high >= 0) out.push(128 + high);
    else if (/\s/.test(ch)) out.push(32);
    else if (ch === "‑" || ch === "−") out.push(45);
    else if (!/[\u200b-\u200f\u2060\ufeff\u00ad\ufe0f]/.test(ch)) {
      missing.add(ch);
      out.push(63);
    }
  }
  return out;
}
const n = (v) => String(Math.round(v * 1000) / 1000);
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);

class Page {
  constructor() {
    this.ops = [];
  }
  /** Words share one baseline; `gap` is the space between them. */
  text(x, y, pieces, gap) {
    if (!pieces.length) return;
    let s = `BT ${n(x)} ${n(y)} Td ${n(gap)} Tw `;
    let font = "";
    for (const p of pieces) {
      const f = `/F${p.face} ${n(p.size)} Tf `;
      if (f !== font) s += font = f;
      s += `(${p.codes.map((c) => (c === 40 || c === 41 || c === 92 ? "\\" : "") + String.fromCharCode(c)).join("")}) Tj `;
    }
    this.ops.push(`${s}ET`);
  }
}

/** @param {{page?: string, cover?: {jpeg: Uint8Array, width: number, height: number}, smart?: boolean}} options */
export function toPdf(book, { page: pageKey = "trade", cover, smart = true } = {}) {
  const format = PAGE_SIZES[pageKey] ?? PAGE_SIZES.trade;
  const { w: W, h: H, size: BODY } = format;
  const LEAD = BODY * 1.38;
  const inner = W * 0.135;
  const outer = W * 0.11;
  const TOP = H * 0.105;
  const BOTTOM = H * 0.1;
  const MEASURE = W - inner - outer;
  const missing = new Set();
  const tidy = (s) => (smart ? curly(s) : s);

  const width = (codes, face, size) => codes.reduce((sum, c) => sum + WIDTHS[FACES[face]][c - 32], 0) * size / 1000;
  const piece = (text, face, size) => {
    const codes = encode(text, missing);
    return { codes, face, size, width: width(codes, face, size) };
  };

  const pages = [];
  let page;
  let y = 0;
  const left = () => (pages.length % 2 ? inner : outer); // page 1 is a right-hand page
  const newPage = () => {
    page = new Page();
    pages.push(page);
    y = H - TOP - BODY;
    return page;
  };
  const piece0 = (text, face) => ({ text, face });
  const centred = (target, text, face, size, at, max = W * 0.8) => {
    for (const line of wrap([piece0(text, face)], size, max)) {
      target.text((W - line.natural) / 2, at, line.pieces, 0);
      at -= size * 1.25;
    }
    return at;
  };

  /**
   * Break runs into lines. Each run is {text, face}. A "word" may hold several
   * pieces, so "un*believ*able" never breaks in the middle.
   */
  function wrap(runs, size, measure, firstIndent = 0) {
    const list = [];
    let word = [];
    for (const r of runs) {
      r.text.split(/([ \t\n]+)/).forEach((part, i) => {
        if (i % 2) {
          if (word.length) list.push(word);
          word = [];
        } else if (part) word.push(piece(part, r.face, size));
      });
    }
    if (word.length) list.push(word);
    const space = WIDTHS["Times-Roman"][0] * size / 1000;
    const lines = [];
    let line = null;
    for (let w of list) {
      let wide = w.reduce((s, p) => s + p.width, 0);
      const room = () => measure - (lines.length ? 0 : firstIndent);
      if (line && line.natural + space + wide > room()) {
        lines.push(line);
        line = null;
      }
      // Something longer than the whole line (a web address, say) is cut to fit.
      while (!line && wide > room()) {
        const all = w.flatMap((p) => p.codes.map((c) => ({ c, p })));
        let take = 0;
        for (let sum = 0; take < all.length - 1; take++) {
          sum += WIDTHS[FACES[all[take].p.face]][all[take].c - 32] * size / 1000;
          if (sum > room()) break;
        }
        take = Math.max(1, take);
        const build = (cs) => cs.map(({ c, p }) => ({ codes: [c], face: p.face, size, width: width([c], p.face, size) }));
        const head = build(all.slice(0, take));
        lines.push({ pieces: head, gaps: 0, natural: head.reduce((s, p) => s + p.width, 0), full: false });
        w = build(all.slice(take));
        wide = w.reduce((s, p) => s + p.width, 0);
        if (all.length <= take) break;
      }
      if (!w.length) continue;
      if (!line) line = { pieces: [...w], gaps: 0, natural: wide, full: true };
      else {
        line.pieces.push({ codes: [32], face: 0, size, width: space }, ...w);
        line.gaps++;
        line.natural += space + wide;
      }
    }
    if (line) lines.push({ ...line, full: false });
    return lines;
  }

  function setLines(lines, { x = 0, measure = MEASURE, indent = 0, justify = true, lead = LEAD, keep = 0 }) {
    const floor = BOTTOM + BODY;
    lines.forEach((line, i) => {
      const rest = lines.length - i;
      // Leave no single first line at the foot of a page, and no single last line on the next.
      const need = (i === 0 && lines.length > 1 ? 1 : rest === 2 && lines.length > 3 ? 1 : 0) + (i === 0 ? keep : 0);
      if (y - need * lead < floor) newPage();
      const shift = i === 0 ? indent : 0;
      const slack = measure - shift - line.natural;
      const gap = justify && line.full && line.gaps ? slack / line.gaps : 0;
      page.text(left() + x + shift, y, line.pieces, gap);
      y -= lead;
    });
  }

  // --- front matter: title page, blank back, contents ---
  newPage();
  let at = centred(page, tidy(book.title), 0, BODY * 2.4, H * 0.68);
  if (book.subtitle) at = centred(page, tidy(book.subtitle), 2, BODY * 1.35, at - BODY);
  if (book.author) centred(page, book.author, 0, BODY * 1.25, H * 0.3);
  newPage();
  const perPage = Math.floor((H - TOP - BOTTOM - BODY * 5) / (LEAD * 1.25));
  const tocPages = Math.max(1, Math.ceil(book.chapters.length / perPage));
  const toc = Array.from({ length: tocPages }, () => newPage());
  if (pages.length % 2) newPage(); // the first chapter opens on a right-hand page
  const front = pages.length;

  // --- chapters ---
  const starts = [];
  const openers = new Set();
  const owner = [];
  for (const chapter of book.chapters) {
    newPage();
    starts.push(pages.length);
    openers.add(pages.length);
    y = centred(page, tidy(chapter.title), 0, BODY * 1.75, H * 0.76, MEASURE) - LEAD * 1.6;
    let flush = true; // no indent after a heading or a scene break
    for (const b of parse(chapter.text, { smart })) {
      const base = b.type === "h2" || b.type === "h3" ? 1 : b.type === "quote" ? 2 : 0;
      const runs = b.runs.map((r) => ({ text: r.text, face: (r.bold || base === 1 ? 1 : 0) | (!!r.italic !== (base === 2) ? 2 : 0) }));
      if (b.type === "break") {
        y -= LEAD * 0.5;
        if (y < BOTTOM + BODY) newPage();
        centred(page, "* * *", 0, BODY, y);
        y -= LEAD * 1.5;
      } else if (base === 1) {
        y -= LEAD * 0.7;
        const size = b.type === "h2" ? BODY * 1.2 : BODY;
        setLines(wrap(runs, size, MEASURE), { justify: false, lead: size * 1.3, keep: 3 });
        y -= LEAD * 0.25;
      } else if (b.type === "quote") {
        const inset = BODY * 2;
        y -= LEAD * 0.4;
        setLines(wrap(runs, BODY, MEASURE - inset * 2), { x: inset, measure: MEASURE - inset * 2 });
        y -= LEAD * 0.4;
      } else if (b.type === "li") {
        const inset = BODY * 1.9;
        if (y < BOTTOM + BODY) newPage();
        const lines = wrap(runs, BODY, MEASURE - inset);
        if (lines.length > 1 && y - LEAD < BOTTOM + BODY) newPage();
        page.text(left() + BODY * 0.5, y, [piece(b.number ? `${b.number}.` : "•", 0, BODY)], 0);
        setLines(lines, { x: inset, measure: MEASURE - inset });
      } else {
        const indent = flush ? 0 : BODY * 1.5;
        setLines(wrap(runs, BODY, MEASURE, indent), { indent });
      }
      flush = b.type === "break" || base === 1;
    }
    while (owner.length < pages.length) owner.push(chapter.title);
  }

  // --- page numbers, running heads, contents ---
  pages.forEach((p, i) => {
    const number = i + 1;
    if (number <= front) return;
    const label = piece(String(number - front), 0, BODY * 0.85);
    p.text((W - label.width) / 2, BOTTOM * 0.5, [label], 0);
    if (openers.has(number)) return;
    const [head] = wrap([piece0(tidy(number % 2 ? owner[i] : book.title), 2)], BODY * 0.85, MEASURE);
    if (head) p.text((W - head.natural) / 2, H - TOP * 0.6, head.pieces, 0);
  });
  toc.forEach((p, t) => {
    const x = (pages.indexOf(p) + 1) % 2 ? inner : outer;
    let ty = H - TOP - BODY;
    if (!t) centred(p, "Contents", 0, BODY * 1.5, ty);
    ty -= LEAD * 2.5;
    book.chapters.slice(t * perPage, (t + 1) * perPage).forEach((c, i) => {
      const num = piece(String(starts[t * perPage + i] - front), 0, BODY);
      const lines = wrap([piece0(tidy(c.title), 0)], BODY, MEASURE - BODY * 4);
      const line = lines[0];
      if (line) {
        const more = lines.length > 1 ? [piece("…", 0, BODY)] : [];
        p.text(x, ty, [...line.pieces, ...more], 0);
      }
      p.text(x + MEASURE - num.width, ty, [num], 0);
      ty -= LEAD * 1.25;
    });
  });

  return { bytes: write(pages, { W, H, cover, starts, front, book }), pages: pages.length + (cover ? 1 : 0), missing: [...missing] };
}

/** Lay the finished pages out as PDF objects, with a byte-accurate index. */
function write(pages, { W, H, cover, starts, front, book }) {
  const objects = []; // index 0 is object 1
  const reserve = () => objects.push(null);
  const utf16 = (s) => `<FEFF${[...s].map((c) => c.codePointAt(0) > 0xffff ? [c.charCodeAt(0), c.charCodeAt(1)] : [c.charCodeAt(0)]).flat().map((v) => v.toString(16).padStart(4, "0")).join("")}>`;
  const stream = (dict, bytes) => join([ascii(`<< ${dict} /Length ${bytes.length} >>\nstream\n`), bytes, ascii("\nendstream")]);
  const catalog = reserve();
  const tree = reserve();
  const outline = reserve();
  const info = reserve();
  const fonts = FACES.map((f, i) => `/F${i} ${objects.push(ascii(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`))} 0 R`).join(" ");
  const kids = [];
  const addPage = (content, resources) => {
    const c = objects.push(stream("", content));
    kids.push(objects.push(ascii(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${n(W)} ${n(H)}] /Resources << ${resources} >> /Contents ${c} 0 R >>`)));
  };
  if (cover) {
    const image = objects.push(stream(`/Type /XObject /Subtype /Image /Width ${cover.width} /Height ${cover.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, cover.jpeg));
    const scale = Math.max(W / cover.width, H / cover.height); // fill the page
    const [iw, ih] = [cover.width * scale, cover.height * scale];
    addPage(ascii(`q ${n(iw)} 0 0 ${n(ih)} ${n((W - iw) / 2)} ${n((H - ih) / 2)} cm /Im0 Do Q`), `/XObject << /Im0 ${image} 0 R >>`);
  }
  for (const p of pages) addPage(ascii(p.ops.join("\n")), `/Font << ${fonts} >>`);

  const shift = cover ? 1 : 0;
  const firstMark = objects.length + 1;
  book.chapters.forEach((c, i) => {
    const near = (i ? `/Prev ${firstMark + i - 1} 0 R ` : "") + (i < book.chapters.length - 1 ? `/Next ${firstMark + i + 1} 0 R ` : "");
    objects.push(ascii(`<< /Title ${utf16(c.title)} /Parent ${outline} 0 R ${near}/Dest [${kids[starts[i] - 1 + shift]} 0 R /Fit] >>`));
  });
  const marks = book.chapters.length;
  // Front matter is numbered i, ii, iii; the book itself starts at 1.
  const labels = `${cover ? "0 << /P (Cover) >> " : ""}${shift} << /S /r >> ${front + shift} << /S /D >>`;
  objects[catalog - 1] = ascii(`<< /Type /Catalog /Pages ${tree} 0 R /Outlines ${outline} 0 R /PageLabels << /Nums [${labels}] >> /Lang (${book.language}) >>`);
  objects[tree - 1] = ascii(`<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] >>`);
  objects[outline - 1] = ascii(`<< /Type /Outlines /Count ${marks}${marks ? ` /First ${firstMark} 0 R /Last ${firstMark + marks - 1} 0 R` : ""} >>`);
  objects[info - 1] = ascii(`<< /Title ${utf16(book.title)} /Author ${utf16(book.author)} /Producer (Book Writer) >>`);

  const parts = [ascii("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")];
  let offset = parts[0].length;
  const index = objects.map((body, i) => {
    const at = offset;
    for (const part of [ascii(`${i + 1} 0 obj\n`), body, ascii("\nendobj\n")]) {
      parts.push(part);
      offset += part.length;
    }
    return `${String(at).padStart(10, "0")} 00000 n \n`;
  });
  parts.push(ascii(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${index.join("")}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${offset}\n%%EOF\n`));
  return join(parts);
}
