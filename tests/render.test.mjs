import test from "node:test";
import assert from "node:assert/strict";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { drawComposition } from "../render.mjs";
import { defaults, imageDefaults, pdfFromJpeg } from "../core.mjs";

function fixture(settings = {}, image = {}) {
  const src = createCanvas(200, 100),
    sc = src.getContext("2d");
  sc.fillStyle = "#ff0000";
  sc.fillRect(0, 0, 100, 100);
  sc.fillStyle = "#0000ff";
  sc.fillRect(100, 0, 100, 100);
  const state = {
    settings: {
      ...defaults,
      width: 100,
      height: 100,
      padding: 0,
      gap: 0,
      columns: 1,
      ...settings,
    },
    images: [{ id: "1", assetId: "a", ...imageDefaults, ...image }],
  };
  return {
    state,
    assets: new Map([
      ["a", { name: "test.png", width: 200, height: 100, image: src }],
    ]),
    canvas: createCanvas(state.settings.width, state.settings.height),
  };
}
const pixel = (c, x, y) => [
  ...c.getContext("2d").getImageData(x, y, 1, 1).data,
];
function draw(f, scale = 1, opaque = false) {
  drawComposition(f.canvas.getContext("2d"), f.state, f.assets, scale, opaque);
  return f.canvas;
}
test("contain shows the entire image and leaves the requested background", () => {
  const f = fixture({ fit: "contain", background: "#00ff00" });
  draw(f);
  assert.deepEqual(pixel(f.canvas, 50, 10), [0, 255, 0, 255]);
  assert.deepEqual(pixel(f.canvas, 10, 50), [255, 0, 0, 255]);
  assert.deepEqual(pixel(f.canvas, 90, 50), [0, 0, 255, 255]);
});
test("crop zoom and crop position reach either half of a source image", () => {
  const f = fixture({}, { zoom: 2, x: 0 });
  draw(f);
  assert.deepEqual(pixel(f.canvas, 50, 50), [255, 0, 0, 255]);
  f.state.images[0].x = 1;
  draw(f);
  assert.deepEqual(pixel(f.canvas, 50, 50), [0, 0, 255, 255]);
});
test("transparent PNG preview and opaque JPEG/PDF background use the same renderer", () => {
  const f = fixture({
    fit: "contain",
    transparent: true,
    background: "#00ff00",
  });
  draw(f);
  assert.equal(pixel(f.canvas, 50, 10)[3], 0);
  draw(f, 1, true);
  assert.deepEqual(pixel(f.canvas, 50, 10), [0, 255, 0, 255]);
});
test("rotation, horizontal flip, labels and borders render to their expected pixels", () => {
  const f = fixture({ border: 3, borderColor: "#00ff00" }, { flipX: true });
  draw(f);
  assert.deepEqual(pixel(f.canvas, 20, 50), [0, 0, 255, 255]);
  assert.deepEqual(pixel(f.canvas, 0, 50), [0, 255, 0, 255]);
  f.state.images[0].flipX = false;
  f.state.images[0].rotation = 90;
  draw(f);
  assert.deepEqual(pixel(f.canvas, 50, 20), [255, 0, 0, 255]);
  assert.deepEqual(pixel(f.canvas, 50, 80), [0, 0, 255, 255]);
  f.state.settings.labels = "caption";
  f.state.settings.labelBackground = "#ffff00";
  draw(f);
  assert.deepEqual(pixel(f.canvas, 50, 95), [255, 255, 0, 255]);
});
test("rounded image corners reveal the background while the middle stays opaque", () => {
  const f = fixture({ transparent: true, radius: 20 });
  draw(f);
  assert.equal(pixel(f.canvas, 0, 0)[3], 0);
  assert.equal(pixel(f.canvas, 50, 50)[3], 255);
});
test("PNG, JPEG and WebP export bytes decode at their declared dimensions", async () => {
  const f = fixture();
  draw(f);
  for (const type of ["image/png", "image/jpeg", "image/webp"]) {
    const data = f.canvas.toBuffer(type),
      image = await loadImage(data);
    assert.equal(image.width, 100);
    assert.equal(image.height, 100);
  }
  const pdf = pdfFromJpeg(f.canvas.toBuffer("image/jpeg"), 100, 100);
  assert(pdf.length > 1000);
});
