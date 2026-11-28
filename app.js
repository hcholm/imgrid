import { drawComposition } from "./render.mjs";
import {
  defaults,
  imageDefaults,
  normalizeSettings,
  normalizeImage,
  clamp,
  layoutCells,
  imagePlacement,
  moveItems,
  exportDimensions,
  pdfFromJpeg,
} from "./core.mjs";

const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const assets = new Map();
let state = { settings: { ...defaults }, images: [] },
  selected = new Set(),
  history = [],
  historyIndex = -1,
  anchorId = null;
let cropId = null,
  dragIds = null,
  busy = false,
  dirty = false,
  toastTimer,
  renderFrame,
  confirmResolve;
const canvas = $("#preview"),
  ctx = canvas.getContext("2d"),
  viewport = $("#canvas-viewport");
const maxFiles = 100,
  maxBytes = 160 * 1024 * 1024,
  maxPixels = 180000000;
const newId = () => crypto.randomUUID();
function notify(message) {
  $("#toast").textContent = message;
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").hidden = true), 5000);
}
function snapshot() {
  return JSON.stringify(state);
}
function collectAssets() {
  const ids = new Set(state.images.map((i) => i.assetId));
  for (const h of history)
    for (const i of JSON.parse(h).images) ids.add(i.assetId);
  for (const [id, a] of assets)
    if (!ids.has(id)) {
      URL.revokeObjectURL(a.url);
      assets.delete(id);
    }
}
function commit() {
  const s = snapshot();
  if (history[historyIndex] === s) return;
  history = history.slice(0, historyIndex + 1);
  history.push(s);
  if (history.length > 40) history.shift();
  historyIndex = history.length - 1;
  dirty = true;
  collectAssets();
  update();
}
function restoreHistory(index) {
  if (index < 0 || index >= history.length) return;
  historyIndex = index;
  state = JSON.parse(history[index]);
  selected = new Set(
    [...selected].filter((id) => state.images.some((i) => i.id === id)),
  );
  cropId = null;
  dirty = true;
  update();
}
function update() {
  syncSettings();
  syncLibrary();
  syncSelection();
  render();
  $("#undo").disabled = historyIndex <= 0;
  $("#redo").disabled = historyIndex >= history.length - 1;
  const has = !!state.images.length;
  $("#open-export").disabled = !has || busy;
  $("#shuffle").disabled = !has || busy;
  $("#image-count").textContent = state.images.length;
  $("#empty-state").hidden = has;
  $("#canvas-container").hidden = !has;
  $("#library-empty").hidden = has;
  $("#library-actions").hidden = !has;
  $("#interaction-hint").textContent = cropId
    ? "Crop mode · drag image to reposition · Esc to finish"
    : "Drag to reorder · Double-click to crop";
}
function rangeProgress(el) {
  el.style.setProperty(
    "--progress",
    `${((+el.value - +el.min) / (+el.max - +el.min)) * 100}%`,
  );
}
function syncSettings() {
  for (const el of $$("[data-setting]")) {
    const key = el.dataset.setting;
    if (el.type === "checkbox") el.checked = state.settings[key];
    else el.value = state.settings[key];
    if (el.type === "range") rangeProgress(el);
  }
  for (const el of $$("[data-output]")) {
    const k = el.dataset.output;
    el.textContent = state.settings[k] + (k === "columns" ? "" : " px");
  }
  for (const el of $$("[data-color-value]"))
    el.textContent = state.settings[el.dataset.colorValue].toUpperCase();
  for (const el of $$("[data-layout]")) {
    const on = el.dataset.layout === state.settings.layout;
    el.classList.toggle("active", on);
    el.setAttribute("aria-pressed", on);
  }
  $("#columns").disabled = ["rows", "column"].includes(state.settings.layout);
  const dimensions = `${state.settings.width}x${state.settings.height}`;
  $("#size-preset").value = [...$("#size-preset").options].some(
    (o) => o.value === dimensions,
  )
    ? dimensions
    : "custom";
  $("#label-options").hidden = state.settings.labels === "none";
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const d = gcd(state.settings.width, state.settings.height);
  $("#canvas-status").textContent =
    `${state.settings.width} × ${state.settings.height} px · ${state.settings.width / d}:${state.settings.height / d}`;
}
function syncLibrary() {
  const list = $("#image-list"),
    existing = new Map([...list.children].map((x) => [x.dataset.id, x]));
  for (const [index, p] of state.images.entries()) {
    const a = assets.get(p.assetId);
    let el = existing.get(p.id);
    if (!el) {
      el = document.createElement("button");
      el.type = "button";
      el.className = "image-thumb";
      el.dataset.id = p.id;
      el.draggable = true;
      el.setAttribute("role", "option");
      const img = document.createElement("img");
      img.src = a.url;
      img.alt = "";
      img.draggable = false;
      const order = document.createElement("span");
      order.className = "thumb-order";
      const name = document.createElement("span");
      name.className = "thumb-name";
      name.textContent = a.name;
      el.append(img, order, name);
    }
    el.classList.toggle("selected", selected.has(p.id));
    el.setAttribute("aria-selected", selected.has(p.id));
    el.setAttribute("aria-label", `${index + 1}. ${a.name}`);
    el.title = a.name;
    el.querySelector(".thumb-order").textContent = index + 1;
    list.append(el);
    existing.delete(p.id);
  }
  for (const el of existing.values()) el.remove();
}
function syncSelection() {
  const images = state.images.filter((i) => selected.has(i.id)),
    first = images[0];
  $("#selection-editor").hidden = !first;
  if (!first) return;
  const a = assets.get(first.assetId);
  $("#selection-title").textContent =
    images.length > 1 ? `${images.length} images selected` : "Image settings";
  $("#selected-description").textContent =
    images.length > 1
      ? "Adjustments apply to your whole selection."
      : `${a.width} × ${a.height} px · ${a.name}`;
  for (const el of $$("[data-image]")) {
    el.value = first[el.dataset.image];
    if (el.type === "range") rangeProgress(el);
  }
  $("#image-zoom-value").textContent = `${Math.round(first.zoom * 100)}%`;
  $("#flip-image-x").setAttribute("aria-pressed", first.flipX);
  $("#flip-image-y").setAttribute("aria-pressed", first.flipY);
}
function drawGrid(c, scale = 1, opaque = false) {
  return drawComposition(c, state, assets, scale, opaque);
}
function render() {
  cancelAnimationFrame(renderFrame);
  renderFrame = requestAnimationFrame(() => {
    if (!state.images.length) return;
    const s = state.settings,
      pad = window.innerWidth < 570 ? 48 : window.innerWidth < 1150 ? 56 : 88;
    const availableW = Math.max(60, viewport.clientWidth - pad),
      availableH = Math.max(60, viewport.clientHeight - pad);
    const zoom = $("#view-zoom").value;
    const displayScale =
      zoom === "fit"
        ? Math.min(availableW / s.width, availableH / s.height)
        : Number(zoom);
    const width = Math.max(1, Math.round(s.width * displayScale)),
      height = Math.max(1, Math.round(s.height * displayScale));
    const container = $("#canvas-container");
    container.style.width = width + "px";
    container.style.height = height + "px";
    const rasterScale = Math.min(
      1,
      1800 / Math.max(s.width, s.height),
      displayScale * Math.min(devicePixelRatio || 1, 2),
    );
    canvas.width = Math.round(s.width * rasterScale);
    canvas.height = Math.round(s.height * rasterScale);
    const cells = drawGrid(ctx, rasterScale),
      overlays = $("#cell-overlays");
    overlays.replaceChildren();
    for (const [index, cell] of cells.entries()) {
      const p = state.images[index],
        a = assets.get(p.assetId),
        el = document.createElement("button");
      el.type = "button";
      el.className = "cell-hit";
      el.dataset.id = p.id;
      el.draggable = cropId !== p.id;
      el.style.cssText = `left:${(cell.x / s.width) * 100}%;top:${(cell.y / s.height) * 100}%;width:${(cell.w / s.width) * 100}%;height:${(cell.h / s.height) * 100}%;border-radius:${Math.min(s.radius, cell.w / 2, cell.h / 2) * displayScale}px`;
      el.classList.toggle("selected", selected.has(p.id));
      el.classList.toggle("crop-mode", cropId === p.id);
      el.setAttribute(
        "aria-label",
        `Image ${index + 1}: ${a.name}. Double-click to crop.`,
      );
      el.setAttribute("aria-pressed", selected.has(p.id));
      const n = document.createElement("span");
      n.className = "cell-number";
      n.textContent = index + 1;
      el.append(n);
      overlays.append(el);
    }
  });
}
function selectionUpdate() {
  syncSelection();
  for (const el of $$("[data-id]")) {
    const on = selected.has(el.dataset.id);
    el.classList.toggle("selected", on);
    if (el.matches(".image-thumb")) el.setAttribute("aria-selected", on);
    else el.setAttribute("aria-pressed", on);
  }
}
function selectImage(id, event = {}) {
  if (event.shiftKey && anchorId) {
    const ids = state.images.map((p) => p.id),
      a = ids.indexOf(anchorId),
      b = ids.indexOf(id);
    if (a >= 0 && b >= 0) {
      if (!event.ctrlKey && !event.metaKey) selected.clear();
      for (const k of ids.slice(Math.min(a, b), Math.max(a, b) + 1))
        selected.add(k);
    }
  } else if (event.ctrlKey || event.metaKey) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    anchorId = id;
  } else {
    selected = new Set([id]);
    anchorId = id;
  }
  if (cropId && cropId !== id) {
    cropId = null;
    render();
  }
  selectionUpdate();
}
function editSelection(key, value, save = true) {
  for (const p of state.images)
    if (selected.has(p.id))
      Object.assign(p, normalizeImage({ ...p, [key]: value }));
  syncSelection();
  render();
  if (save) commit();
}
function readDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(Error("Unable to read file."));
    r.readAsDataURL(blob);
  });
}
async function decodeAsset(blob, name, modified = 0) {
  if (!blob.size || blob.size > 40 * 1024 * 1024)
    throw Error(`${name}: choose a file smaller than 40 MB.`);
  const url = URL.createObjectURL(blob);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    if (
      !image.naturalWidth ||
      image.naturalWidth * image.naturalHeight > 40000000
    )
      throw Error("Image exceeds 40 megapixels.");
    return {
      blob,
      url,
      image,
      name: String(name).slice(0, 300),
      width: image.naturalWidth,
      height: image.naturalHeight,
      modified,
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw Error(
      `${name}: this image could not be opened. Convert HEIC or unsupported files to JPG or PNG.`,
    );
  }
}
function currentAssetUsage() {
  const used = new Set(assets.keys());
  return [...used].reduce(
    (s, id) => {
      const a = assets.get(id);
      return {
        bytes: s.bytes + a.blob.size,
        pixels: s.pixels + a.width * a.height,
      };
    },
    { bytes: 0, pixels: 0 },
  );
}
async function addFiles(files) {
  if (busy) return;
  const list = [...files];
  if (list.length === 1 && /\.(imgrid|json)$/i.test(list[0].name)) {
    await openProject(list[0]);
    return;
  }
  busy = true;
  update();
  const added = [],
    errors = [];
  let usage = currentAssetUsage();
  notify("Opening images…");
  try {
    for (const file of list) {
      if (state.images.length + added.length >= maxFiles) {
        errors.push("Limit reached: 100 images per grid.");
        break;
      }
      if (
        !file.type.startsWith("image/") &&
        !/\.(jpg|jpeg|png|webp|gif|avif|svg|bmp|heic|heif)$/i.test(file.name)
      ) {
        errors.push(`${file.name}: not an image.`);
        continue;
      }
      if (usage.bytes + file.size > maxBytes) {
        errors.push("This project reached the 160 MB limit.");
        break;
      }
      try {
        const a = await decodeAsset(file, file.name, file.lastModified);
        if (usage.pixels + a.width * a.height > maxPixels) {
          URL.revokeObjectURL(a.url);
          errors.push(
            "This project reached its decoded image memory limit. Use smaller images.",
          );
          break;
        }
        const assetId = newId();
        assets.set(assetId, a);
        added.push({ id: newId(), assetId, ...imageDefaults });
        usage.bytes += file.size;
        usage.pixels += a.width * a.height;
      } catch (e) {
        errors.push(e.message);
      }
    }
    if (added.length) {
      state.images.push(...added);
      selected = new Set(added.map((p) => p.id));
      cropId = null;
      commit();
    }
    notify(
      errors.length
        ? `${added.length} added. ${errors[0]}`
        : `${added.length} image${added.length === 1 ? "" : "s"} added. Make yourself a grid.`,
    );
  } finally {
    busy = false;
    update();
    $("#file-input").value = "";
  }
}
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob),
    link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
