import type { Adjunto, Directorio, MensajeEntrante } from '../tipos.ts';
import { aAdjunto } from './adjunto.ts';
import { ErrorDeLectura } from './correo.ts';

type Objeto = Record<string, unknown>;

function esObjeto(valor: unknown): valor is Objeto {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function faltante(): ErrorDeLectura {
  return new ErrorDeLectura('campo_faltante');
}

function leerAdjunto(valor: unknown): Adjunto {
  if (!esObjeto(valor)) throw faltante();
  const { nombre, tipoMime, contenidoBase64 } = valor;
  if (typeof nombre !== 'string' || typeof contenidoBase64 !== 'string') throw faltante();
  if (tipoMime !== undefined && typeof tipoMime !== 'string') throw faltante();
  return aAdjunto(nombre, tipoMime, Uint8Array.from(Buffer.from(contenidoBase64, 'base64')));
}

export function leerChat(_archivo: string, json: string, directorio: Directorio): MensajeEntrante {
  let datos: unknown;
  try {
    datos = JSON.parse(json);
  } catch {
    throw new ErrorDeLectura('json_invalido');
  }
  if (!esObjeto(datos)) throw new ErrorDeLectura('json_invalido');

  const { id, autor, fecha, texto, hilo, adjuntos } = datos;
  if (typeof id !== 'string' || id === '') throw faltante();
  if (typeof autor !== 'string') throw faltante();
  if (typeof fecha !== 'string' || Number.isNaN(new Date(fecha).getTime())) throw faltante();
  if (typeof texto !== 'string') throw faltante();
  if (hilo !== undefined && hilo !== null && typeof hilo !== 'string') throw faltante();
  if (adjuntos !== undefined && !Array.isArray(adjuntos)) throw faltante();

  const lista = (adjuntos ?? []).map(leerAdjunto);

  // hasOwn: un autor como "constructor" no debe resolverse con propiedades heredadas.
  const remitente = Object.hasOwn(directorio, autor) ? directorio[autor] : undefined;
  if (remitente === undefined) throw new ErrorDeLectura('autor_desconocido');

  return {
    canal: 'chat',
    idOrigen: `chat:${id}`,
    hiloOrigen: hilo === undefined || hilo === null || hilo === '' ? [] : [`chat:${hilo}`],
    remitente: remitente.toLowerCase(),
    recibidoEn: new Date(fecha).toISOString(),
    cuerpo: texto,
    adjuntos: lista,
  };
}
