import type { EventSource, PermissionsEvent } from '../../contract/src/index.ts';
import type { AccessLog } from './log.ts';

export interface Dependencies {
  readonly log: Pick<AccessLog, 'record'>;
  readonly notify?: (line: string) => void;   // by default, a line on stderr. Only receives fixed texts
  readonly internal?: { readonly secret: string; readonly events: EventSource<PermissionsEvent> };   // without it, /internal/* gives 404
}
export const LOG_NOTICE = 'permissions-api: audit log failed';
export const notifyByDefault = (line: string): void => { process.stderr.write(`${line}\n`); };
