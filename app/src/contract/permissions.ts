import type { RequestSummary, FieldName } from '../../../contract/src/index.ts';
import type { DocumentVersion } from './documents.ts';

// Lo que app lee para armar la respuesta de un pedido. Qué campos ve cada uno lo decide la API de permisos.
export interface StatusRead { summary(requestId: string): Promise<RequestSummary | undefined> }   // la da el Gestor; la usa la consulta de un pedido en app

export type ContentField = Exclude<FieldName, 'attached_document' | 'type'>;   // contraparte | proposito | objeto_servicio | plazo
export interface VisibleAttachment { readonly name: string; readonly mimeType: string; readonly bytes: number }   // bytes = tamaño
export interface RequestContent {
  readonly fields: Readonly<Partial<Record<ContentField, string>>>;
  readonly versions: readonly DocumentVersion[];   // metadatos, nunca los bytes del documento
}
export interface RequestDetail { readonly content: RequestContent; readonly attachments: readonly VisibleAttachment[] }
export interface ContentRead { detail(requestId: string): Promise<RequestDetail | undefined> }   // la da el Gestor; no autoriza
