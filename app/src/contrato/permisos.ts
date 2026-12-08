import type { FichaEstado, NombreCampo } from '../../../contrato/src/index.ts';
import type { VersionDocumento } from './documentos.ts';

// Lo que app lee para armar la respuesta de un pedido. Qué campos ve cada uno lo decide la API de permisos.
export interface LecturaEstado { ficha(pedidoId: string): Promise<FichaEstado | undefined> }   // la da el Gestor; la usa la consulta de un pedido en app

export type CampoContenido = Exclude<NombreCampo, 'documento_adjunto' | 'tipo'>;   // contraparte | proposito | objeto_servicio | plazo
export interface AdjuntoVisible { readonly nombre: string; readonly tipoMime: string; readonly bytes: number }   // bytes = tamaño
export interface ContenidoPedido {
  readonly campos: Readonly<Partial<Record<CampoContenido, string>>>;
  readonly versiones: readonly VersionDocumento[];   // metadatos, nunca los bytes del documento
}
export interface DetallePedido { readonly contenido: ContenidoPedido; readonly adjuntos: readonly AdjuntoVisible[] }
export interface LecturaContenido { detalle(pedidoId: string): Promise<DetallePedido | undefined> }   // la da el Gestor; no autoriza
