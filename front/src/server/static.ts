import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';

// The built interface (`npm run build`, Vite) lives in public/: index.html and the hashed files in public/assets/.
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

// Dialogs inject a <style> to lock scrolling: it only gets in with this response's nonce.
const csp = (nonce: string): string =>
  `default-src 'self'; script-src 'self'; style-src 'self' 'nonce-${nonce}'; connect-src 'self'; img-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`;

const NO_COMPILE = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Legal Requests</title></head>
<body><p>The interface is not built yet: run <code>npm run build</code> in front/ (or <code>npm start</code>, which builds and starts).</p></body>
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

// true if it replied; false if the path is not static (the caller gives the single 404). The path is not decoded: `%`, `..` and extra `/` do not match.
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
