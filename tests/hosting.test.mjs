import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { JSDOM } from "jsdom";

test("all browser modules load on static hosts without an .mjs MIME override", async () => {
  const root = resolve(import.meta.dirname, "..");
  // Reproduce the production host: .js is JavaScript; .mjs is an unknown type.
  const types = { ".html": "text/html", ".js": "application/javascript" };
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, "http://localhost").pathname;
      const file = resolve(root, "." + (path === "/" ? "/index.html" : path));
      if (!file.startsWith(root + sep)) throw Error("Invalid path");
      const body = await readFile(file);
      res.writeHead(200, {
        "Content-Type": types[extname(file)] || "application/octet-stream",
      });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  const origin = `http://127.0.0.1:${server.address().port}/`;
  const visited = new Set();
  try {
    const response = await fetch(origin);
    assert.equal(response.status, 200);
    const page = new JSDOM(await response.text(), { url: origin });
    try {
      const entries = [
        ...page.window.document.querySelectorAll('script[type="module"][src]'),
      ];
      assert(entries.length > 0, "The page must load its application module");
      async function visit(url) {
        if (visited.has(url.href)) return;
        visited.add(url.href);
        const module = await fetch(url);
        assert.equal(module.status, 200, `Missing module: ${url.pathname}`);
        assert.match(
          module.headers.get("content-type"),
          /^(application|text)\/javascript\b/,
          `Incorrect module MIME type: ${url.pathname}`,
        );
        const source = await module.text();
        const imports =
          /\b(?:import|export)\s+(?:[^;"']*?\s+from\s+)?["'](\.[^"']+)["']/g;
        for (const match of source.matchAll(imports))
          await visit(new URL(match[1], url));
      }
      for (const entry of entries) await visit(new URL(entry.src));
      assert(
        visited.size > entries.length,
        "Imported dependencies must also be checked",
      );
    } finally {
      page.window.close();
    }
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
});
