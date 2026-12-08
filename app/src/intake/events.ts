import type { IntakeEvent } from '../contract/index.ts';
import { cursor } from '../contract/index.ts';
import { CHANNELS, MERGE_REASONS, FIELD_NAMES, REQUEST_TYPES } from '../contract/index.ts';
import type { Channel, MergeReason, FieldName, KnownType, RequestType } from '../contract/index.ts';
import type { AuditEvent } from './types.ts';
import { BaseIncompatible } from './base.ts';

function isIn<T extends string>(list: readonly T[], v: unknown): v is T {
  return typeof v === 'string' && (list as readonly string[]).includes(v);
}

const REQUEST_ID = /^P-\d{4,}$/;
// Año como lo da toISOString(): 4 dígitos, o ±6 en años extendidos.
const ISO = /^(\d{4}|[+-]\d{6})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const isRequestId = (v: unknown): v is string => typeof v === 'string' && REQUEST_ID.test(v);
// La misma regla con que el Intake escribe el remitente (lectores de correo y directorio de chat): tiene «@», sin espacios en los bordes y en minúsculas.
const isEmail = (v: unknown): v is string => typeof v === 'string' && v.includes('@') && v === v.trim().toLowerCase();
const isInstant = (v: unknown): v is string => typeof v === 'string' && ISO.test(v) && !Number.isNaN(Date.parse(v));
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function isNames(v: unknown): v is FieldName[] {
  return Array.isArray(v) && v.every((x) => isIn(FIELD_NAMES, x));
}

// Arma el hecho campo por campo, sin spread: lo que no se nombra acá no sale del Intake.
// No copia idOrigen. Renombra detalle.campos a faltan o completados, con copia del array.
// Un evento con forma inesperada es un error de la base, y el mensaje no copia nada de la fila.
export function toEvent(position: number, e: AuditEvent, path: string): IntakeEvent {
  const unreadable = (): BaseIncompatible => new BaseIncompatible(`La base ${path} tiene un evento ilegible en eventos (orden ${position}).`);
  // Los datos vienen de JSON.parse: se verifican en ejecución, no se confía en los tipos.
  if (typeof e !== 'object' || e === null) throw unreadable();
  const loose = e as { at: unknown; requestId: unknown; action: unknown; detail: unknown };
  if (!isInstant(loose.at) || !isRequestId(loose.requestId)) throw unreadable();
  const d = (typeof loose.detail === 'object' && loose.detail !== null ? loose.detail : {}) as Record<string, unknown>;
  const base = { id: cursor('intake', position), source: 'intake', at: loose.at, requestId: loose.requestId } as const;
  const channel = d['channel'];
  const type = d['type'];
  const reason = d['reason'];
  const confidence = d['confidence'];
  const requester = d['requester'];
  const candidate = d['candidate'];
  const fields = d['fields'];
  switch (loose.action) {
    case 'request_created':
      if (!isIn<Channel>(CHANNELS, channel) || !isIn<RequestType>(REQUEST_TYPES, type) || !isEmail(requester)) throw unreadable();
      return { ...base, action: 'request_created', channel, type, requester };
    case 'message_associated':
      if (!isIn<Channel>(CHANNELS, channel) || !isEmail(requester) || !isIn<MergeReason>(MERGE_REASONS, reason) || !isNumber(confidence)) throw unreadable();
      return { ...base, action: 'message_associated', channel, requester, reason, confidence };
    case 'requester_added':
      if (!isEmail(requester) || !isIn<MergeReason>(MERGE_REASONS, reason) || !isNumber(confidence)) throw unreadable();
      return { ...base, action: 'requester_added', requester, reason, confidence };
    case 'incomplete_request':
      if (!isNames(fields)) throw unreadable();
      return { ...base, action: 'incomplete_request', missing: [...fields] };
    case 'data_completed':
      if (!isIn<MergeReason>(MERGE_REASONS, reason) || !isNames(fields)) throw unreadable();
      return { ...base, action: 'data_completed', reason, completed: [...fields] };
    case 'referred_to_triage':
      if (!isIn<RequestType>(REQUEST_TYPES, type) || type === 'unknown') throw unreadable();
      return { ...base, action: 'referred_to_triage', type: type satisfies KnownType };
    case 'possible_duplicate':
      if (!isRequestId(candidate) || !isNumber(confidence)) throw unreadable();
      return { ...base, action: 'possible_duplicate', candidate, confidence };
    default:
      throw unreadable();
  }
}
