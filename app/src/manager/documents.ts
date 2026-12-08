import { createHash } from 'node:crypto';
import { internalLink } from '../contract/index.ts';
import type { DocumentRepository, DocumentVersion } from '../contract/index.ts';

const FIXED_NOW = '2026-12-01T09:00:00.000Z';
const FICTITIOUS_CONTENT = new TextEncoder().encode('Contenido ficticio del documento.');
const sha256Of = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

// Mock sin estado: no guarda nada; siempre hay una única versión 1.
export function createMockRepository(now: () => string = () => FIXED_NOW): DocumentRepository {
  const current = (requestId: string): DocumentVersion => ({
    requestId, version: 1, sha256: sha256Of(FICTITIOUS_CONTENT), bytes: FICTITIOUS_CONTENT.length,
    uploadedBy: 'carla', at: now(), link: internalLink(requestId, 1),
  });
  return {
    async uploadVersion({ requestId, by, content }) {
      if (content.length === 0) return { kind: 'error', error: 'empty_content' };
      const version: DocumentVersion = {
        requestId, version: 1, sha256: sha256Of(content), bytes: content.length,
        uploadedBy: by, at: now(), link: internalLink(requestId, 1),
      };
      return { kind: 'upload', version };
    },
    async current(id) { return current(id); },
    async history(id) { return [current(id)]; },
    async content(_id, version) { return version === 1 ? FICTITIOUS_CONTENT.slice() : undefined; },
  };
}
