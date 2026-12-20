// Regenerates the file list and cache version in sw.js from what is on disk.
// Run `npm run sw` after adding, removing or changing any app file; `npm run sw -- --check` fails if sw.js is stale (used by CI).
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const walk = dir => readdirSync(join(ROOT, dir)).flatMap(n => {
  const rel = join(dir, n);
  return statSync(join(ROOT, rel)).isDirectory() ? walk(rel) : [rel];
});
const files = ["index.html", "manifest.webmanifest", ...walk("css"), ...walk("js"), ...walk("icons").filter(f => !f.endsWith("logo-512.png")), ...walk("fonts")].sort();
const hash = createHash("sha256");
for (const f of files) hash.update(f).update(readFileSync(join(ROOT, f)));
const version = "ohseearr-shell-" + hash.digest("hex").slice(0, 10);

const swPath = join(ROOT, "sw.js"), sw = readFileSync(swPath, "utf8");
const list = ["./", ...files].map(f => `  "${f}"`).join(",\n");
const next = sw
  .replace(/const SHELL = "[^"]*"/, `const SHELL = "${version}"`)
  .replace(/const FILES = \[[\s\S]*?\n\];/, `const FILES = [\n${list}\n];`);

if (process.argv.includes("--check")) {
  if (next !== sw) { console.error("sw.js is out of date: run `npm run sw`"); process.exit(1); }
} else { writeFileSync(swPath, next); console.log(`sw.js updated: ${version}, ${files.length + 1} files`); }
