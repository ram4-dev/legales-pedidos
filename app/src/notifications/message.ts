import type { ManagerStatus, FieldName } from '../contract/index.ts';
import type { Notification } from './index.ts';

// Texto del aviso que recibe el solicitante. El solicitante no usa la aplicación: responde el mismo correo o chat,
// y el Intake lee esa respuesta en el hilo del pedido. Solo usa ID, estado y nombres de campo: nunca contenido.
// `titulo` y `mensaje`, no `asunto` ni `cuerpo`: esas claves son de contenido de un pedido (CLAVES_CONTENIDO).
export interface NoticeMessage { readonly title: string; readonly message: string }

// Cada pedido de dato dice qué escribir. Las etiquetas «Contraparte:», «Propósito:», «Objeto del servicio:» y «Plazo:»
// son las que el Intake lee por línea; el tipo lo reconoce por las palabras de la respuesta.
export const DATA_REQUEST: Readonly<Record<FieldName, string>> = {
  type: 'Qué es: NDA, contrato con proveedor o revisión de documento.',
  counterparty: 'Contraparte:',
  purpose: 'Propósito:',
  service_scope: 'Objeto del servicio:',
  term: 'Plazo:',
  attached_document: 'El documento, adjunto.',
};

const TAKEN_STATUS: Readonly<Record<ManagerStatus, string>> = {
  in_triage: 'en Triage',
  in_template: 'en plantilla',
  in_drafting: 'en redacción',
  in_specialized_review: 'en revisión especializada',
  ready_for_delivery: 'listo para entregar',
  completed: 'completed',
};

// Lo que viaja adjunto en la respuesta de «completado»: la versión vigente del documento.
export interface Attachment { readonly name: string; readonly bytes: number }

export function draftNotice(n: Notification, attachment?: Attachment): NoticeMessage {
  if (n.reason === 'missing_data') {
    const list = n.missing.map((f) => `- ${DATA_REQUEST[f]}`).join('\n');
    if (n.repeated === true) {
      return {
        title: `${n.requestId}: todavía faltan datos`,
        message: `Recibimos tu respuesta, pero para avanzar con ${n.requestId} todavía nos falta:\n${list}\n\nRespondé este mensaje.\n\nLegales`,
      };
    }
    return {
      title: `${n.requestId}: faltan datos`,
      message: `Para avanzar con ${n.requestId} nos falta:\n${list}\n\nRespondé este mensaje.\n\nLegales`,
    };
  }
  if (n.reason === 'duplicate') {
    return {
      title: `${n.requestId}: ya lo teníamos`,
      message: `Ya teníamos este pedido como ${n.requestId}. Sumamos tu mensaje ahí: no hace falta mandarlo de nuevo. Para seguirlo, respondé en ese hilo o mencioná ${n.requestId}.\n\nLegales`,
    };
  }
  if (n.reason === 'taken') {
    return {
      title: `${n.requestId}: en curso`,
      message: `${n.requestId} está ${TAKEN_STATUS[n.status]}.\n\nLegales`,
    };
  }
  return {
    title: `${n.requestId}: listo`,
    message: attachment === undefined ? `${n.requestId} está completo.\n\nLegales` : `${n.requestId} está completo. Va adjunto ${attachment.name}.\n\nLegales`,
  };
}
