/**
 * Drives the app in a real browser. Needs Chrome or Edge, and no packages.
 * Writing help is tested against a small stand-in for Ollama, so results repeat.
 *
 *   npm run test:browser       (BROWSER=path to choose one, SHOTS=dir for screenshots)
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { newBook, newChapter } from "../js/book.js";
import { toDocx } from "../js/export-docx.js";

const exe = process.env.BROWSER ?? [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find(existsSync);
if (!exe) throw new Error("needs Chrome or Edge");

const port = 5300 + Math.floor(Math.random() * 500);
const app = spawn(process.execPath, [fileURLToPath(new URL("../server.mjs", import.meta.url))], { env: { ...process.env, PORT: String(port) } });
await new Promise((r) => app.stdout.once("data", r));
const url = `http://127.0.0.1:${port}/`;

let asked = null;
const ollama = createServer(async (req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "llama3.2:latest", size: 2 }] }));
  let body = "";
  for await (const part of req) body += part;
  asked = JSON.parse(body);
  const answer = asked.format ? JSON.stringify({ chapters: [{ title: "Chapter 1: Low Water", summary: "It begins." }, { title: "High Water", summary: "It ends." }] }) : "A calm sentence.";
  for (const piece of answer.match(/[\s\S]{1,7}/g)) res.write(`${JSON.stringify({ message: { content: piece } })}\n`);
  res.end(`${JSON.stringify({ done: true })}\n`);
});
await new Promise((r) => ollama.listen(0, "127.0.0.1", r));

const profile = mkdtempSync(join(tmpdir(), "book-writer-"));
const browser = spawn(exe, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run",
  "--disable-extensions", "about:blank"]);
const endpoint = await new Promise((resolve, reject) => {
  let text = "";
  browser.stderr.on("data", (d) => {
    text += d;
    const m = /DevTools listening on (ws:\S+)/.exec(text);
    if (m) resolve(m[1]);
  });
  setTimeout(() => reject(new Error("the browser did not start")), 20000).unref();
});
const ws = new WebSocket(endpoint);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiting = new Map();
const problems = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id) {
    const [ok, no] = waiting.get(d.id);
    d.error ? no(new Error(d.error.message)) : ok(d.result);
  } else if (d.method === "Runtime.exceptionThrown") problems.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  else if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") problems.push(d.params.args.map((a) => a.value ?? a.description).join(" "));
};
let sessionId;
const send = (method, params = {}) => new Promise((ok, no) => {
  waiting.set(++id, [ok, no]);
  ws.send(JSON.stringify({ id, method, params, sessionId }));
});
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
({ sessionId } = await send("Target.attachToTarget", { targetId, flatten: true }));
for (const d of ["Runtime", "Page"]) await send(`${d}.enable`);

const js = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (expression, what = expression) => {
  for (let i = 0; i < 100; i++) {
    if (await js(expression)) return;
    await sleep(50);
  }
  throw new Error(`timed out: ${what}; message: ${await js(`document.getElementById("toast").textContent`)}`);
};
const size = (width, height, mobile = false) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
const key = async (k, modifiers = 0) => {
  const code = { " ": 32, Delete: 46, Escape: 27, ArrowRight: 39, Home: 36 }[k] ?? k.toUpperCase().charCodeAt(0);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, windowsVirtualKeyCode: code, modifiers });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, windowsVirtualKeyCode: code, modifiers });
};
const shot = async (name) => {
  if (!process.env.SHOTS) return;
  mkdirSync(process.env.SHOTS, { recursive: true });
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from(data, "base64"));
};
let failed = 0;
const step = async (name, run) => {
  try {
    await run();
    if (problems.length) throw new Error(problems.splice(0).join("\n"));
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed++;
    problems.length = 0;
    console.log(`FAIL  ${name}\n      ${e.message}`);
    await shot(`fail-${failed}`);
  }
};
const equal = (a, b, what) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};

const click = (text, scope = "body") => js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope)} + " button")].find((b) => (b.getAttribute("aria-label") || b.textContent).trim() === ${JSON.stringify(text)}); if (!b) throw new Error("no button " + ${JSON.stringify(text)}); b.click(); })()`);
const type = (text) => send("Input.insertText", { text });
const fill = (selector, text) => js(`{ const e = document.querySelector(${JSON.stringify(selector)}); e.value = ${JSON.stringify(text)}; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }`);
const editor = () => js(`document.getElementById("editor").value`);
const books = () => js(`new Promise((ok) => { const r = indexedDB.open("book-writer"); r.onsuccess = () => { const g = r.result.transaction("books").objectStore("books").getAll(); g.onsuccess = () => { r.result.close(); ok(g.result); }; }; })`);
const saved = async () => { await until(`document.getElementById("saved").textContent === "Saved"`); return (await books()).sort((a, b) => b.updatedAt - a.updatedAt)[0]; };
const unnamed = `[...document.querySelectorAll("button, input:not([hidden]), select, textarea")].filter((e) => !e.textContent.trim() && !e.getAttribute("aria-label") && !e.labels?.length).map((e) => e.outerHTML)`;
const wide = `[...document.querySelectorAll("body *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest("#toast"); }).map((e) => e.tagName + "." + e.className)`;
const give = (name, bytes) => js(`{ const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(${JSON.stringify(Buffer.from(bytes).toString("base64"))}), (c) => c.charCodeAt(0))], ${JSON.stringify(name)})); document.getElementById("main").dispatchEvent(new DragEvent("drop", { dataTransfer: d, bubbles: true, cancelable: true })); }`);

await size(1360, 820);
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
await send("Page.navigate", { url });
await until(`document.querySelector(".empty") !== null`);

await step("starts empty and creates a book from a template", async () => {
  await shot("1-empty");
  await click("New book");
  await js(`document.querySelector("dialog input").value = "The Salt Road"; document.querySelectorAll("dialog input")[1].value = "Áine Ní Bhriain"; document.querySelector("dialog [value=novel]").checked = true`);
  await shot("2-new");
  await click("Create", "dialog");
  await until(`document.querySelectorAll(".card").length === 12`);
  equal(await js(unnamed), [], "controls without a name");
  await shot("3-outline");
});

await step("chapters can be reordered, and deleting can be undone", async () => {
  await js(`document.querySelectorAll(".card .down")[0].click()`);
  equal((await saved()).chapters.slice(0, 2).map((c) => c.title), ["The disturbance", "An ordinary day"], "order");
  await js(`document.querySelectorAll(".card .up")[1].click()`);
  await click("Delete An ordinary day");
  await until(`document.querySelectorAll(".card").length === 11`);
  await click("Undo", "#toast");
  await until(`document.querySelectorAll(".card").length === 12`);
  equal((await saved()).chapters[0].title, "An ordinary day", "first chapter");
});

await step("writing is counted, saved and survives a reload", async () => {
  await js(`document.querySelector(".card .open").click()`);
  await js(`document.getElementById("editor").focus()`);
  await type("The rain came in sideways over the harbour wall. Nobody looked up.");
  const b = await saved();
  equal([b.chapters[0].status, Object.values(b.log)], [1, [12]], "status and today's words");
  await send("Page.reload");
  await until(`document.getElementById("editor")?.value.startsWith("The rain")`);
  equal(await js(`document.getElementById("total").textContent`), "12 words", "count");
});

await step("formatting wraps and unwraps the selection, and the browser's undo works", async () => {
  await js(`{ const e = document.getElementById("editor"); e.focus(); e.setSelectionRange(4, 8); }`);
  await key("b", 2);
  equal((await editor()).slice(0, 14), "The **rain** c", "bold");
  await key("b", 2);
  equal((await editor()).slice(0, 10), "The rain c", "bold off");
  await js(`document.execCommand("undo")`);
  equal((await editor()).slice(0, 14), "The **rain** c", "undo");
  await js(`{ const e = document.getElementById("editor"); e.setSelectionRange(e.value.length, e.value.length); }`);
  await click("Scene break");
  await type("\"Go,\" she said. He went to the the door. <b>x</b>");
  await click("Preview");
  const html = await js(`document.querySelector(".manuscript").innerHTML`);
  for (const want of ["<strong>rain</strong>", "* * *", "“Go,” she", "&lt;b&gt;"]) if (!html.includes(want)) throw new Error(`preview lacks ${want}: ${html}`);
  await shot("4-preview");
  await click("Preview");
});

await step("review finds the doubled word and jumps to it", async () => {
  await click("Review");
  await click("the the");
  equal(await js(`{ const e = document.getElementById("editor"); e.value.slice(e.selectionStart, e.selectionEnd) }`), "the the", "selected");
  await type("the");
  await until(`![...document.querySelectorAll(".panel .jump")].some((b) => b.textContent === "the the")`);
  await shot("5-write");
});

await step("find and replace works across chapters and keeps the old text", async () => {
  await click("Add a chapter");
  await js(`document.getElementById("editor").focus()`);
  await type("The harbour again.");
  await key("f", 2);
  await js(`document.querySelectorAll("dialog input")[0].value = "harbour"; document.querySelectorAll("dialog input")[1].value = "pier $&"; document.querySelectorAll("dialog input")[0].dispatchEvent(new Event("input"))`);
  equal(await js(`document.querySelector("dialog [role=status]").textContent`), "2 matches", "matches");
  await shot("6-find");
  await click("Replace all", "dialog");
  await until(`document.getElementById("editor").value === "The pier $& again."`);
  await click("Versions");
  await until(`document.querySelectorAll(".versions li").length === 1`);
  await js(`document.querySelector(".versions button").click()`);
  await click("Bring this back", "dialog");
  await until(`document.getElementById("editor").value === "The harbour again."`);
});

await step("writing help shows its answer before changing anything", async () => {
  await js(`localStorage.setItem("setting:ollama", "http://127.0.0.1:${ollama.address().port}")`);
  await click("Help");
  await until(`[...document.querySelectorAll(".panel button")].some((b) => b.textContent === "Tighten")`);
  await js(`{ const e = document.getElementById("editor"); e.focus(); e.setSelectionRange(0, 18); }`);
  await click("Tighten");
  await until(`document.querySelector(".answer .primary") !== null`);
  equal([await editor(), await js(`document.querySelector(".answer .text").textContent`)], ["The harbour again.", "A calm sentence."], "before accepting");
  if (!asked.messages[1].content.includes("The harbour again.")) throw new Error("the passage was not sent");
  await shot("7-help");
  await click("Replace the selection");
  equal(await editor(), "A calm sentence.", "after accepting");
  await js(`document.getElementById("editor").setSelectionRange(16, 16)`);
  await click("Continue from the cursor");
  await until(`document.querySelector(".answer .primary") !== null`);
  await click("Insert");
  equal(await editor(), "A calm sentence.\n\nA calm sentence.", "after inserting");
  await click("Outline");
  await click("Suggest chapters");
  await click("Suggest", "dialog");
  await until(`document.querySelectorAll(".suggested li").length === 2`);
  await click("Add these chapters", "dialog");
  equal((await saved()).chapters.slice(-2).map((c) => c.title), ["Low Water", "High Water"], "suggested chapters");
});

await step("every format downloads and looks like what it claims to be", async () => {
  await click("Publish");
  await js(`window.__made = []; URL.createObjectURL = (b) => { b.arrayBuffer().then((a) => window.__made.push([b.type, a.byteLength, String.fromCharCode(...new Uint8Array(a.slice(0, 5)))])); return "blob:x"; }; HTMLAnchorElement.prototype.click = () => {};`);
  for (const [name, magic, least] of [["EPUB", "PK", 30000], ["PDF", "%PDF-", 30000], ["Word", "PK", 4000], ["Web page", "<!doc", 1000], ["Markdown", "**The", 100], ["Backup", "{\"id\"", 1000]]) {
    await js(`window.__made.length = 0`);
    await click(`Download ${name}`);
    await until(`window.__made.length === 1`, name);
    const [, bytes, start] = (await js(`window.__made`))[0];
    if (!start.startsWith(magic) || bytes < least) throw new Error(`${name}: ${bytes} bytes starting ${start}`);
    await until(`/ready/.test(document.querySelector(".report").textContent)`);
  }
  await click("Moss");
  equal((await saved()).cover.palette, 3, "cover colour");
  equal(await js(unnamed), [], "controls without a name");
  await shot("8-publish");
});

await step("an old tab cannot overwrite newer writing", async () => {
  await click("Write");
  await saved();
  await js(`new Promise((ok) => { const r = indexedDB.open("book-writer"); r.onsuccess = () => { const s = r.result.transaction("books", "readwrite").objectStore("books"); const g = s.getAll(); g.onsuccess = () => { const b = g.result[0]; b.rev += 5; b.chapters[0].text = "Newer."; s.put(b).onsuccess = () => { r.result.close(); ok(); }; }; }; })`);
  await js(`document.getElementById("editor").focus()`);
  await type("Older tab. ");
  await until(`document.getElementById("dialog").open`);
  await click("Open the newer copy", "dialog");
  await until(`/in the library as/.test(document.getElementById("toast").textContent)`);
  const all = await books();
  equal(all.map((b) => b.title).sort(), ["The Salt Road", "The Salt Road (from the other tab)"], "both kept");
  equal(all.find((b) => b.title === "The Salt Road").chapters[0].text, "Newer.", "newer text");
  if (!all.some((b) => b.chapters.some((c) => c.text.includes("Older tab.")))) throw new Error("this tab's text was lost");
});

await step("imports Word files and backups, and explains files it cannot read", async () => {
  await click("Library");
  await until(`document.querySelectorAll(".book").length === 2`);
  await shot("9-library");
  const b = newBook({ title: "Imported" });
  b.chapters = [newChapter("One", "", "Hello *there*."), newChapter("Two", "", "Bye.")];
  await give("My draft.docx", toDocx(b));
  await until(`document.querySelectorAll(".chapters li").length === 3`);
  await click("Library");
  await until(`document.querySelectorAll(".book").length === 3`);
  await give("b.json", Buffer.from(JSON.stringify(b)));
  await until(`/Restored/.test(document.getElementById("toast").textContent)`);
  await click("Library");
  await until(`document.querySelectorAll(".book").length === 4`);
  await give("x.docx", Buffer.from("nope"));
  await until(`/Could not import x\\.docx/.test(document.getElementById("toast").textContent)`);
});

await step("fits a phone, in the dark, in every view", async () => {
  await size(390, 800, true);
  await click("Light or dark");
  equal(await js(`document.documentElement.dataset.theme`), "dark", "theme");
  await js(`document.querySelectorAll(".book")[3].click()`);
  await until(`document.getElementById("editor") !== null`);
  for (const view of ["Write", "Outline", "Publish"]) {
    await click(view, "nav");
    await sleep(150);
    equal(await js(wide), [], `things past the edge in ${view}`);
    equal(await js(`{ const t = document.querySelector(".book-title"); t.scrollWidth <= t.clientWidth }`), true, "the title fits");
    await shot(`10-phone-${view}`);
  }
  await click("Write", "nav");
  await click("Chapters");
  equal(await js(`getComputedStyle(document.querySelector(".chapters")).display`), "flex", "chapter drawer");
});

await step("deleting a book removes it for good, after asking", async () => {
  await size(1360, 820);
  await click("Publish", "nav");
  await click("Delete this book");
  await click("Delete for good", "dialog");
  await until(`document.querySelectorAll(".book").length === 3`);
  equal((await books()).length, 3, "stored books");
});

console.log(failed ? `\n${failed} failed` : "\nall passed");
await send("Browser.close").catch(() => {});
app.kill();
process.exit(failed ? 1 : 0);