async function saveProject() {
  if (busy) return;
  busy = true;
  notify("Preparing your project…");
  try {
    const used = [...new Set(state.images.map((p) => p.assetId))],
      saved = [];
    for (const id of used) {
      const a = assets.get(id);
      saved.push({
        id,
        name: a.name,
        modified: a.modified,
        data: await readDataURL(a.blob),
      });
    }
    downloadBlob(
      new Blob(
        [
          JSON.stringify({
            app: "imgrid",
            version: 1,
            settings: state.settings,
            images: state.images,
            assets: saved,
          }),
        ],
        { type: "application/json" },
      ),
      `${state.settings.filename}.imgrid`,
    );
    dirty = false;
    notify("Project saved with your original images.");
  } catch (e) {
    notify(`Could not save project: ${e.message}`);
  } finally {
    busy = false;
    update();
  }
}
function confirmReplace() {
  if (!state.images.length) return Promise.resolve(true);
  $("#confirm-dialog").showModal();
  return new Promise((resolve) => (confirmResolve = resolve));
}
async function openProject(file) {
  if (busy || !file) return;
  if (file.size > 225 * 1024 * 1024) {
    notify("Project is too large. Maximum project file size: 225 MB.");
    return;
  }
  if (!(await confirmReplace())) return;
  busy = true;
  const imported = new Map();
  try {
    notify("Opening your project…");
    const data = JSON.parse(await file.text());
    if (
      data.app !== "imgrid" ||
      data.version !== 1 ||
      !Array.isArray(data.images) ||
      !Array.isArray(data.assets) ||
      data.images.length > maxFiles ||
      data.assets.length > maxFiles
    )
      throw Error("This is not a supported Imgrid project.");
    let bytes = 0,
      pixels = 0;
    const remap = new Map();
    for (const item of data.assets) {
      if (
        typeof item.id !== "string" ||
        remap.has(item.id) ||
        typeof item.data !== "string" ||
        !/^data:image\/(png|jpe?g|webp|gif|avif|svg\+xml|bmp)(;[^,]*)?,/i.test(
          item.data,
        )
      )
        throw Error("Invalid image in project.");
      const response = await fetch(item.data),
        blob = await response.blob();
      bytes += blob.size;
      if (bytes > maxBytes) throw Error("Images exceed 160 MB.");
      const a = await decodeAsset(
        blob,
        item.name || "image",
        Number(item.modified) || 0,
      );
      pixels += a.width * a.height;
      if (pixels > maxPixels) {
        URL.revokeObjectURL(a.url);
        throw Error("Project images exceed the memory limit.");
      }
      const id = newId();
      remap.set(item.id, id);
      imported.set(id, a);
    }
    const images = data.images.map((p) => {
      if (!remap.has(p.assetId)) throw Error("Project is missing an image.");
      return {
        id: newId(),
        assetId: remap.get(p.assetId),
        ...normalizeImage(p),
      };
    });
    for (const [id, a] of imported) assets.set(id, a);
    state = { settings: normalizeSettings(data.settings), images };
    selected.clear();
    cropId = null;
    history = [];
    historyIndex = -1;
    commit();
    dirty = false;
    notify("Project opened. Pick up where you left off.");
  } catch (e) {
    for (const [id, a] of imported)
      if (!assets.has(id)) URL.revokeObjectURL(a.url);
    notify(`Could not open project: ${e.message}`);
  } finally {
    busy = false;
    update();
    $("#project-input").value = "";
  }
}
function canvasBlob(c, type, quality) {
  return new Promise((resolve, reject) =>
    c.toBlob(
      (b) =>
        b
          ? resolve(b)
          : reject(
              Error(
                "The browser could not create this image. Try a smaller resolution.",
              ),
            ),
      type,
      quality,
    ),
  );
}
function openExport() {
  if (!state.images.length || busy) return;
  $("#export-filename").value = state.settings.filename;
  $("#export-format").value = state.settings.format;
  $("#export-quality").value = state.settings.quality;
  $("#export-error").hidden = true;
  const c = document.createElement("canvas"),
    scale = 600 / Math.max(state.settings.width, state.settings.height);
  c.width = Math.round(state.settings.width * scale);
  c.height = Math.round(state.settings.height * scale);
  drawGrid(c.getContext("2d"), scale);
  $("#export-preview").src = c.toDataURL();
  syncExport();
  $("#export-dialog").showModal();
}
function syncExport() {
  const format = $("#export-format").value;
  $("#quality-wrap").hidden = format === "png";
  $("#quality-value").textContent = $("#export-quality").value + "%";
  rangeProgress($("#export-quality"));
  $("#export-error").hidden = true;
  try {
    const d = exportDimensions(
      state.settings,
      Number($("#export-scale").value),
    );
    $("#export-details").textContent =
      `${d.width.toLocaleString()} × ${d.height.toLocaleString()} px · ${((d.width * d.height) / 1000000).toFixed(1)} MP${format === "pdf" ? " · Single page, 300 ppi" : ""}${state.settings.transparent && ["jpeg", "pdf"].includes(format) ? " · Background colour applied" : ""}`;
    $("#download").disabled = false;
  } catch (e) {
    $("#export-details").textContent = e.message;
    $("#download").disabled = true;
  }
}
async function exportGrid() {
  if (busy) return;
  busy = true;
  $("#download").disabled = true;
  $("#download").textContent = "Preparing…";
  let c;
  try {
    const scale = Number($("#export-scale").value),
      d = exportDimensions(state.settings, scale),
      format = $("#export-format").value;
    c = document.createElement("canvas");
    c.width = d.width;
    c.height = d.height;
    const context = c.getContext("2d");
    if (!context)
      throw Error("Not enough memory. Choose a smaller resolution.");
    drawGrid(context, scale, ["jpeg", "pdf"].includes(format));
    const quality = Number($("#export-quality").value) / 100;
    let blob = await canvasBlob(
      c,
      format === "pdf" ? "image/jpeg" : `image/${format}`,
      quality,
    );
    if (format !== "pdf" && blob.type !== `image/${format}`)
      throw Error(
        `Your browser does not support ${format.toUpperCase()} export. Choose PNG or JPEG.`,
      );
    if (format === "pdf")
      blob = new Blob(
        [
          pdfFromJpeg(
            new Uint8Array(await blob.arrayBuffer()),
            d.width,
            d.height,
          ),
        ],
        { type: "application/pdf" },
      );
    const name = normalizeSettings({
      filename: $("#export-filename").value,
    }).filename;
    downloadBlob(blob, `${name}.${format === "jpeg" ? "jpg" : format}`);
    state.settings.filename = name;
    if (format !== "pdf") state.settings.format = format;
    state.settings.quality = Math.round(quality * 100);
    commit();
    $("#export-dialog").close();
    notify(
      `Your ${format.toUpperCase()} grid is ready. ${d.width} × ${d.height} px.`,
    );
  } catch (e) {
    $("#export-error").textContent = e.message;
    $("#export-error").hidden = false;
  } finally {
    if (c) {
      c.width = 0;
      c.height = 0;
    }
    busy = false;
    $("#download").innerHTML =
      '<svg class="icon"><use href="#i-download"/></svg> Download grid';
    $("#download").disabled = false;
    update();
  }
}

