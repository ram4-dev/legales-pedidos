import type { RequestSummary, FieldName } from '../../../contract/src/index.ts';
import type { DocumentVersion } from './documents.ts';

// What app reads to build the response for a request. The permissions API decides which fields each user sees.
export interface StatusRead { summary(requestId: string): Promise<RequestSummary | undefined> }   // provided by the Manager; used by app's request query

export type ContentField = Exclude<FieldName, 'attached_document' | 'type'>;   // counterparty | purpose | service_scope | term
export interface VisibleAttachment { readonly name: string; readonly mimeType: string; readonly bytes: number }   // bytes = size
export interface RequestContent {
  readonly fields: Readonly<Partial<Record<ContentField, string>>>;
  readonly versions: readonly DocumentVersion[];   // metadata, never the document bytes
}
export interface RequestDetail { readonly content: RequestContent; readonly attachments: readonly VisibleAttachment[] }
export interface ContentRead { detail(requestId: string): Promise<RequestDetail | undefined> }   // provided by the Manager; does not authorize
