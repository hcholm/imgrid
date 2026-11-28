import { cp, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";

const root = resolve(import.meta.dirname, "..");
const destination = join(root, "dist", "imgrid");
await mkdir(destination, { recursive: true });
for (const file of [
  "index.html",
  "styles.css",
  "app.js",
  "core.mjs",
  "render.mjs",
  "LICENSE",
  "assets",
]) {
  await cp(join(root, file), join(destination, file), { recursive: true });
}
console.log(`FTP upload folder: ${destination}`);
console.log("Upload its contents to /eget/hch.no/www/imgrid/");
