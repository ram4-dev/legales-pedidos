import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';

// La interfaz compilada (`npm run build`, Vite) vive en publico/: index.html y los archivos con hash de publico/assets/.
const PUBLIC = new URL('../../public/', import.meta.url);
const ASSET = /^\/assets\/([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(js|css|woff2|woff|svg))$/;
const TYPES: Readonly<Record<string, string>> = {
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  woff2: 'font/woff2',
  woff: 'font/woff',
  svg: 'image/svg+xml',
};
const NONCE_MARK = '__NONCE__';

// Los diálogos inyectan un <style> para bloquear el scroll: entra solo con el nonce de esta respuesta.
const csp = (nonce: string): string =>
  `default-src 'self'; script-src 'self'; style-src 'self' 'nonce-${nonce}'; connect-src 'self'; img-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`;

const NO_COMPILE = `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>Pedidos a Legales</title></head>
<body><p>Falta compilar la interfaz: corré <code>npm run build</code> en front/ (o <code>npm start</code>, que compila y arranca).</p></body>
</html>
`;

function send(res: ServerResponse, type: string, body: Buffer, nonce: string): void {
  res.writeHead(200, {
    'content-type': type,
    'content-length': String(body.length),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': csp(nonce),
  });
  res.end(body);
}

async function read(name: string): Promise<Buffer | undefined> {
  try {
    return await readFile(new URL(name, PUBLIC));
  } catch {
    return undefined;
  }
}

// true si respondió; false si la ruta no es estática (el llamador da el 404 único). Sin decodificar la ruta: `%`, `..` y `/` extra no matchean.
export async function serveStatic(path: string, res: ServerResponse): Promise<boolean> {
  const nonce = randomBytes(16).toString('base64');
  if (path === '/') {
    const html = (await read('index.html'))?.toString('utf8') ?? NO_COMPILE;
    send(res, 'text/html; charset=utf-8', Buffer.from(html.replaceAll(NONCE_MARK, nonce)), nonce);
    return true;
  }
  const m = ASSET.exec(path);
  if (m === null) return false;
  const body = await read(`assets/${m[1] ?? ''}`);
  if (body === undefined) return false;
  send(res, TYPES[m[2] ?? ''] ?? 'application/octet-stream', body, nonce);
  return true;
}
