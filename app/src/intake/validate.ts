import type { Fields, FieldName, RequestType } from './types.ts';

// Minimum fields per type (Q2, an assumption to validate with Legal). Order matters.
export const MIN_FIELDS: Readonly<Record<RequestType, readonly FieldName[]>> = {
  nda: ['counterparty', 'purpose'],
  supplier: ['counterparty', 'purpose', 'service_scope', 'term'],
  document_review: ['counterparty', 'purpose', 'attached_document'],
  unknown: ['type'],
};

export function missingFields(type: RequestType, fields: Fields, attachmentCount: number): FieldName[] {
  const missing: FieldName[] = [];
  for (const name of MIN_FIELDS[type]) {
    if (name === 'type') {
      missing.push(name);
    } else if (name === 'attached_document') {
      if (attachmentCount === 0) missing.push(name);
    } else {
      const value = fields[name];
      if (value === undefined || value.trim() === '') missing.push(name);
    }
  }
  return missing;
}
