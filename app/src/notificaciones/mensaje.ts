import type { EstadoGestor, NombreCampo } from '../contrato/index.ts';
import type { Notificacion } from './index.ts';

// Texto del aviso que recibe el solicitante. El solicitante no usa la aplicación: responde el mismo correo o chat,
// y el Intake lee esa respuesta en el hilo del pedido. Solo usa ID, estado y nombres de campo: nunca contenido.
// `titulo` y `mensaje`, no `asunto` ni `cuerpo`: esas claves son de contenido de un pedido (CLAVES_CONTENIDO).
export interface MensajeAviso { readonly titulo: string; readonly mensaje: string }

// Cada pedido de dato dice qué escribir. Las etiquetas «Contraparte:», «Propósito:», «Objeto del servicio:» y «Plazo:»
// son las que el Intake lee por línea; el tipo lo reconoce por las palabras de la respuesta.
export const PEDIDO_DE_DATO: Readonly<Record<NombreCampo, string>> = {
  tipo: 'Qué es: NDA, contrato con proveedor o revisión de documento.',
  contraparte: 'Contraparte:',
  proposito: 'Propósito:',
  objeto_servicio: 'Objeto del servicio:',
  plazo: 'Plazo:',
  documento_adjunto: 'El documento, adjunto.',
};

const ESTADO_TOMADO: Readonly<Record<EstadoGestor, string>> = {
  en_triage: 'en Triage',
  en_plantilla: 'en plantilla',
  en_redaccion: 'en redacción',
  en_revision_especializada: 'en revisión especializada',
  listo_para_entrega: 'listo para entregar',
  completado: 'completado',
};

// Lo que viaja adjunto en la respuesta de «completado»: la versión vigente del documento.
export interface Adjunto { readonly nombre: string; readonly bytes: number }

export function redactarAviso(n: Notificacion, adjunto?: Adjunto): MensajeAviso {
  if (n.motivo === 'faltan_datos') {
    const lista = n.faltan.map((f) => `- ${PEDIDO_DE_DATO[f]}`).join('\n');
    if (n.reiterado === true) {
      return {
        titulo: `${n.pedidoId}: todavía faltan datos`,
        mensaje: `Recibimos tu respuesta, pero para avanzar con ${n.pedidoId} todavía nos falta:\n${lista}\n\nRespondé este mensaje.\n\nLegales`,
      };
    }
    return {
      titulo: `${n.pedidoId}: faltan datos`,
      mensaje: `Para avanzar con ${n.pedidoId} nos falta:\n${lista}\n\nRespondé este mensaje.\n\nLegales`,
    };
  }
  if (n.motivo === 'duplicado') {
    return {
      titulo: `${n.pedidoId}: ya lo teníamos`,
      mensaje: `Ya teníamos este pedido como ${n.pedidoId}. Sumamos tu mensaje ahí: no hace falta mandarlo de nuevo. Para seguirlo, respondé en ese hilo o mencioná ${n.pedidoId}.\n\nLegales`,
    };
  }
  if (n.motivo === 'tomado') {
    return {
      titulo: `${n.pedidoId}: en curso`,
      mensaje: `${n.pedidoId} está ${ESTADO_TOMADO[n.estado]}.\n\nLegales`,
    };
  }
  return {
    titulo: `${n.pedidoId}: listo`,
    mensaje: adjunto === undefined ? `${n.pedidoId} está completo.\n\nLegales` : `${n.pedidoId} está completo. Va adjunto ${adjunto.nombre}.\n\nLegales`,
  };
}
