/** Markdown and a single self-contained web page. */
import { escapeXml as x, parse, toHtml } from "./text.js";

export function toMarkdown(book) {
  const head = [`**${book.title}**`, book.subtitle && `*${book.subtitle}*`, book.author].filter(Boolean).join("\n\n");
  return `${head}\n\n${book.chapters.map((c) => `# ${c.title}\n\n${c.text.trim()}\n`).join("\n")}`;
}

export function toWebPage(book, { smart = true } = {}) {
  return `<!doctype html>
<html lang="${x(book.language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${x(book.title)}</title>
${book.description ? `<meta name="description" content="${x(book.description)}">\n` : ""}<style>
:root{color-scheme:light dark}
body{font:1.15rem/1.65 Georgia,"Times New Roman",serif;max-width:36rem;margin:0 auto;padding:3rem 1.25rem}
header{text-align:center;margin:4rem 0}h1{font-weight:400;font-size:2.4rem;line-height:1.2}
section>h2:first-child{font-weight:400;font-size:1.7rem;text-align:center;margin:5rem 0 2rem}
p{margin:0}p+p{text-indent:1.5em}.break{text-align:center;margin:1.5rem 0;text-indent:0}
blockquote{margin:1rem 2rem;font-style:italic}nav ol{padding-left:1.5rem}a{color:inherit}
</style>
</head>
<body>
<header><h1>${x(book.title)}</h1>${book.subtitle ? `<p><em>${x(book.subtitle)}</em></p>` : ""}${book.author ? `<p>${x(book.author)}</p>` : ""}</header>
<nav aria-label="Contents"><ol>
${book.chapters.map((c, i) => `<li><a href="#c${i + 1}">${x(c.title)}</a></li>`).join("\n")}
</ol></nav>
${book.chapters.map((c, i) => `<section id="c${i + 1}">\n<h2>${x(c.title)}</h2>\n${toHtml(parse(c.text, { smart })).replace(/<(\/?)h3>/g, "<$1h4>").replace(/<(\/?)h2>/g, "<$1h3>")}</section>`).join("\n")}
</body>
</html>
`;
}
