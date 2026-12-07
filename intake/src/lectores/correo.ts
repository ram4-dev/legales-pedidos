import PostalMime from 'postal-mime';
import type { Email } from 'postal-mime';
import type { Adjunto, MensajeEntrante, MotivoErrorLectura } from '../tipos.ts';
import { aAdjunto } from './adjunto.ts';

// El mensaje es solo el motivo: nunca lleva contenido del archivo (05 §6).
export class ErrorDeLectura extends Error {
  motivo: MotivoErrorLectura;

  constructor(motivo: MotivoErrorLectura) {
    super(motivo);
    this.name = 'ErrorDeLectura';
    this.motivo = motivo;
  }
}

// Separa por espacios o comas (el header puede traer varios IDs), quita <> y vacíos.
function tokensDeId(valor: string | undefined): string[] {
  return (valor ?? '')
    .split(/[\s,]+/)
    .map((t) => t.replace(/[<>]/g, ''))
    .filter((t) => t !== '');
}

function aBytes(contenido: ArrayBuffer | Uint8Array | string): Uint8Array {
  if (typeof contenido === 'string') return Uint8Array.from(Buffer.from(contenido));
  return new Uint8Array(contenido);
}

// Los bytes de cada adjunto, en el orden del correo. El Intake no los guarda (solo el hash);
// el simulador del front los usa para que quien toma el pedido pueda bajarlos.
export async function bytesDeAdjuntosDeCorreo(contenido: Uint8Array | string): Promise<Uint8Array[]> {
  return (await PostalMime.parse(contenido)).attachments.map((a) => aBytes(a.content));
}

export async function leerCorreo(archivo: string, contenido: Uint8Array | string): Promise<MensajeEntrante> {
  let email: Email;
  try {
    email = await PostalMime.parse(contenido);
  } catch {
    throw new ErrorDeLectura('eml_invalido');
  }

  const remitente = (email.from?.address ?? '').trim().toLowerCase();
  if (!remitente.includes('@')) throw new ErrorDeLectura('sin_remitente');

  const fecha = email.date === undefined ? new Date(Number.NaN) : new Date(email.date);
  if (Number.isNaN(fecha.getTime())) throw new ErrorDeLectura('sin_fecha');

  const idPropio = (email.messageId ?? '').replace(/[<>\s]/g, '');
  const hiloOrigen = [...new Set([...tokensDeId(email.inReplyTo), ...tokensDeId(email.references)])];
  const adjuntos: Adjunto[] = email.attachments.map((a) =>
    aAdjunto(a.filename ?? undefined, a.mimeType, aBytes(a.content)),
  );

  const asunto = (email.subject ?? '').trim();
  return {
    canal: 'correo',
    idOrigen: idPropio === '' ? `eml:${archivo}` : idPropio,
    hiloOrigen,
    remitente,
    recibidoEn: fecha.toISOString(),
    ...(asunto === '' ? {} : { asunto }),
    cuerpo: email.text ?? '',
    adjuntos,
  };
}
