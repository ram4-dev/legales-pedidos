import type { UserId } from '../../../contract/src/index.ts';

export type InternalLink = `internal:documents/${string}/v${number}`;   // un https:// no compila
export function internalLink(requestId: string, version: number): InternalLink {
  return `internal:documents/${requestId}/v${version}`;
}

export interface DocumentVersion {
  readonly requestId: string; readonly version: number; readonly sha256: string; readonly bytes: number;
  readonly uploadedBy: UserId; readonly at: string; readonly link: InternalLink;
}
export type UploadResult =
  | { readonly kind: 'upload'; readonly version: DocumentVersion }
  | { readonly kind: 'no_change'; readonly reason: 'repeated'; readonly version: DocumentVersion }
  | { readonly kind: 'error'; readonly error: 'empty_content' | 'command_id_reused' };

export interface DocumentRepository {   // lo implementa #21 (ficticio, en memoria)
  uploadVersion(p: { readonly commandId: string; readonly requestId: string; readonly by: UserId; readonly content: Uint8Array }): Promise<UploadResult>;
  current(requestId: string): Promise<DocumentVersion | undefined>;          // una sola vigente: la última
  history(requestId: string): Promise<readonly DocumentVersion[]>;
  content(requestId: string, version: number): Promise<Uint8Array | undefined>;   // no autoriza: autoriza la API de permisos
}
