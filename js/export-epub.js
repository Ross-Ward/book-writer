/** EPUB 3, with the older NCX contents list as well so older e-readers work too. */
import { escapeXml as x, parse, toHtml } from "./text.js";
import { writeZip } from "./zip.js";

const CSS = `body{font-family:serif;line-height:1.5;margin:5%}
h1{font-size:1.6em;text-align:center;margin:3em 0 2em;font-weight:normal}
h2{font-size:1.2em;margin:1.6em 0 .6em}h3{font-size:1em;margin:1.4em 0 .5em}
p{margin:0;text-indent:1.3em}h1+p,h2+p,h3+p,.break+p,blockquote p,li p{text-indent:0}
.break{text-align:center;text-indent:0;margin:1.2em 0}blockquote{margin:1em 1.5em;font-style:italic}
.title{text-align:center;margin-top:25%}.title p{text-indent:0;margin:1em 0}.cover{margin:0;text-align:center}.cover img{max-width:100%;max-height:100%}`;

/** @param {{cover?: Uint8Array, smart?: boolean, now?: Date}} options cover is a JPEG */
export function toEpub(book, { cover, smart = true, now = new Date() } = {}) {
  const lang = x(book.language);
  const page = (title, body, attributes = "") => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">
<head><title>${x(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body${attributes}>
${body}
</body>
</html>`;
  const chapters = book.chapters.map((c, i) => ({
    file: `chapter-${i + 1}.xhtml`, title: c.title,
    html: page(c.title, `<section epub:type="chapter">\n<h1>${x(c.title)}</h1>\n${toHtml(parse(c.text, { smart }))}</section>`),
  }));
  const uid = `urn:uuid:${book.id}`;
  const titlePage = `<section epub:type="titlepage" class="title"><h1>${x(book.title)}</h1>${book.subtitle ? `<p><em>${x(book.subtitle)}</em></p>` : ""}${book.author ? `<p>${x(book.author)}</p>` : ""}</section>`;
  const items = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
    `<item id="css" href="style.css" media-type="text/css"/>`,
    `<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>`,
    ...chapters.map((c, i) => `<item id="c${i + 1}" href="${c.file}" media-type="application/xhtml+xml"/>`),
  ];
  const spine = ["title", "nav", ...chapters.map((_, i) => `c${i + 1}`)];
  if (cover) {
    items.push(`<item id="cover-image" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>`,
      `<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>`);
    spine.unshift("cover");
  }
  const files = [
    { name: "mimetype", data: "application/epub+zip" }, // must come first
    { name: "META-INF/container.xml", data: `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>` },
    { name: "OEBPS/content.opf", data: `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">${uid}</dc:identifier>
<dc:title>${x(book.title)}</dc:title>
<dc:language>${lang}</dc:language>
${book.author ? `<dc:creator>${x(book.author)}</dc:creator>\n` : ""}${book.description ? `<dc:description>${x(book.description)}</dc:description>\n` : ""}<meta property="dcterms:modified">${now.toISOString().slice(0, 19)}Z</meta>
${cover ? `<meta name="cover" content="cover-image"/>\n` : ""}</metadata>
<manifest>
${items.join("\n")}
</manifest>
<spine toc="ncx">
${spine.map((s) => `<itemref idref="${s}"/>`).join("\n")}
</spine>
</package>` },
    { name: "OEBPS/nav.xhtml", data: page("Contents", `<nav epub:type="toc" id="toc"><h1>Contents</h1>
<ol>
${chapters.map((c) => `<li><a href="${c.file}">${x(c.title)}</a></li>`).join("\n")}
</ol></nav>`) },
    { name: "OEBPS/toc.ncx", data: `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${uid}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>
<docTitle><text>${x(book.title)}</text></docTitle>
<navMap>
${chapters.map((c, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${x(c.title)}</text></navLabel><content src="${c.file}"/></navPoint>`).join("\n")}
</navMap></ncx>` },
    { name: "OEBPS/style.css", data: CSS },
    { name: "OEBPS/title.xhtml", data: page(book.title, titlePage) },
    ...chapters.map((c) => ({ name: `OEBPS/${c.file}`, data: c.html })),
  ];
  if (cover) {
    files.push({ name: "OEBPS/cover.jpg", data: cover },
      { name: "OEBPS/cover.xhtml", data: page("Cover", `<section epub:type="cover"><img src="cover.jpg" alt="Cover of ${x(book.title)}"/></section>`, ` class="cover"`) });
  }
  return writeZip(files);
}
