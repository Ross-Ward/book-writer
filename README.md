---
title: Book Writer
emoji: 📖
colorFrom: green
colorTo: yellow
sdk: static
app_file: index.html
pinned: false
license: mit
---

![Book Writer](./public/banner.svg)

Plan a book, write it, and turn it into a real EPUB, print-ready PDF or Word file.
It runs in your browser with no account, no server and no dependencies. Your writing stays on your computer.

![The outline view](./docs/screenshot.png)

## Start

You need [Node.js](https://nodejs.org) 20 or newer.

```
npm start
```

Then open http://127.0.0.1:5180. On Windows, double-click `start.cmd`.
Any web server that can serve this folder works too.

## What it does

- **Library**: as many books as you like, blank or from a template. Import Word, Markdown or text manuscripts; chapters are found for you.
- **Outline**: chapters as cards with a summary and status. Drag them, or use the arrows.
- **Write**: a quiet editor with bold, italic, headings, quotes and scene breaks, a preview, and a focus mode.
- **Keep track**: word counts, chapter targets, a daily goal and a streak. Pasted words count too; imported and restored ones do not.
- **Notes** beside the page for people, places and timelines.
- **Review**: doubled words, very long sentences and words you lean on. Click one to go to it.
- **Find and replace** across the whole book.
- **Versions**: copies of each chapter are kept as you write and before anything large is replaced.
- **Publish**: a cover, EPUB 3, typeset PDF in common book sizes, Word, a single web page, and Markdown.

| Key | Does |
| --- | --- |
| Ctrl+B, Ctrl+I | Bold, italic |
| Ctrl+F | Find and replace |
| Alt+Up, Alt+Down | Previous, next chapter |
| Esc | Leave focus mode |

## Writing help (optional)

With [Ollama](https://ollama.com) running, the Help tab can continue a passage, tighten or correct a selection,
summarise a chapter, give feedback, and suggest an outline. The model runs on your own computer.
Every suggestion is shown first, and nothing changes until you accept it.

If you open the app from an address other than localhost, Ollama must be told to allow it with `OLLAMA_ORIGINS`.

## Keep backups

Books are stored by your browser, for this address only. Clearing the browser's site data deletes them.
Use **Publish > Backup** now and then; import that file from the library to get a book back.
Backups include notes, but not old versions.

## Limits

- The PDF uses the standard Times fonts, which cover Western European languages. For others, the app tells you
  which characters are missing; download the web page and print that to PDF instead.
- There are no pictures, footnotes or tables inside chapters.
- One person, one computer: there is no syncing or sharing.

## Checks

```
npm test               # text, imports and every export format
npm run test:browser   # the whole app in Chrome or Edge
```

## Credit

This began as a copy of Book Writer, a Streamlit app by M. Shaheer. This version is a complete rewrite;
the original is in the git history.