// All interface state is backed by the same model used by the export renderer.
for (const el of $$("[data-setting]")) {
  const apply = () => {
    const key = el.dataset.setting;
    state.settings = normalizeSettings({
      ...state.settings,
      [key]: el.type === "checkbox" ? el.checked : el.value,
    });
    syncSettings();
    render();
  };
  el.addEventListener("input", () => {
    if (el.type !== "number") apply();
  });
  el.addEventListener("change", () => {
    if (el.type === "number") apply();
    commit();
  });
}
for (const el of $$("[data-layout]"))
  el.addEventListener("click", () => {
    state.settings.layout = el.dataset.layout;
    commit();
  });
for (const el of $$("[data-color]"))
  el.addEventListener("click", () => {
    state.settings.background = el.dataset.color;
    state.settings.transparent = false;
    commit();
  });
for (const el of $$("[data-image]")) {
  el.addEventListener("input", () =>
    editSelection(
      el.dataset.image,
      ["range", "number"].includes(el.type) ? Number(el.value) : el.value,
      false,
    ),
  );
  el.addEventListener("change", commit);
}
$("#size-preset").addEventListener("change", (e) => {
  if (e.target.value === "custom") {
    $("#canvas-width").focus();
    return;
  }
  const [width, height] = e.target.value.split("x").map(Number);
  Object.assign(state.settings, { width, height });
  commit();
});
$("#swap-size").addEventListener("click", () => {
  [state.settings.width, state.settings.height] = [
    state.settings.height,
    state.settings.width,
  ];
  commit();
});
$("#reset-settings").addEventListener("click", () => {
  state.settings = { ...defaults };
  commit();
  notify("Grid settings reset.");
});
$("#undo").addEventListener("click", () => restoreHistory(historyIndex - 1));
$("#redo").addEventListener("click", () => restoreHistory(historyIndex + 1));
$("#fit-view").addEventListener("click", () => {
  $("#view-zoom").value = "fit";
  render();
});
$("#view-zoom").addEventListener("change", render);
new ResizeObserver(render).observe(viewport);
$("#shuffle").addEventListener("click", () => {
  for (let i = state.images.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [state.images[i], state.images[j]] = [state.images[j], state.images[i]];
  }
  commit();
});
$("#sort-images").addEventListener("change", (e) => {
  const sort = e.target.value;
  if (!sort) return;
  state.images.sort((p, q) => {
    const a = assets.get(p.assetId),
      b = assets.get(q.assetId);
    return sort === "name"
      ? a.name.localeCompare(b.name, undefined, { numeric: true })
      : sort === "name-desc"
        ? b.name.localeCompare(a.name, undefined, { numeric: true })
        : sort === "size"
          ? b.width * b.height - a.width * a.height
          : sort === "newest"
            ? b.modified - a.modified
            : a.modified - b.modified;
  });
  e.target.value = "";
  commit();
});
$("#select-all").addEventListener("click", () => {
  selected = new Set(state.images.map((p) => p.id));
  selectionUpdate();
});
$("#deselect").addEventListener("click", () => {
  selected.clear();
  cropId = null;
  update();
});
$("#remove").addEventListener("click", removeSelected);
function removeSelected() {
  if (!selected.size || busy) return;
  state.images = state.images.filter((p) => !selected.has(p.id));
  selected.clear();
  cropId = null;
  commit();
}
$("#duplicate").addEventListener("click", () => {
  const newImages = [];
  const ids = new Set();
  for (const p of state.images) {
    newImages.push(p);
    if (selected.has(p.id) && state.images.length + ids.size < maxFiles) {
      const copy = { ...p, id: newId() };
      newImages.push(copy);
      ids.add(copy.id);
    }
  }
  state.images = newImages;
  selected = ids;
  commit();
});
$("#rotate-image").addEventListener("click", () => {
  for (const p of state.images)
    if (selected.has(p.id)) p.rotation = (p.rotation + 90) % 360;
  commit();
});
$("#flip-image-x").addEventListener("click", () => {
  for (const p of state.images) if (selected.has(p.id)) p.flipX = !p.flipX;
  commit();
});
$("#flip-image-y").addEventListener("click", () => {
  for (const p of state.images) if (selected.has(p.id)) p.flipY = !p.flipY;
  commit();
});
$("#reset-image").addEventListener("click", () => {
  for (const p of state.images)
    if (selected.has(p.id))
      Object.assign(p, { ...imageDefaults, caption: p.caption });
  commit();
});
function moveSelected(direction) {
  const a = state.images;
  if (direction < 0) {
    for (let i = 1; i < a.length; i++)
      if (selected.has(a[i].id) && !selected.has(a[i - 1].id))
        [a[i], a[i - 1]] = [a[i - 1], a[i]];
  } else {
    for (let i = a.length - 2; i >= 0; i--)
      if (selected.has(a[i].id) && !selected.has(a[i + 1].id))
        [a[i], a[i + 1]] = [a[i + 1], a[i]];
  }
  commit();
}
$("#move-earlier").addEventListener("click", () => moveSelected(-1));
$("#move-later").addEventListener("click", () => moveSelected(1));
for (const list of [$("#image-list"), $("#cell-overlays")]) {
  list.addEventListener("click", (e) => {
    const el = e.target.closest("[data-id]");
    if (el) selectImage(el.dataset.id, e);
  });
  list.addEventListener("dragstart", (e) => {
    const el = e.target.closest("[data-id]");
    if (!el || cropId === el.dataset.id) {
      e.preventDefault();
      return;
    }
    if (!selected.has(el.dataset.id)) selectImage(el.dataset.id);
    dragIds = new Set(selected);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", el.dataset.id);
  });
  list.addEventListener("dragover", (e) => {
    if (!dragIds) return;
    const el = e.target.closest("[data-id]");
    if (el) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      el.classList.add("drag-over");
    }
  });
  list.addEventListener("dragleave", (e) => {
    const el = e.target.closest("[data-id]");
    if (el && !el.contains(e.relatedTarget)) el.classList.remove("drag-over");
  });
  list.addEventListener("drop", (e) => {
    const el = e.target.closest("[data-id]");
    if (!dragIds) return;
    e.preventDefault();
    e.stopPropagation();
    state.images = moveItems(state.images, dragIds, el?.dataset.id);
    dragIds = null;
    commit();
  });
  list.addEventListener("dragend", () => {
    dragIds = null;
    $$(".drag-over").forEach((el) => el.classList.remove("drag-over"));
  });
}
$("#cell-overlays").addEventListener("dblclick", (e) => {
  const el = e.target.closest("[data-id]");
  if (!el) return;
  cropId = el.dataset.id;
  selected = new Set([cropId]);
  update();
  notify("Crop mode: drag to reposition. Press Escape to finish.");
});
let cropDrag;
$("#cell-overlays").addEventListener("pointerdown", (e) => {
  const el = e.target.closest("[data-id]");
  if (!el || el.dataset.id !== cropId) return;
  e.preventDefault();
  const p = state.images.find((p) => p.id === cropId),
    a = assets.get(p.assetId),
    cell = layoutCells(state.images.length, state.settings)[
      state.images.indexOf(p)
    ];
  const rotated = p.rotation % 180 !== 0,
    place = imagePlacement(
      rotated ? a.height : a.width,
      rotated ? a.width : a.height,
      cell.w,
      cell.h - cell.labelHeight,
      p.fit === "inherit" ? state.settings.fit : p.fit,
      p.zoom,
      p.x,
      p.y,
    );
  const scale = $("#canvas-container").clientWidth / state.settings.width;
  cropDrag = {
    p,
    x: e.clientX,
    y: e.clientY,
    px: p.x,
    py: p.y,
    dx: (cell.w - place.w) * scale,
    dy: (cell.h - cell.labelHeight - place.h) * scale,
  };
  el.setPointerCapture(e.pointerId);
});
$("#cell-overlays").addEventListener("pointermove", (e) => {
  if (!cropDrag) return;
  const d = cropDrag;
  d.p.x = clamp(
    d.px + (Math.abs(d.dx) > 1 ? (e.clientX - d.x) / d.dx : 0),
    0,
    1,
  );
  d.p.y = clamp(
    d.py + (Math.abs(d.dy) > 1 ? (e.clientY - d.y) / d.dy : 0),
    0,
    1,
  );
  const s = canvas.width / state.settings.width;
  drawGrid(ctx, s);
  syncSelection();
});
function finishCrop() {
  if (cropDrag) {
    cropDrag = null;
    commit();
  }
}
$("#cell-overlays").addEventListener("pointerup", finishCrop);
$("#cell-overlays").addEventListener("pointercancel", finishCrop);
let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  if (dragIds || ![...e.dataTransfer.types].includes("Files")) return;
  e.preventDefault();
  dragDepth++;
  $("#drop-overlay").hidden = false;
});
window.addEventListener("dragleave", (e) => {
  if (dragIds) return;
  if (--dragDepth <= 0) {
    dragDepth = 0;
    $("#drop-overlay").hidden = true;
  }
});
window.addEventListener("dragover", (e) => {
  if ([...e.dataTransfer.types].includes("Files")) e.preventDefault();
});
window.addEventListener("drop", (e) => {
  dragDepth = 0;
  $("#drop-overlay").hidden = true;
  if (e.dataTransfer.files.length) {
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  }
});
document.addEventListener("paste", (e) => {
  if (
    e.target.matches("input,textarea,[contenteditable]") ||
    document.querySelector("dialog[open]")
  )
    return;
  const files = [...e.clipboardData.items]
    .filter((i) => i.type.startsWith("image/"))
    .map((i) => i.getAsFile())
    .filter(Boolean);
  if (files.length) {
    e.preventDefault();
    addFiles(files);
  }
});
$("#file-input").addEventListener("change", (e) => addFiles(e.target.files));
$("#project-input").addEventListener("change", (e) =>
  openProject(e.target.files[0]),
);
$("#project-button").addEventListener("click", () => {
  const menu = $("#project-menu");
  menu.hidden = !menu.hidden;
  $("#project-button").setAttribute("aria-expanded", !menu.hidden);
});
document.addEventListener("click", async (e) => {
  if (!e.target.closest("#project-button,#project-menu"))
    $("#project-menu").hidden = true;
  const action = e.target.closest("[data-action]")?.dataset.action;
  if (!action) return;
  $("#project-menu").hidden = true;
  if (action === "add") $("#file-input").click();
  if (action === "save-project") saveProject();
  if (action === "open-project") $("#project-input").click();
  if (action === "help") $("#help-dialog").showModal();
  if (action === "new-project" && !busy && (await confirmReplace())) {
    state = { settings: { ...defaults }, images: [] };
    selected.clear();
    cropId = null;
    history = [];
    historyIndex = -1;
    commit();
    dirty = false;
  }
});
for (const el of $$("[data-close]"))
  el.addEventListener("click", () => el.closest("dialog").close());
