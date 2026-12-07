import type { Cursor, EstadoGestor, NombreCampo } from '../contrato/index.ts';
import { claveDeHecho, compararHechos, leerNuevos, unaALaVez } from '../lectura/index.ts';
import type { Cursores, Fuentes, ResultadoSync } from '../lectura/index.ts';

export { PEDIDO_DE_DATO, redactarAviso } from './mensaje.ts';
export type { Adjunto, MensajeAviso } from './mensaje.ts';

export type Notificacion = Readonly<{ hechoId: Cursor; pedidoId: string; para: string; en: string }> & (
  // `reiterado`: el solicitante contestó el pedido de datos pero su respuesta no completó nada; se le vuelve a pedir.
  | { readonly motivo: 'faltan_datos'; readonly estado: 'incompleto'; readonly faltan: readonly NombreCampo[]; readonly reiterado?: true }
  | { readonly motivo: 'tomado'; readonly estado: EstadoGestor }
  | { readonly motivo: 'completado'; readonly estado: 'completado' }
  // El mensaje repetía un pedido que ya existía: el Intake lo sumó a ese pedido, y quien lo mandó tiene que saberlo.
  | { readonly motivo: 'duplicado'; readonly estado?: undefined });

export type ResultadoNotificaciones = ResultadoSync & { readonly sinDestinatario?: number };

export interface Notificaciones {
  sincronizar(): Promise<ResultadoNotificaciones>;
  bandeja(): readonly Notificacion[];
}

interface Alta { readonly para: string; ms: number }

// Lo mínimo de un `tomado`/`completado` ya visto: sirve para notificar después a un solicitante cuya alta llega más tarde.
type CambioVisto = Readonly<{ hechoId: Cursor; pedidoId: string; en: string; ms: number }> & (
  | { readonly motivo: 'tomado'; readonly estado: EstadoGestor }
  | { readonly motivo: 'completado'; readonly estado: 'completado' });

function porPara(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function crearNotificaciones(fuentes: Fuentes<'intake' | 'gestor'>): Notificaciones {
  let cursores: Cursores<'intake' | 'gestor'> = { intake: null, gestor: null };
  const vistas = new Set<string>();
  const altas = new Map<string, Alta[]>();
  const cambios = new Map<string, CambioVisto[]>();
  const emitidas = new Set<string>();   // `${hechoId}>${para}` de los tomado/completado ya notificados
  const notificaciones: Notificacion[] = [];

  function notificarCambio(c: CambioVisto, para: string): boolean {
    const clave = `${c.hechoId}>${para}`;
    if (emitidas.has(clave)) return false;
    emitidas.add(clave);
    const base = { hechoId: c.hechoId, pedidoId: c.pedidoId, para, en: c.en } as const;
    notificaciones.push(Object.freeze(
      c.motivo === 'tomado' ? { ...base, motivo: 'tomado', estado: c.estado } as const : { ...base, motivo: 'completado', estado: 'completado' } as const,
    ));
    return true;
  }

  function agregarAlta(pedidoId: string, para: string, en: string): void {
    const ms = Date.parse(en);
    const lista = altas.get(pedidoId) ?? [];
    const previa = lista.find((a) => a.para === para);
    if (previa === undefined) lista.push({ para, ms });
    else if (ms < previa.ms) previa.ms = ms;
    else return;
    altas.set(pedidoId, lista);
    // los cambios del Gestor ya vistos con `en` posterior o igual al alta le llegan ahora (los que ya recibió no se repiten)
    for (const c of cambios.get(pedidoId) ?? []) if (c.ms >= ms) notificarCambio(c, para);
  }

  const sincronizar = unaALaVez(async (): Promise<ResultadoNotificaciones> => {
    const l = await leerNuevos(fuentes, ['intake', 'gestor'], cursores);
    if (l.clase !== 'ok') return l;
    let nuevos = 0;
    let sinDestinatario = 0;

    for (const h of l.hechos.intake) {
      const clave = claveDeHecho(h);
      if (vistas.has(clave)) continue;
      vistas.add(clave);
      nuevos += 1;
      if (h.accion === 'pedido_creado' || h.accion === 'solicitante_agregado') {
        agregarAlta(h.pedidoId, h.solicitante, h.en);
      } else if (h.accion === 'mensaje_asociado' && h.motivo === 'duplicado') {
        notificaciones.push(Object.freeze({ hechoId: h.id, pedidoId: h.pedidoId, para: h.solicitante, en: h.en, motivo: 'duplicado' } as const));
      } else if (h.accion === 'pedido_incompleto') {
        const destinatarios = altas.get(h.pedidoId) ?? [];
        if (destinatarios.length === 0) sinDestinatario += 1;
        for (const a of destinatarios) {
          notificaciones.push(Object.freeze({
            hechoId: h.id, pedidoId: h.pedidoId, para: a.para, en: h.en,
            motivo: 'faltan_datos', estado: 'incompleto', faltan: Object.freeze([...h.faltan]),
          } as const));
        }
      }
    }

    for (const h of l.hechos.gestor) {
      const clave = claveDeHecho(h);
      if (vistas.has(clave)) continue;
      vistas.add(clave);
      nuevos += 1;
      if (h.accion !== 'tomado' && h.accion !== 'completado') continue;
      const base = { hechoId: h.id, pedidoId: h.pedidoId, en: h.en, ms: Date.parse(h.en) } as const;
      const c: CambioVisto = h.accion === 'tomado' ? { ...base, motivo: 'tomado', estado: h.a } : { ...base, motivo: 'completado', estado: 'completado' };
      const lista = cambios.get(h.pedidoId) ?? [];
      lista.push(c);
      cambios.set(h.pedidoId, lista);
      const destinatarios = (altas.get(h.pedidoId) ?? []).filter((a) => a.ms <= c.ms);
      if (destinatarios.length === 0) sinDestinatario += 1;
      for (const a of destinatarios) notificarCambio(c, a.para);
    }

    cursores = l.cursores;
    notificaciones.sort((a, b) => compararHechos({ en: a.en, id: a.hechoId }, { en: b.en, id: b.hechoId }) || porPara(a.para, b.para));
    return sinDestinatario > 0 ? { clase: 'ok', nuevos, sinDestinatario } : { clase: 'ok', nuevos };
  });

  return Object.freeze({
    sincronizar,
    bandeja: (): readonly Notificacion[] => Object.freeze([...notificaciones]),
  });
}
