import { cp, mkdir, unlink } from "node:fs/promises";
import { resolve, join } from "node:path";

const root = resolve(import.meta.dirname, "..");
const destination = join(root, "dist", "imgrid");
await mkdir(destination, { recursive: true });
// Remove superseded browser modules from previously prepared FTP folders.
for (const obsolete of ["core.mjs", "render.mjs"]) {
  await unlink(join(destination, obsolete)).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
}
for (const file of [
  "index.html",
  "styles.css",
  "app.js",
  "core.js",
  "render.js",
  "LICENSE",
  "assets",
]) {
  await cp(join(root, file), join(destination, file), { recursive: true });
}
console.log(`FTP upload folder: ${destination}`);
console.log("Upload its contents to /eget/hch.no/www/imgrid/");
