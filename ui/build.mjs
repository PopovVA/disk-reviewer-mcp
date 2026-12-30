import { build } from "esbuild";
import QRCode from "qrcode";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const templatePath = resolve(__dirname, "src/template.html");
const entryPath = resolve(__dirname, "src/app.ts");
const outPath = resolve(__dirname, "../assets/report.html");

const CAMPAIGN = process.env.DISK_REVIEWER_CAMPAIGN || "mcp_plugin";
const IOS_APP_STORE_URL = `https://apps.apple.com/app/apple-store/id6793253430?pt=129201965&ct=${CAMPAIGN}&mt=8`;
const ANDROID_URL = "https://diskreviewer.com/";

const qrOptions = {
  type: "svg",
  errorCorrectionLevel: "M",
  margin: 2,
  color: {
    dark: "#191919",
    light: "#ffffff",
  },
};

const iosQrSvg = await QRCode.toString(IOS_APP_STORE_URL, qrOptions);
const androidQrSvg = await QRCode.toString(ANDROID_URL, qrOptions);

const result = await build({
  entryPoints: [entryPath],
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2022"],
  write: false,
  define: {
    __IOS_APP_STORE_URL__: JSON.stringify(IOS_APP_STORE_URL),
    __ANDROID_URL__: JSON.stringify(ANDROID_URL),
    __IOS_QR_SVG__: JSON.stringify(iosQrSvg),
    __ANDROID_QR_SVG__: JSON.stringify(androidQrSvg),
  },
});

const jsBundle = result.outputFiles[0].text;
// Validate JS syntax before embedding.
new Function(jsBundle);

const template = readFileSync(templatePath, "utf8");
const safeScript = jsBundle.replace(/<\/script/gi, "<\\/script");
// Use a function replacement so `$&`, `$'`, and `$$` in minified JS are never interpreted.
const finalHtml = template.replace(
  "<!-- __APP_SCRIPT__ -->",
  () => `<script>${safeScript}</script>`
);

if (finalHtml.includes("<!-- __APP_SCRIPT__ -->")) {
  throw new Error("Template marker survived script injection!");
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, finalHtml, "utf8");
console.log(
  `Built ${outPath} (${Buffer.byteLength(finalHtml, "utf8")} bytes, syntax verified)`
);
