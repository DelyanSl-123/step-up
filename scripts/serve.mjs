// A tiny static server for the exported site (out/), like GitHub Pages: folders serve
// index.html, unknown paths get 404.html. For local checks and the end-to-end tests.
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

const root = new URL("../out/", import.meta.url).pathname;
const port = Number(process.env.PORT ?? process.argv[2] ?? 3000);
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".svg": "image/svg+xml", ".png": "image/png",
  ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".avif": "image/avif",
};

function file(p) {
  try {
    const s = statSync(p);
    if (s.isFile()) return p;
    if (s.isDirectory()) return file(join(p, "index.html"));
  } catch { /* not found */ }
  return null;
}

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  let found = file(join(root, rel));
  if (found && !url.pathname.endsWith("/") && found.endsWith("index.html") && !rel.endsWith("index.html")) {
    res.writeHead(301, { Location: `${url.pathname}/${url.search}` });
    res.end();
    return;
  }
  const status = found ? 200 : 404;
  found ??= join(root, "404.html");
  res.writeHead(status, { "Content-Type": types[extname(found)] ?? "application/octet-stream" });
  createReadStream(found).pipe(res);
}).listen(port, () => console.log(`Serving out/ on http://localhost:${port}`));
