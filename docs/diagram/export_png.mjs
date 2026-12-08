// Exports the .excalidraw file to PNG with the same library the viewer uses (Excalidraw 0.17.6), in headless Chromium.
//
// Usage (from docs/diagram/):
//   node export_png.mjs legal-requests-flow.excalidraw legal-requests-flow.png [width]
//
// Needs Playwright with its Chromium. If it is not installed here, PLAYWRIGHT points to the package:
//   PLAYWRIGHT=/path/to/front/node_modules/playwright/index.js node export_png.mjs ...
//
// The scene is passed to the page in memory; the page only downloads the Excalidraw library and its fonts from the CDN.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [input, output, widthText = '2000'] = process.argv.slice(2);
if (!input || !output) {
  console.error('usage: node export_png.mjs <input.excalidraw> <output.png> [width]');
  process.exit(1);
}
const width = Number(widthText);
const scene = JSON.parse(readFileSync(input, 'utf8'));
const playwright = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : 'playwright');
const chromium = playwright.chromium ?? playwright.default.chromium;

const CDN = 'https://cdn.jsdelivr.net/npm';
const page = `<!doctype html><html><head><meta charset="utf-8">
<script>window.EXCALIDRAW_ASSET_PATH="${CDN}/@excalidraw/excalidraw@0.17.6/dist/";</script>
<script src="${CDN}/react@18.2.0/umd/react.production.min.js"></script>
<script src="${CDN}/react-dom@18.2.0/umd/react-dom.production.min.js"></script>
<script src="${CDN}/@excalidraw/excalidraw@0.17.6/dist/excalidraw.production.min.js"></script>
</head><body></body></html>`;

const browser = await chromium.launch();
try {
  const tab = await browser.newPage();
  await tab.setContent(page, { waitUntil: 'networkidle' });
  const base64 = await tab.evaluate(async ({ scene, width }) => {
    await Promise.all(['20px Virgil', '20px Helvetica', '20px Cascadia'].map((f) => document.fonts.load(f)));
    const blob = await window.ExcalidrawLib.exportToBlob({
      elements: scene.elements,
      files: scene.files ?? {},
      appState: { exportBackground: true, viewBackgroundColor: '#ffffff' },
      mimeType: 'image/png',
      exportPadding: 20,
      getDimensions: (w, h) => ({ width, height: Math.round((h * width) / w), scale: width / w }),
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  }, { scene, width });
  writeFileSync(output, Buffer.from(base64, 'base64'));
  console.log('png written:', output);
} finally {
  await browser.close();
}
