// Builds the unpacked extension into dist/ (load it in chrome://extensions).
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/models", { recursive: true });
cpSync("static", "dist", { recursive: true });
for (const m of ["blazeface", "faceres", "centernet"])
  for (const ext of ["json", "bin"]) cpSync(`node_modules/@vladmandic/human/models/${m}.${ext}`, `dist/models/${m}.${ext}`);

await build({ entryPoints: ["src/engine.js"], bundle: true, format: "esm", outfile: "dist/engine.js", minify: true, target: "chrome110", logLevel: "warning" });
await build({ entryPoints: ["src/content.js"], bundle: true, format: "iife", outfile: "dist/content.js", target: "chrome110", logLevel: "warning" });
await build({ entryPoints: ["src/background.js"], bundle: true, format: "iife", outfile: "dist/background.js", target: "chrome110", logLevel: "warning" });
console.log("built dist/");
