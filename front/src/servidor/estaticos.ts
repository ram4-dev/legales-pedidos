import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { stripTypeScriptTypes } from 'node:module';

const PUBLICO = new URL('../../publico/', import.meta.url);
const NAVEGADOR = new URL('../navegador/', import.meta.url);
const NOMBRE_NAVEGADOR = /^\/navegador\/([a-z]+\.ts)$/;

const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const CUERPO_404 = Buffer.from(JSON.stringify({ error: 'no encontrado' }));

function enviar(res: ServerResponse, status: number, tipo: string, cuerpo: Buffer): void {
  res.writeHead(status, {
    'content-type': tipo,
    'content-length': String(cuerpo.length),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': CSP,
  });
  res.end(cuerpo);
}

// Devuelve el archivo y su tipo, o undefined (404 único). Sin decodificar la ruta: `%`, `..` y `/` extra no matchean.
async function resolver(ruta: string): Promise<{ cuerpo: Buffer; tipo: string } | undefined> {
  if (ruta === '/') return { cuerpo: await readFile(new URL('index.html', PUBLICO)), tipo: 'text/html; charset=utf-8' };
  if (ruta === '/estilos.css') return { cuerpo: await readFile(new URL('estilos.css', PUBLICO)), tipo: 'text/css; charset=utf-8' };
  const nombre = NOMBRE_NAVEGADOR.exec(ruta)?.[1];
  if (nombre === undefined) return undefined;
  try {
    const texto = await readFile(new URL(nombre, NAVEGADOR), 'utf8');
    return { cuerpo: Buffer.from(stripTypeScriptTypes(texto)), tipo: 'text/javascript; charset=utf-8' };
  } catch {
    return undefined;
  }
}

// true si respondió; false si la ruta no es estática (el llamador da el 404 único).
export async function servirEstatico(ruta: string, res: ServerResponse): Promise<boolean> {
  const r = await resolver(ruta);
  if (r === undefined) return false;
  enviar(res, 200, r.tipo, r.cuerpo);
  return true;
}
