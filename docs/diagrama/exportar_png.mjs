// Exporta el .excalidraw a PNG con la misma librería que usa el visor (Excalidraw 0.17.6), en un Chromium headless.
//
// Uso (desde docs/diagrama/):
//   node exportar_png.mjs legales-circuito.excalidraw legales-circuito.png [ancho]
//
// Hace falta Playwright con su Chromium. Si no está instalado acá, PLAYWRIGHT apunta al paquete:
//   PLAYWRIGHT=/ruta/a/front/node_modules/playwright/index.js node exportar_png.mjs ...
//
// La escena se pasa a la página en memoria; la página solo descarga la librería de Excalidraw y sus fuentes del CDN.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [entrada, salida, anchoTexto = '2000'] = process.argv.slice(2);
if (!entrada || !salida) {
  console.error('uso: node exportar_png.mjs <entrada.excalidraw> <salida.png> [ancho]');
  process.exit(1);
}
const ancho = Number(anchoTexto);
const escena = JSON.parse(readFileSync(entrada, 'utf8'));
const playwright = await import(process.env.PLAYWRIGHT ? pathToFileURL(process.env.PLAYWRIGHT).href : 'playwright');
const chromium = playwright.chromium ?? playwright.default.chromium;

const CDN = 'https://cdn.jsdelivr.net/npm';
const pagina = `<!doctype html><html><head><meta charset="utf-8">
<script>window.EXCALIDRAW_ASSET_PATH="${CDN}/@excalidraw/excalidraw@0.17.6/dist/";</script>
<script src="${CDN}/react@18.2.0/umd/react.production.min.js"></script>
<script src="${CDN}/react-dom@18.2.0/umd/react-dom.production.min.js"></script>
<script src="${CDN}/@excalidraw/excalidraw@0.17.6/dist/excalidraw.production.min.js"></script>
</head><body></body></html>`;

const navegador = await chromium.launch();
try {
  const tab = await navegador.newPage();
  await tab.setContent(pagina, { waitUntil: 'networkidle' });
  const base64 = await tab.evaluate(async ({ escena, ancho }) => {
    await Promise.all(['20px Virgil', '20px Helvetica', '20px Cascadia'].map((f) => document.fonts.load(f)));
    const blob = await window.ExcalidrawLib.exportToBlob({
      elements: escena.elements,
      files: escena.files ?? {},
      appState: { exportBackground: true, viewBackgroundColor: '#ffffff' },
      mimeType: 'image/png',
      exportPadding: 20,
      getDimensions: (w, h) => ({ width: ancho, height: Math.round((h * ancho) / w), scale: ancho / w }),
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  }, { escena, ancho });
  writeFileSync(salida, Buffer.from(base64, 'base64'));
  console.log('png generado:', salida);
} finally {
  await navegador.close();
}
