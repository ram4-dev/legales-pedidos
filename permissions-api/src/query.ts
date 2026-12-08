import type { EventSource, PermissionsEvent } from '../../contract/src/index.ts';
import type { AccessLog } from './log.ts';

export interface Dependencies {
  readonly log: Pick<AccessLog, 'record'>;
  readonly notify?: (line: string) => void;   // por defecto, una línea en stderr. Solo recibe textos fijos
  readonly internal?: { readonly secret: string; readonly events: EventSource<PermissionsEvent> };   // sin él, /interno/* da 404
}
export const LOG_NOTICE = 'permissions-api: audit log failed';
export const notifyByDefault = (line: string): void => { process.stderr.write(`${line}\n`); };
