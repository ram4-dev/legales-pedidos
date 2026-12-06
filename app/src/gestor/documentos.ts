import { createHash } from 'node:crypto';
import { linkInterno } from '../contrato/index.ts';
import type { RepositorioDocumentos, VersionDocumento } from '../contrato/index.ts';

const AHORA_FIJO = '2026-12-01T09:00:00.000Z';
const CONTENIDO_FICTICIO = new TextEncoder().encode('Contenido ficticio del documento.');
const sha256De = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

// Mock sin estado: no guarda nada; siempre hay una única versión 1.
export function crearRepositorioMock(ahora: () => string = () => AHORA_FIJO): RepositorioDocumentos {
  const vigente = (pedidoId: string): VersionDocumento => ({
    pedidoId, version: 1, sha256: sha256De(CONTENIDO_FICTICIO), bytes: CONTENIDO_FICTICIO.length,
    subidoPor: 'carla', en: ahora(), link: linkInterno(pedidoId, 1),
  });
  return {
    async subirVersion({ pedidoId, por, contenido }) {
      if (contenido.length === 0) return { clase: 'error', error: 'contenido_vacio' };
      const version: VersionDocumento = {
        pedidoId, version: 1, sha256: sha256De(contenido), bytes: contenido.length,
        subidoPor: por, en: ahora(), link: linkInterno(pedidoId, 1),
      };
      return { clase: 'subida', version };
    },
    async vigente(id) { return vigente(id); },
    async historial(id) { return [vigente(id)]; },
    async contenido(_id, version) { return version === 1 ? CONTENIDO_FICTICIO.slice() : undefined; },
  };
}
