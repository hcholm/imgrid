import test from "node:test";
import assert from "node:assert/strict";
import {
  defaults,
  normalizeSettings,
  normalizeImage,
  layoutCells,
  imagePlacement,
  moveItems,
  exportDimensions,
  pdfFromJpeg,
} from "../core.mjs";

test("layout geometry stays inside the canvas and cells never overlap", () => {
  for (const layout of ["grid", "featured", "rows", "column"])
    for (const count of [1, 2, 3, 4, 6, 7, 17, 31, 100])
      for (const columns of [1, 2, 3, 4, 7, 12])
        for (const dims of [
          [2400, 1600],
          [64, 64],
          [64, 500],
          [1600, 2400],
        ]) {
          const [width, height] = dims,
            s = {
              ...defaults,
              layout,
              columns,
              width,
              height,
              gap: 160,
              padding: 240,
            };
          const cells = layoutCells(count, s);
          assert.equal(cells.length, count);
          for (const a of cells) {
            assert(a.w > 0 && a.h > 0);
            assert(a.x >= -1e-6 && a.y >= -1e-6);
            assert(a.x + a.w <= width + 1e-6, `${layout} x overflow`);
            assert(
              a.y + a.h <= height + 1e-6,
              `${layout} y overflow: ${JSON.stringify({ count, columns, width, height, a })}`,
            );
          }
          for (let i = 0; i < cells.length; i++)
            for (let j = i + 1; j < cells.length; j++) {
              const a = cells[i],
                b = cells[j];
              assert(
                a.x + a.w <= b.x + 1e-6 ||
                  b.x + b.w <= a.x + 1e-6 ||
                  a.y + a.h <= b.y + 1e-6 ||
                  b.y + b.h <= a.y + 1e-6,
                `${layout}: cells overlap`,
              );
            }
        }
});
test("featured layout makes its first cell twice as wide and tall", () => {
  const c = layoutCells(6, { ...defaults, layout: "featured" });
  assert.equal(c[0].w, 2 * c[1].w + defaults.gap);
  assert.equal(c[0].h, 2 * c[1].h + defaults.gap);
});
test("fit and fill preserve ratio while crop position reaches both edges", () => {
  assert.deepEqual(imagePlacement(200, 100, 100, 100, "contain"), {
    w: 100,
    h: 50,
    x: 0,
    y: 25,
  });
  assert.deepEqual(imagePlacement(200, 100, 100, 100, "cover"), {
    w: 200,
    h: 100,
    x: -50,
    y: 0,
  });
  assert(
    Math.abs(imagePlacement(200, 100, 100, 100, "cover", 1, 0, 0).x) < 1e-9,
  );
  assert.equal(imagePlacement(200, 100, 100, 100, "cover", 1, 1, 1).x, -100);
  assert.deepEqual(imagePlacement(200, 100, 100, 100, "stretch"), {
    w: 100,
    h: 100,
    x: 0,
    y: 0,
  });
});
test("moving a selection preserves source order and ignores drops onto itself", () => {
  const items = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
  assert.deepEqual(
    moveItems(items, new Set(["b", "d"]), "a").map((x) => x.id),
    ["b", "d", "a", "c", "e"],
  );
  assert.deepEqual(moveItems(items, new Set(["b", "d"]), "b"), items);
  assert.deepEqual(
    moveItems(items, new Set(["b", "d"]), null).map((x) => x.id),
    ["a", "c", "e", "b", "d"],
  );
});
test("project settings and image edits are bounded and unrecognized fields ignored", () => {
  const s = normalizeSettings({
    width: 999999,
    height: -3,
    background: "url(https://example.com)",
    filename: "../unsafe:<file>",
    layout: "bad",
    script: "bad",
  });
  assert.equal(s.width, 10000);
  assert.equal(s.height, 64);
  assert.equal(s.background, "#ffffff");
  assert.equal(s.layout, "grid");
  assert(!Object.hasOwn(s, "script"));
  assert(!s.filename.includes("/"));
  const p = normalizeImage({
    zoom: 999,
    x: -4,
    y: 10,
    rotation: -90,
    fit: "bad",
    id: "not-allowed",
  });
  assert.equal(p.zoom, 5);
  assert.equal(p.x, 0);
  assert.equal(p.y, 1);
  assert.equal(p.rotation, 270);
  assert.equal(p.fit, "inherit");
  assert(!Object.hasOwn(p, "id"));
});
test("exports enforce dimension and memory limits before allocating a canvas", () => {
  assert.deepEqual(exportDimensions(defaults, 2), {
    width: 4800,
    height: 3200,
  });
  assert.throws(
    () => exportDimensions({ width: 10000, height: 10000 }, 1),
    /64 megapixels/,
  );
  assert.throws(
    () => exportDimensions({ width: 9000, height: 1000 }, 2),
    /16,000/,
  );
});
test("PDF byte offsets, stream lengths, page size and startxref are valid", () => {
  const jpeg = new Uint8Array([255, 216, 255, 0, 127, 255, 217]);
  const bytes = pdfFromJpeg(jpeg, 2400, 1600),
    text = new TextDecoder("latin1").decode(bytes);
  assert(text.startsWith("%PDF-1.4"));
  assert(text.includes("/MediaBox [0 0 576 384]"));
  assert(text.includes("/Length 7"));
  const xref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(
    new TextDecoder().decode(bytes.subarray(xref, xref + 4)),
    "xref",
  );
  const entries = text.slice(xref).split("\n").slice(3, 8);
  for (let i = 0; i < entries.length; i++) {
    const pos = Number(entries[i].slice(0, 10));
    assert.equal(
      new TextDecoder().decode(bytes.subarray(pos, pos + 7)),
      `${i + 1} 0 obj`,
    );
  }
});
