import { createHash } from 'node:crypto';
import { linkInterno } from '../contrato/index.ts';
import type { RepositorioDocumentos, VersionDocumento } from '../contrato/index.ts';

export function huellaDocumento(contenido: Uint8Array): { readonly sha256: string; readonly bytes: number } {
  return { sha256: createHash('sha256').update(contenido).digest('hex'), bytes: contenido.length };
}

export type LecturaDocumentos = Pick<RepositorioDocumentos, 'vigente' | 'historial' | 'contenido'>;

interface DocsDePedido {
  readonly versiones: VersionDocumento[];
  readonly bytes: Uint8Array[];
  readonly porRequest: Map<string, { readonly huella: string; readonly version: VersionDocumento }>;
}

export function crearRepositorioEnMemoria(ahora: () => string): RepositorioDocumentos {
  const pedidos = new Map<string, DocsDePedido>();
  const de = (id: string): DocsDePedido | undefined => pedidos.get(id);
  return {
    async subirVersion({ requestId, pedidoId, por, contenido }) {
      if (contenido.length === 0) return { clase: 'error', error: 'contenido_vacio' };
      const { sha256, bytes } = huellaDocumento(contenido);
      const huella = JSON.stringify([sha256, bytes, por]);
      let docs = de(pedidoId);
      const previo = docs?.porRequest.get(requestId);
      if (previo !== undefined) {
        return previo.huella === huella
          ? { clase: 'sin_cambio', motivo: 'repetido', version: previo.version }
          : { clase: 'error', error: 'request_id_reusado' };
      }
      if (docs === undefined) {
        docs = { versiones: [], bytes: [], porRequest: new Map() };
        pedidos.set(pedidoId, docs);
      }
      const numero = docs.versiones.length + 1;
      const version: VersionDocumento = Object.freeze({
        pedidoId, version: numero, sha256, bytes, subidoPor: por, en: ahora(), link: linkInterno(pedidoId, numero),
      });
      docs.versiones.push(version);
      docs.bytes.push(contenido.slice());
      docs.porRequest.set(requestId, { huella, version });
      return { clase: 'subida', version };
    },
    async vigente(id) {
      return de(id)?.versiones.at(-1);
    },
    async historial(id) {
      return [...(de(id)?.versiones ?? [])];
    },
    async contenido(id, n) {
      return de(id)?.bytes[n - 1]?.slice();
    },
  };
}
