import { realpathSync } from 'node:fs';
import { sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Único dueño de «esta ruta real queda dentro del repo». La raíz se calcula en cada llamada.
export function dentroDelRepo(rutaReal: string): boolean {
  const raiz = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
  return rutaReal === raiz || rutaReal.startsWith(raiz + sep);
}
