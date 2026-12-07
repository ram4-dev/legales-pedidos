import type { EstadoGestor, NombreCampo } from '../contrato/index.ts';
import type { Notificacion } from './index.ts';

// Texto del aviso que recibe el solicitante. El solicitante no usa la aplicación: responde el mismo correo o chat,
// y el Intake lee esa respuesta en el hilo del pedido. Solo usa ID, estado y nombres de campo: nunca contenido.
// `titulo` y `mensaje`, no `asunto` ni `cuerpo`: esas claves son de contenido de un pedido (CLAVES_CONTENIDO).
export interface MensajeAviso { readonly titulo: string; readonly mensaje: string }

// Cada pedido de dato dice qué escribir. Las etiquetas «Contraparte:», «Propósito:», «Objeto del servicio:» y «Plazo:»
// son las que el Intake lee por línea; el tipo lo reconoce por las palabras de la respuesta.
export const PEDIDO_DE_DATO: Readonly<Record<NombreCampo, string>> = {
  tipo: 'Qué necesitás: un NDA (acuerdo de confidencialidad), un contrato con un proveedor o la revisión de un documento que te mandaron.',
  contraparte: 'Contraparte: la empresa o persona con quien se firma.',
  proposito: 'Propósito: para qué se necesita.',
  objeto_servicio: 'Objeto del servicio: qué servicio o suministro se contrata.',
  plazo: 'Plazo: cuánto dura, por ejemplo 12 meses.',
  documento_adjunto: 'El documento a revisar, adjunto a tu respuesta.',
};

const ESTADO_TOMADO: Readonly<Record<EstadoGestor, string>> = {
  en_triage: 'en Triage',
  en_plantilla: 'con la plantilla estándar',
  en_redaccion: 'en redacción',
  en_revision_especializada: 'en revisión especializada',
  listo_para_entrega: 'listo para entregar',
  completado: 'completado',
};

export function redactarAviso(n: Notificacion): MensajeAviso {
  if (n.motivo === 'faltan_datos') {
    const lista = n.faltan.map((f) => `- ${PEDIDO_DE_DATO[f]}`).join('\n');
    return {
      titulo: `${n.pedidoId}: Legales necesita más datos`,
      mensaje: `Hola. Recibimos tu pedido ${n.pedidoId}. Para empezar a trabajarlo nos falta:\n${lista}\n\n`
        + 'Respondé este mensaje con esos datos, uno por línea (por ejemplo «Contraparte: Empresa Ejemplo SA»). '
        + `Se suman al mismo pedido, con el mismo ID.\n\nLegales`,
    };
  }
  if (n.motivo === 'tomado') {
    return {
      titulo: `${n.pedidoId}: Legales ya lo está trabajando`,
      mensaje: `Hola. Tu pedido ${n.pedidoId} ya lo tomó alguien de Legales y está ${ESTADO_TOMADO[n.estado]}. Te avisamos cuando esté listo.\n\nLegales`,
    };
  }
  return {
    titulo: `${n.pedidoId}: listo`,
    mensaje: `Hola. Tu pedido ${n.pedidoId} está completo. Si necesitás algo más, respondé este mensaje.\n\nLegales`,
  };
}
