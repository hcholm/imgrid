import { layoutCells, imagePlacement } from "./core.mjs";

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}
function ellipsize(c, text, max) {
  if (c.measureText(text).width <= max) return text;
  let t = text;
  while (t.length && c.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}
export function drawComposition(c, state, assets, scale = 1, opaque = false) {
  const s = state.settings;
  c.save();
  c.scale(scale, scale);
  c.clearRect(0, 0, s.width, s.height);
  if (!s.transparent || opaque) {
    c.fillStyle = s.background;
    c.fillRect(0, 0, s.width, s.height);
  }
  const cells = layoutCells(state.images.length, s);
  for (const [index, p] of state.images.entries()) {
    const cell = cells[index],
      a = assets.get(p.assetId);
    if (!a) continue;
    const { x, y, w, h, labelHeight } = cell,
      ih = Math.max(0.1, h - labelHeight);
    c.save();
    roundRect(c, x, y, w, h, s.radius);
    c.clip();
    const rotated = p.rotation % 180 !== 0,
      ow = rotated ? a.height : a.width,
      oh = rotated ? a.width : a.height;
    const fit = p.fit === "inherit" ? s.fit : p.fit,
      place = imagePlacement(ow, oh, w, ih, fit, p.zoom, p.x, p.y);
    c.save();
    c.beginPath();
    c.rect(x, y, w, ih);
    c.clip();
    c.translate(x + place.x + place.w / 2, y + place.y + place.h / 2);
    c.rotate((p.rotation * Math.PI) / 180);
    c.scale(p.flipX ? -1 : 1, p.flipY ? -1 : 1);
    c.filter =
      p.filter === "grayscale"
        ? "grayscale(1)"
        : p.filter === "sepia"
          ? "sepia(.85)"
          : p.filter === "vivid"
            ? "saturate(1.45) contrast(1.08)"
            : "none";
    const dw = rotated ? place.h : place.w,
      dh = rotated ? place.w : place.h;
    c.drawImage(a.image, -dw / 2, -dh / 2, dw, dh);
    c.restore();
    if (labelHeight) {
      c.fillStyle = s.labelBackground;
      c.fillRect(x, y + ih, w, labelHeight);
      c.fillStyle = s.labelColor;
      const fontSize = Math.min(s.labelSize, labelHeight * 0.58);
      c.font = `500 ${fontSize}px system-ui, sans-serif`;
      c.textBaseline = "middle";
      c.textAlign = "center";
      const text =
        s.labels === "filename"
          ? a.name
          : s.labels === "number"
            ? String(index + 1).padStart(2, "0")
            : p.caption;
      c.fillText(
        ellipsize(c, text, Math.max(0, w - fontSize)),
        x + w / 2,
        y + ih + labelHeight / 2,
        w,
      );
    }
    if (s.border) {
      c.strokeStyle = s.borderColor;
      c.lineWidth = s.border * 2;
      roundRect(c, x, y, w, h, s.radius);
      c.stroke();
    }
    c.restore();
  }
  c.restore();
  return cells;
}