for (const dialog of $$("dialog"))
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      )
        dialog.close();
    }
  });
$("#cancel-confirm").addEventListener("click", () =>
  $("#confirm-dialog").close("cancel"),
);
$("#accept-confirm").addEventListener("click", () =>
  $("#confirm-dialog").close("accept"),
);
$("#confirm-dialog").addEventListener("close", () => {
  confirmResolve?.($("#confirm-dialog").returnValue === "accept");
  confirmResolve = null;
  $("#confirm-dialog").returnValue = "";
});
$("#open-export").addEventListener("click", openExport);
$("#download").addEventListener("click", exportGrid);
for (const id of ["export-format", "export-scale", "export-quality"])
  $("#" + id).addEventListener("input", syncExport);
document.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey,
    editing = e.target.matches("input,textarea,select,[contenteditable]"),
    dialogOpen = !!document.querySelector("dialog[open]");
  if (e.key === "Escape") {
    cropId = null;
    $("#project-menu").hidden = true;
    if (!dialogOpen) {
      selected.clear();
      update();
    }
    return;
  }
  if (dialogOpen || editing) return;
  if (mod && e.key.toLowerCase() === "z") {
    e.preventDefault();
    restoreHistory(historyIndex + (e.shiftKey ? 1 : -1));
  } else if (mod && e.key.toLowerCase() === "y") {
    e.preventDefault();
    restoreHistory(historyIndex + 1);
  } else if (mod && e.key.toLowerCase() === "a") {
    e.preventDefault();
    selected = new Set(state.images.map((p) => p.id));
    selectionUpdate();
  } else if (mod && e.key.toLowerCase() === "s") {
    e.preventDefault();
    saveProject();
  } else if (mod && e.key.toLowerCase() === "e") {
    e.preventDefault();
    openExport();
  } else if (e.key === "Delete" || e.key === "Backspace") {
    e.preventDefault();
    removeSelected();
  } else if (e.key === "?") $("#help-dialog").showModal();
});
window.addEventListener("beforeunload", (e) => {
  if (dirty && state.images.length) {
    e.preventDefault();
    e.returnValue = "";
  }
});

