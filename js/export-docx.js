/** Word document. Chapters use the real Heading 1 style, so Word's own contents list works. */
import { escapeXml as x, parse } from "./text.js";
import { writeZip } from "./zip.js";

const W = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"`;
const HEAD = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const MAIN = "application/vnd.openxmlformats-officedocument.wordprocessingml";

const style = (id, name, paragraph, run, next = "") =>
  `<w:style w:type="paragraph" w:styleId="${id}"${id === "Normal" ? ` w:default="1"` : ""}><w:name w:val="${name}"/>${id === "Normal" ? "" : `<w:basedOn w:val="Normal"/>`}${next && `<w:next w:val="${next}"/>`}<w:qFormat/><w:pPr>${paragraph}</w:pPr><w:rPr>${run}</w:rPr></w:style>`;
const STYLES = `${HEAD}<w:styles ${W}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>
${[
  style("Normal", "Normal", `<w:spacing w:line="360" w:lineRule="auto"/><w:ind w:firstLine="480"/>`, ""),
  style("First", "First Paragraph", `<w:ind w:firstLine="0"/>`, "", "Normal"),
  style("Title", "Title", `<w:spacing w:before="3600" w:after="240"/><w:ind w:firstLine="0"/><w:jc w:val="center"/>`, `<w:sz w:val="52"/>`),
  style("Subtitle", "Subtitle", `<w:spacing w:after="480"/><w:ind w:firstLine="0"/><w:jc w:val="center"/>`, `<w:sz w:val="28"/>`),
  style("Heading1", "heading 1", `<w:keepNext/><w:pageBreakBefore/><w:spacing w:before="1200" w:after="600"/><w:ind w:firstLine="0"/><w:jc w:val="center"/><w:outlineLvl w:val="0"/>`, `<w:sz w:val="36"/>`, "First"),
  style("Heading2", "heading 2", `<w:keepNext/><w:spacing w:before="360" w:after="120"/><w:ind w:firstLine="0"/><w:outlineLvl w:val="1"/>`, `<w:b/><w:sz w:val="28"/>`, "First"),
  style("Heading3", "heading 3", `<w:keepNext/><w:spacing w:before="240" w:after="120"/><w:ind w:firstLine="0"/><w:outlineLvl w:val="2"/>`, `<w:b/>`, "First"),
  style("Quote", "Quote", `<w:spacing w:before="120" w:after="120"/><w:ind w:left="720" w:right="720" w:firstLine="0"/>`, `<w:i/>`, "Normal"),
  style("SceneBreak", "Scene Break", `<w:spacing w:before="240" w:after="240"/><w:ind w:firstLine="0"/><w:jc w:val="center"/>`, "", "First"),
  style("ListItem", "List Item", `<w:ind w:left="720" w:hanging="360" w:firstLine="0"/>`, ""),
].join("\n")}
</w:styles>`;

const run = (text, { bold, italic } = {}) =>
  `<w:r>${bold || italic ? `<w:rPr>${bold ? "<w:b/>" : ""}${italic ? "<w:i/>" : ""}</w:rPr>` : ""}<w:t xml:space="preserve">${x(text)}</w:t></w:r>`;
const para = (styleId, runs) => `<w:p>${styleId ? `<w:pPr><w:pStyle w:val="${styleId}"/></w:pPr>` : ""}${runs}</w:p>`;
const STYLE_OF = { h2: "Heading2", h3: "Heading3", quote: "Quote", li: "ListItem", break: "SceneBreak" };

export function toDocx(book, { smart = true } = {}) {
  const body = [para("Title", run(book.title))];
  if (book.subtitle) body.push(para("Subtitle", run(book.subtitle, { italic: true })));
  if (book.author) body.push(para("Subtitle", run(book.author)));
  for (const c of book.chapters) {
    body.push(para("Heading1", run(c.title)));
    let first = true;
    for (const b of parse(c.text, { smart })) {
      const mark = b.type === "break" ? run("* * *") : b.type === "li" ? `${run(b.number ? `${b.number}.` : "•")}<w:r><w:tab/></w:r>` : "";
      body.push(para(STYLE_OF[b.type] ?? (first ? "First" : ""), mark + b.runs.map((r) => run(r.text, r)).join("")));
      first = b.type !== "p" && b.type !== "li" && b.type !== "quote";
    }
  }
  return writeZip([
    { name: "[Content_Types].xml", data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${MAIN}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${MAIN}.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="${MAIN}.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
    { name: "_rels/.rels", data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="r2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: "docProps/core.xml", data: `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${x(book.title)}</dc:title><dc:creator>${x(book.author)}</dc:creator></cp:coreProperties>` },
    { name: "word/_rels/document.xml.rels", data: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="r2" Type="${REL}/footer" Target="footer1.xml"/></Relationships>` },
    { name: "word/styles.xml", data: STYLES },
    { name: "word/footer1.xml", data: `${HEAD}<w:ftr ${W}><w:p><w:pPr><w:ind w:firstLine="0"/><w:jc w:val="center"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>` },
    { name: "word/document.xml", data: `${HEAD}<w:document ${W} xmlns:r="${REL}"><w:body>${body.join("\n")}<w:sectPr><w:footerReference w:type="default" r:id="r2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/><w:titlePg/></w:sectPr></w:body></w:document>` },
  ]);
}
