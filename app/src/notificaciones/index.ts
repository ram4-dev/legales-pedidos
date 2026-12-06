import type { Cursor, EstadoGestor, NombreCampo } from '../contrato/index.ts';
import { claveDeHecho, compararHechos, leerNuevos, unaALaVez } from '../lectura/index.ts';
import type { Cursores, Fuentes, ResultadoSync } from '../lectura/index.ts';

export type Notificacion = Readonly<{ hechoId: Cursor; pedidoId: string; para: string; en: string }> & (
  | { readonly motivo: 'faltan_datos'; readonly estado: 'incompleto'; readonly faltan: readonly NombreCampo[] }
  | { readonly motivo: 'tomado'; readonly estado: EstadoGestor }
  | { readonly motivo: 'completado'; readonly estado: 'completado' });

export type ResultadoNotificaciones = ResultadoSync & { readonly sinDestinatario?: number };

export interface Notificaciones {
  sincronizar(): Promise<ResultadoNotificaciones>;
  bandeja(): readonly Notificacion[];
}

interface Alta { readonly para: string; readonly ms: number }

function porPara(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function crearNotificaciones(fuentes: Fuentes<'intake' | 'gestor'>): Notificaciones {
  let cursores: Cursores<'intake' | 'gestor'> = { intake: null, gestor: null };
  const vistas = new Set<string>();
  const altas = new Map<string, Alta[]>();
  const notificaciones: Notificacion[] = [];

  function agregarAlta(pedidoId: string, para: string, en: string): void {
    const lista = altas.get(pedidoId) ?? [];
    if (!lista.some((a) => a.para === para)) lista.push({ para, ms: Date.parse(en) });
    altas.set(pedidoId, lista);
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
      const ms = Date.parse(h.en);
      const destinatarios = (altas.get(h.pedidoId) ?? []).filter((a) => a.ms <= ms);
      if (destinatarios.length === 0) sinDestinatario += 1;
      for (const a of destinatarios) {
        const base = { hechoId: h.id, pedidoId: h.pedidoId, para: a.para, en: h.en } as const;
        notificaciones.push(Object.freeze(
          h.accion === 'tomado'
            ? { ...base, motivo: 'tomado', estado: h.a } as const
            : { ...base, motivo: 'completado', estado: 'completado' } as const,
        ));
      }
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