async function loadDemo() {
  if (busy) return;
  const palettes = [
    ["#cad7d9", "#748d92", "#364e58", "#e9c5aa"],
    ["#e5d6c5", "#b19378", "#7a7567", "#f5e8cd"],
    ["#d7e0d8", "#789a87", "#3e6f61", "#f3e9c9"],
    ["#e5ced0", "#be9193", "#795f7b", "#fae3c9"],
    ["#d5dbe7", "#889ab5", "#4f627d", "#f0e1c6"],
    ["#e2dfcc", "#afad83", "#737c60", "#f2d8a0"],
  ];
  const names = [
    "Northern light",
    "Quiet dunes",
    "Forest morning",
    "Evening glow",
    "Blue distance",
    "Golden hour",
  ];
  const files = palettes.map(([sky, back, front, sun], i) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${sun}"/></linearGradient><linearGradient id="water" x2="0" y2="1"><stop stop-color="${back}"/><stop offset="1" stop-color="${sky}"/></linearGradient><filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="linear" slope=".1"/></feComponentTransfer><feBlend in="SourceGraphic" mode="multiply"/></filter></defs><g filter="url(#grain)"><rect width="1200" height="900" fill="url(#sky)"/><circle cx="${830 - i * 47}" cy="${210 + i * 15}" r="${62 + i * 5}" fill="${sun}"/><path d="M0 550 180 ${210 + i * 30} 420 480 710 ${290 - i * 15} 1000 500 1200 350V900H0Z" fill="${back}"/><path d="M0 640 240 480 490 660 900 450 1200 610V900H0Z" fill="${front}"/><path d="M0 740Q300 600 600 730T1200 720V900H0Z" fill="url(#water)" opacity=".7"/><path d="M0 875Q380 760 710 860T1200 820V900H0Z" fill="${front}" opacity=".8"/></g></svg>`;
    return new File([svg], names[i] + ".svg", { type: "image/svg+xml" });
  });
  await addFiles(files);
  selected.clear();
  state.settings.radius = 12;
  commit();
  notify(
    "Sample collection added. Try a layout or double-click an image to crop.",
  );
}
$("#load-demo").addEventListener("click", loadDemo);
history = [snapshot()];
historyIndex = 0;
update();
