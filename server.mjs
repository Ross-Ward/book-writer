/** Serves this folder to this computer only. Run: npm start   (PORT=… to change the port) */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml",
};
const port = Number(process.env.PORT ?? 5180);

createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^[\\/]+/, "") || "index.html";
    const type = types[extname(path)];
    if (!type || path.split(sep).some((p) => p.startsWith("."))) throw new Error("not served");
    const body = await readFile(join(root, path));
    res.writeHead(200, { "content-type": type, "cache-control": "no-cache" }).end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`Book Writer is at http://127.0.0.1:${port}  (Ctrl+C to stop)`));
