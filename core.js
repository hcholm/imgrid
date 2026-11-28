export const defaults = Object.freeze({
  layout: "grid",
  columns: 3,
  width: 2400,
  height: 1600,
  gap: 24,
  padding: 48,
  radius: 0,
  background: "#ffffff",
  transparent: false,
  border: 0,
  borderColor: "#ffffff",
  fit: "cover",
  labels: "none",
  labelSize: 28,
  labelColor: "#282733",
  labelBackground: "#ffffff",
  format: "png",
  quality: 92,
  filename: "my-image-grid",
});
export const imageDefaults = Object.freeze({
  fit: "inherit",
  zoom: 1,
  x: 0.5,
  y: 0.5,
  rotation: 0,
  flipX: false,
  flipY: false,
  filter: "none",
  caption: "",
});
export const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
export function normalizeSettings(input = {}) {
  const s = { ...defaults };
  for (const k of Object.keys(defaults))
    if (Object.hasOwn(input, k)) s[k] = input[k];
  for (const [key, min, max] of [
    ["columns", 1, 20],
    ["width", 64, 10000],
    ["height", 64, 10000],
    ["gap", 0, 300],
    ["padding", 0, 500],
    ["radius", 0, 300],
    ["border", 0, 100],
    ["labelSize", 12, 150],
    ["quality", 1, 100],
  ]) {
    s[key] = Math.round(
      clamp(Number(s[key]) || (min ? defaults[key] : 0), min, max),
    );
  }
  for (const k of [
    "background",
    "borderColor",
    "labelColor",
    "labelBackground",
  ])
    if (!/^#[0-9a-f]{6}$/i.test(s[k])) s[k] = defaults[k];
  if (!["grid", "featured", "rows", "column"].includes(s.layout))
    s.layout = "grid";
  if (!["cover", "contain", "stretch"].includes(s.fit)) s.fit = "cover";
  if (!["none", "filename", "number", "caption"].includes(s.labels))
    s.labels = "none";
  if (!["png", "jpeg", "webp"].includes(s.format)) s.format = "png";
  s.transparent = !!s.transparent;
  s.filename =
    String(s.filename)
      .replace(/[^\p{L}\p{N}_. -]/gu, "")
      .slice(0, 80) || defaults.filename;
  return s;
}
export function normalizeImage(input = {}) {
  const p = { ...imageDefaults };
  for (const k of Object.keys(imageDefaults))
    if (Object.hasOwn(input, k)) p[k] = input[k];
  p.zoom = clamp(Number(p.zoom) || 1, 1, 5);
  p.x = clamp(Number(p.x) || 0, 0, 1);
  p.y = clamp(Number(p.y) || 0, 0, 1);
  p.rotation =
    (((Math.round((Number(p.rotation) || 0) / 90) * 90) % 360) + 360) % 360;
  p.flipX = !!p.flipX;
  p.flipY = !!p.flipY;
  if (!["inherit", "cover", "contain", "stretch"].includes(p.fit))
    p.fit = "inherit";
  if (!["none", "grayscale", "sepia", "vivid"].includes(p.filter))
    p.filter = "none";
  p.caption = String(p.caption).slice(0, 300);
  return p;
}
export function layoutCells(count, settings) {
  if (!count) return [];
  const s = normalizeSettings(settings);
  const cols =
    s.layout === "column"
      ? 1
      : s.layout === "rows"
        ? count
        : Math.min(s.columns, count);
  const featured = s.layout === "featured" && count >= 3 && cols >= 2;
  const rows = Math.ceil((count + (featured ? 3 : 0)) / cols);
  const p = Math.min(s.padding, (s.width - 1) / 2, (s.height - 1) / 2);
  const gap = Math.min(
    s.gap,
    cols > 1 ? (s.width - 2 * p - 1) / (cols - 1) : s.gap,
    rows > 1 ? (s.height - 2 * p - 1) / (rows - 1) : s.gap,
  );
  const cw = (s.width - 2 * p - gap * (cols - 1)) / cols,
    ch = (s.height - 2 * p - gap * (rows - 1)) / rows;
  const positions = [];
  if (featured) positions.push({ c: 0, r: 0, cs: 2, rs: 2 });
  for (let r = 0; positions.length < count; r++)
    for (let c = 0; c < cols && positions.length < count; c++) {
      if (featured && r < 2 && c < 2) continue;
      positions.push({ c, r, cs: 1, rs: 1 });
    }
  const labelHeight =
    s.labels === "none" ? 0 : Math.min(s.labelSize * 1.8, ch * 0.35);
  return positions.map(({ c, r, cs, rs }) => ({
    x: p + c * (cw + gap),
    y: p + r * (ch + gap),
    w: cw * cs + gap * (cs - 1),
    h: ch * rs + gap * (rs - 1),
    labelHeight,
  }));
}
export function imagePlacement(
  iw,
  ih,
  w,
  h,
  fit = "cover",
  zoom = 1,
  x = 0.5,
  y = 0.5,
) {
  if (fit === "stretch")
    return {
      w: w * zoom,
      h: h * zoom,
      x: (w - w * zoom) * x,
      y: (h - h * zoom) * y,
    };
  const scale =
    (fit === "contain" ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih)) *
    zoom;
  return {
    w: iw * scale,
    h: ih * scale,
    x: (w - iw * scale) * x,
    y: (h - ih * scale) * y,
  };
}
export function moveItems(items, selected, targetId) {
  const moving = items.filter((x) => selected.has(x.id));
  if (!moving.length || selected.has(targetId)) return [...items];
  const rest = items.filter((x) => !selected.has(x.id));
  const index =
    targetId == null ? rest.length : rest.findIndex((x) => x.id === targetId);
  rest.splice(index < 0 ? rest.length : index, 0, ...moving);
  return rest;
}
export function exportDimensions(s, scale = 1) {
  const width = Math.round(s.width * scale),
    height = Math.round(s.height * scale);
  if (
    width < 1 ||
    height < 1 ||
    width > 16000 ||
    height > 16000 ||
    width * height > 64000000
  )
    throw Error(
      "Choose a smaller export: maximum 16,000 px per side and 64 megapixels.",
    );
  return { width, height };
}
export function pdfFromJpeg(jpegBytes, width, height) {
  const enc = new TextEncoder(),
    parts = [],
    offsets = [0];
  let length = 0;
  const add = (v) => {
    const b = typeof v === "string" ? enc.encode(v) : v;
    parts.push(b);
    length += b.length;
  };
  const object = (id, content) => {
    offsets[id] = length;
    add(`${id} 0 obj\n${content}\nendobj\n`);
  };
  // A raster PDF with a page sized at 300 pixels per inch.
  const pw = +((width * 72) / 300).toFixed(3),
    ph = +((height * 72) / 300).toFixed(3);
  add("%PDF-1.4\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object(
    3,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
  );
  offsets[4] = length;
  add(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  );
  add(jpegBytes);
  add("\nendstream\nendobj\n");
  const stream = `q\n${pw} 0 0 ${ph} 0 0 cm\n/Im0 Do\nQ\n`;
  object(
    5,
    `<< /Length ${enc.encode(stream).length} >>\nstream\n${stream}endstream`,
  );
  const xref = length;
  add("xref\n0 6\n0000000000 65535 f \n");
  for (let i = 1; i <= 5; i++)
    add(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  add(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
