import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { createCanvas, loadImage } from "@napi-rs/canvas";

test("editor imports images, applies edits, reorders, undoes, saves and exports", async (t) => {
  const html = await readFile(
    new URL("../index.html", import.meta.url),
    "utf8",
  );
  const dom = new JSDOM(html, {
    url: "http://localhost/",
    pretendToBeVisual: true,
  });
  const w = dom.window;
  const objects = new Map(),
    canvases = new WeakMap(),
    downloads = [];
  let objectId = 0;
  const originalTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, delay, ...args) => {
    const timer = originalTimeout(fn, delay, ...args);
    if (delay >= 5000) timer.unref?.();
    return timer;
  };
  const blobBytes = (blob) =>
    blob.arrayBuffer
      ? blob.arrayBuffer()
      : new Promise((resolve, reject) => {
          const r = new w.FileReader();
          r.onload = () => resolve(r.result);
          r.onerror = reject;
          r.readAsArrayBuffer(blob);
        });
  w.Blob.prototype.text = async function () {
    return new TextDecoder().decode(await blobBytes(this));
  };
  const nativeCanvas = (el) => {
    let c = canvases.get(el);
    if (!c || c.width !== el.width || c.height !== el.height) {
      c = createCanvas(Math.max(1, el.width), Math.max(1, el.height));
      canvases.set(el, c);
    }
    return c;
  };
  w.HTMLCanvasElement.prototype.getContext = function () {
    const c = nativeCanvas(this).getContext("2d");
    return new Proxy(c, {
      get(target, key) {
        if (key === "drawImage")
          return (im, ...args) => target.drawImage(im.native || im, ...args);
        const v = target[key];
        return typeof v === "function" ? v.bind(target) : v;
      },
      set(target, key, value) {
        target[key] = value;
        return true;
      },
    });
  };
  w.HTMLCanvasElement.prototype.toDataURL = function () {
    return nativeCanvas(this).toDataURL();
  };
  w.HTMLCanvasElement.prototype.toBlob = function (cb, type) {
    cb(new w.Blob([nativeCanvas(this).toBuffer(type)], { type }));
  };
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  w.HTMLDialogElement.prototype.close = function (value = "") {
    this.returnValue = value;
    this.removeAttribute("open");
    this.dispatchEvent(new w.Event("close"));
  };
  w.HTMLAnchorElement.prototype.click = function () {
    downloads.push({ name: this.download, blob: objects.get(this.href) });
  };
  const createObjectURL = URL.createObjectURL,
    revokeObjectURL = URL.revokeObjectURL;
  URL.createObjectURL = (blob) => {
    const url = `blob:test-${++objectId}`;
    objects.set(url, blob);
    return url;
  };
  URL.revokeObjectURL = (url) => objects.delete(url);
  class TestImage {
    async decode() {
      const blob = objects.get(this.src);
      if (!blob) throw Error("Unknown image URL");
      this.native = await loadImage(Buffer.from(await blobBytes(blob)));
      this.naturalWidth = this.native.width;
      this.naturalHeight = this.native.height;
    }
  }
  Object.assign(globalThis, {
    window: w,
    document: w.document,
    Image: TestImage,
    File: w.File,
    FileReader: w.FileReader,
    Blob: w.Blob,
    ResizeObserver: class {
      observe() {}
    },
    devicePixelRatio: 1,
    requestAnimationFrame: w.requestAnimationFrame.bind(w),
    cancelAnimationFrame: w.cancelAnimationFrame.bind(w),
  });
  const $ = (s) => w.document.querySelector(s),
    $$ = (s) => [...w.document.querySelectorAll(s)];
  const wait = async (pred) => {
    for (let i = 0; i < 150; i++) {
      if (pred()) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw Error("Timed out waiting for editor state");
  };
  const change = (el, value) => {
    if (el.type === "checkbox") el.checked = value;
    else el.value = value;
    el.dispatchEvent(new w.Event("input", { bubbles: true }));
    el.dispatchEvent(new w.Event("change", { bubbles: true }));
  };
  const drop = (files) => {
    const e = new w.Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(e, "dataTransfer", {
      value: { files, types: ["Files"] },
    });
    w.dispatchEvent(e);
  };
  try {
    await import("../app.js");
    await t.test("initial state is empty and export is unavailable", () => {
      assert.equal($("#image-count").textContent, "0");
      assert($("#open-export").disabled);
      assert.equal($("#empty-state").hidden, false);
    });
    await t.test(
      "drop import ignores non-images and keeps valid files",
      async () => {
        const src = createCanvas(80, 40);
        src.getContext("2d").fillRect(0, 0, 80, 40);
        const file = new w.File([src.toBuffer("image/png")], "landscape.png", {
          type: "image/png",
        });
        drop([
          file,
          new w.File(["text"], "not-an-image.txt", { type: "text/plain" }),
        ]);
        await wait(
          () =>
            $("#image-count").textContent === "1" &&
            !$("#open-export").disabled,
        );
        assert.equal($$(".image-thumb").length, 1);
        assert.equal($(".image-thumb").getAttribute("aria-selected"), "true");
      },
    );
    await t.test(
      "numeric dimensions can be typed without premature clamping",
      () => {
        const width = $("#canvas-width");
        width.value = "8";
        width.dispatchEvent(new w.Event("input", { bubbles: true }));
        assert.equal(width.value, "8");
        width.value = "800";
        width.dispatchEvent(new w.Event("change", { bubbles: true }));
        assert($("#canvas-status").textContent.startsWith("800 ×"));
      },
    );
    await t.test("selection changes apply and undo restores them", () => {
      change($("#image-zoom"), "2");
      assert.equal($("#image-zoom-value").textContent, "200%");
      $("#undo").click();
      assert.equal($("#image-zoom-value").textContent, "100%");
      $("#redo").click();
      assert.equal($("#image-zoom-value").textContent, "200%");
      $("#duplicate").click();
      assert.equal($("#image-count").textContent, "2");
      $("#select-all").click();
      assert.equal($("#selection-title").textContent, "2 images selected");
      $("#rotate-image").click();
      change($("#image-fit"), "contain");
      assert.equal($("#image-fit").value, "contain");
    });
    await t.test(
      "remove selection can be undone without losing original images",
      () => {
        $("#remove").click();
        assert.equal($("#image-count").textContent, "0");
        $("#undo").click();
        assert.equal($("#image-count").textContent, "2");
        assert.equal($$(".image-thumb").length, 2);
      },
    );
    await t.test(
      "saved project contains original image bytes and normalized edits",
      async () => {
        $('[data-action="save-project"]').click();
        await wait(() => downloads.some((x) => x.name.endsWith(".imgrid")));
        const d = downloads.find((x) => x.name.endsWith(".imgrid"));
        const json = JSON.parse(
          new TextDecoder().decode(await blobBytes(d.blob)),
        );
        assert.equal(json.app, "imgrid");
        assert.equal(json.images.length, 2);
        assert.equal(json.assets.length, 1);
        assert(json.assets[0].data.startsWith("data:image/png;base64,"));
        assert.equal(json.images[0].rotation, 90);
      },
    );
    await t.test(
      "export resolution and formats produce downloads with exact dimensions",
      async () => {
        change($("#canvas-width"), "320");
        change($("#canvas-height"), "240");
        $("#open-export").click();
        assert($("#export-dialog").open);
        change($("#export-format"), "png");
        $("#download").click();
        await wait(() => downloads.some((x) => x.name.endsWith(".png")));
        const image = await loadImage(
          Buffer.from(
            await blobBytes(
              downloads.find((x) => x.name.endsWith(".png")).blob,
            ),
          ),
        );
        assert.equal(image.width, 320);
        assert.equal(image.height, 240);
        assert(!$("#export-dialog").open);
      },
    );
    await t.test("oversized export is blocked before download", () => {
      change($("#canvas-width"), "10000");
      change($("#canvas-height"), "10000");
      $("#open-export").click();
      assert($("#download").disabled);
      assert.match($("#export-details").textContent, /64 megapixels/);
      $("#export-dialog").close();
    });
    await t.test(
      "invalid input and UI labels do not create HTML from filenames",
      async () => {
        change($("#canvas-width"), "320");
        change($("#canvas-height"), "240");
        const src = createCanvas(10, 10),
          file = new w.File(
            [src.toBuffer("image/png")],
            "<img onerror=alert(1)>.png",
            { type: "image/png" },
          );
        drop([file]);
        await wait(() => $("#image-count").textContent === "3");
        assert(
          $$(".thumb-name").some(
            (x) => x.textContent === "<img onerror=alert(1)>.png",
          ),
        );
        assert.equal($(".thumb-name img"), null);
      },
    );
    await t.test(
      "opening a project restores original files, dimensions and image edits",
      async () => {
        const saved = downloads.find((x) => x.name.endsWith(".imgrid")),
          file = new w.File([await blobBytes(saved.blob)], "saved.imgrid", {
            type: "application/json",
          });
        drop([file]);
        await wait(() => $("#confirm-dialog").open);
        $("#accept-confirm").click();
        await wait(
          () =>
            $("#image-count").textContent === "2" &&
            $("#toast").textContent.startsWith("Project opened"),
        );
        assert($("#canvas-status").textContent.startsWith("800 × 1600"));
        $(".image-thumb").click();
        assert.equal($("#image-zoom-value").textContent, "200%");
        assert.equal($("#image-fit").value, "contain");
        assert($("#undo").disabled);
      },
    );
    await t.test(
      "project files cannot import external URLs and errors preserve the grid",
      async () => {
        const project = {
          app: "imgrid",
          version: 1,
          settings: {},
          images: [{ assetId: "a" }],
          assets: [{ id: "a", data: "https://example.com/image.png" }],
        };
        drop([
          new w.File([JSON.stringify(project)], "bad.imgrid", {
            type: "application/json",
          }),
        ]);
        await wait(() => $("#confirm-dialog").open);
        $("#accept-confirm").click();
        await wait(() =>
          $("#toast").textContent.startsWith("Could not open project"),
        );
        assert.equal($("#image-count").textContent, "2");
        assert($("#canvas-status").textContent.startsWith("800 × 1600"));
      },
    );
  } finally {
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    globalThis.setTimeout = originalTimeout;
    w.close();
  }
});
