import type { ManagerStatus, FieldName } from '../contract/index.ts';
import type { Notification } from './index.ts';

// Text of the notice the requester receives. The requester does not use the application: they reply to the same email or chat,
// and the Intake reads that reply in the request's thread. Uses only ID, status and field names: never content.
// `title` and `message`, not `subject` or `body`: those keys are request content (CONTENT_KEYS).
export interface NoticeMessage { readonly title: string; readonly message: string }

// Each data request says what to write. The labels «Contraparte:», «Propósito:», «Objeto del servicio:» and «Plazo:»
// are the ones the Intake reads line by line, so they stay in Spanish; it recognizes the type from the Spanish words of the reply.
export const DATA_REQUEST: Readonly<Record<FieldName, string>> = {
  type: 'Type: NDA, contrato con proveedor or revisión de documento.',
  counterparty: 'Contraparte:',
  purpose: 'Propósito:',
  service_scope: 'Objeto del servicio:',
  term: 'Plazo:',
  attached_document: 'The document, attached.',
};

const TAKEN_STATUS: Readonly<Record<ManagerStatus, string>> = {
  in_triage: 'in Triage',
  in_template: 'in template',
  in_drafting: 'in drafting',
  in_specialized_review: 'in specialized review',
  ready_for_delivery: 'ready for delivery',
  completed: 'completed',
};

// What travels attached to the «completed» reply: the current version of the document.
export interface Attachment { readonly name: string; readonly bytes: number }

export function draftNotice(n: Notification, attachment?: Attachment): NoticeMessage {
  if (n.reason === 'missing_data') {
    const list = n.missing.map((f) => `- ${DATA_REQUEST[f]}`).join('\n');
    if (n.repeated === true) {
      return {
        title: `${n.requestId}: data still missing`,
        message: `We got your reply, but to move forward with ${n.requestId} we still need:\n${list}\n\nReply to this message.\n\nLegal`,
      };
    }
    return {
      title: `${n.requestId}: missing data`,
      message: `To move forward with ${n.requestId} we need:\n${list}\n\nReply to this message.\n\nLegal`,
    };
  }
  if (n.reason === 'duplicate') {
    return {
      title: `${n.requestId}: we already had it`,
      message: `We already had this request as ${n.requestId}. We added your message to it: no need to send it again. To follow it, reply in that thread or mention ${n.requestId}.\n\nLegal`,
    };
  }
  if (n.reason === 'taken') {
    return {
      title: `${n.requestId}: in progress`,
      message: `${n.requestId} is ${TAKEN_STATUS[n.status]}.\n\nLegal`,
    };
  }
  return {
    title: `${n.requestId}: done`,
    message: attachment === undefined ? `${n.requestId} is complete.\n\nLegal` : `${n.requestId} is complete. ${attachment.name} is attached.\n\nLegal`,
  };
}
