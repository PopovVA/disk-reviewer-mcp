import { build } from "esbuild";
import { chmodSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const entryPath = resolve(__dirname, "../src/index.ts");
const outPath = resolve(__dirname, "../dist/index.js");

mkdirSync(dirname(outPath), { recursive: true });

await build({
  entryPoints: [entryPath],
  outfile: outPath,
  bundle: true,
  platform: "node",
  format: "esm",
  target: ["node20"],
  banner: {
    js: [
      "#!/usr/bin/env node",
      'import { createRequire as __createRequire } from "node:module";',
      "const require = __createRequire(import.meta.url);",
    ].join("\n"),
  },
  sourcemap: false,
  minify: false,
});

chmodSync(outPath, 0o755);
console.log(`Built ${outPath}`);
