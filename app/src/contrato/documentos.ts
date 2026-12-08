import type { UsuarioId } from '../../../contrato/src/index.ts';

export type LinkInterno = `interno:documentos/${string}/v${number}`;   // un https:// no compila
export function linkInterno(pedidoId: string, version: number): LinkInterno {
  return `interno:documentos/${pedidoId}/v${version}`;
}

export interface VersionDocumento {
  readonly pedidoId: string; readonly version: number; readonly sha256: string; readonly bytes: number;
  readonly subidoPor: UsuarioId; readonly en: string; readonly link: LinkInterno;
}
export type ResultadoSubida =
  | { readonly clase: 'subida'; readonly version: VersionDocumento }
  | { readonly clase: 'sin_cambio'; readonly motivo: 'repetido'; readonly version: VersionDocumento }
  | { readonly clase: 'error'; readonly error: 'contenido_vacio' | 'request_id_reusado' };

export interface RepositorioDocumentos {   // lo implementa #21 (ficticio, en memoria)
  subirVersion(p: { readonly requestId: string; readonly pedidoId: string; readonly por: UsuarioId; readonly contenido: Uint8Array }): Promise<ResultadoSubida>;
  vigente(pedidoId: string): Promise<VersionDocumento | undefined>;          // una sola vigente: la última
  historial(pedidoId: string): Promise<readonly VersionDocumento[]>;
  contenido(pedidoId: string, version: number): Promise<Uint8Array | undefined>;   // no autoriza: autoriza la API de permisos
}
