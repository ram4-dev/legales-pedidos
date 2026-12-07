import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';

// La interfaz compilada (`npm run build`, Vite) vive en publico/: index.html y los archivos con hash de publico/assets/.
const PUBLICO = new URL('../../publico/', import.meta.url);
const ASSET = /^\/assets\/([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(js|css|woff2|woff|svg))$/;
const TIPOS: Readonly<Record<string, string>> = {
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  woff2: 'font/woff2',
  woff: 'font/woff',
  svg: 'image/svg+xml',
};
const MARCA_NONCE = '__NONCE__';

// Los diálogos inyectan un <style> para bloquear el scroll: entra solo con el nonce de esta respuesta.
const csp = (nonce: string): string =>
  `default-src 'self'; script-src 'self'; style-src 'self' 'nonce-${nonce}'; connect-src 'self'; img-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`;

const SIN_COMPILAR = `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>Pedidos a Legales</title></head>
<body><p>Falta compilar la interfaz: corré <code>npm run build</code> en front/ (o <code>npm start</code>, que compila y arranca).</p></body>
</html>
`;

function enviar(res: ServerResponse, tipo: string, cuerpo: Buffer, nonce: string): void {
  res.writeHead(200, {
    'content-type': tipo,
    'content-length': String(cuerpo.length),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': csp(nonce),
  });
  res.end(cuerpo);
}

async function leer(nombre: string): Promise<Buffer | undefined> {
  try {
    return await readFile(new URL(nombre, PUBLICO));
  } catch {
    return undefined;
  }
}

// true si respondió; false si la ruta no es estática (el llamador da el 404 único). Sin decodificar la ruta: `%`, `..` y `/` extra no matchean.
export async function servirEstatico(ruta: string, res: ServerResponse): Promise<boolean> {
  const nonce = randomBytes(16).toString('base64');
  if (ruta === '/') {
    const html = (await leer('index.html'))?.toString('utf8') ?? SIN_COMPILAR;
    enviar(res, 'text/html; charset=utf-8', Buffer.from(html.replaceAll(MARCA_NONCE, nonce)), nonce);
    return true;
  }
  const m = ASSET.exec(ruta);
  if (m === null) return false;
  const cuerpo = await leer(`assets/${m[1] ?? ''}`);
  if (cuerpo === undefined) return false;
  enviar(res, TIPOS[m[2] ?? ''] ?? 'application/octet-stream', cuerpo, nonce);
  return true;
}
