import type { Cursor, EstadoGestor, Actor, Hecho, HechoGestor, HechoIntake, HechoPermisos, Origen, UsuarioId } from '../contrato/index.ts';
import { compararHechos, claveDeHecho, leerNuevos, unaALaVez } from '../lectura/index.ts';
import type { Cursores, Fuentes, ResultadoSync } from '../lectura/index.ts';

export type Quien =
  | { readonly clase: 'usuario'; readonly id: UsuarioId }
  | { readonly clase: 'modulo'; readonly modulo: 'intake' | 'gestor' | 'triage' }
  | { readonly clase: 'sin_identificar' };
type BaseEntrada = { readonly id: Cursor; readonly en: string; readonly quien: Quien };
export type EntradaAuditoria = BaseEntrada & (
  | { readonly origen: 'gestor'; readonly pedidoId: string; readonly accion: HechoGestor['accion']; readonly de: EstadoGestor | null; readonly a: EstadoGestor }
  | { readonly origen: 'intake'; readonly pedidoId: string; readonly accion: HechoIntake['accion'] }
  | { readonly origen: 'permisos'; readonly pedidoId: string; readonly accion: 'acceso_permitido' | 'acceso_denegado' }
  | { readonly origen: 'permisos'; readonly accion: 'listado'; readonly cantidad: number; readonly pedidoId?: never });

export interface Auditoria {
  sincronizar(): Promise<ResultadoSync>;
  entradas(filtro?: { readonly pedidoId?: string }): readonly EntradaAuditoria[];
}

function quienDe(actor: Actor): Quien {
  return Object.freeze(actor.clase === 'usuario'
    ? { clase: 'usuario', id: actor.id } as const
    : { clase: 'modulo', modulo: actor.modulo } as const);
}

// Campo por campo: nunca se copia el hecho entero.
function aEntrada(h: Hecho): EntradaAuditoria {
  switch (h.origen) {
    case 'gestor':
      return Object.freeze({ id: h.id, origen: 'gestor', en: h.en, pedidoId: h.pedidoId, quien: quienDe(h.actor), accion: h.accion, de: h.de, a: h.a } as const);
    case 'intake':
      return Object.freeze({ id: h.id, origen: 'intake', en: h.en, pedidoId: h.pedidoId, quien: Object.freeze({ clase: 'modulo', modulo: 'intake' } as const), accion: h.accion } as const);
    case 'permisos': {
      const quien = Object.freeze(h.usuario === null ? { clase: 'sin_identificar' } as const : { clase: 'usuario', id: h.usuario } as const);
      if (h.accion === 'listado') return Object.freeze({ id: h.id, origen: 'permisos', en: h.en, quien, accion: 'listado', cantidad: h.cantidad } as const);
      return Object.freeze({ id: h.id, origen: 'permisos', en: h.en, pedidoId: h.pedidoId, quien, accion: h.accion } as const);
    }
  }
}

export function crearAuditoria(fuentes: Fuentes<Origen>): Auditoria {
  let cursores: Cursores<Origen> = { intake: null, gestor: null, permisos: null };
  const vistas = new Set<string>();
  const entradas: EntradaAuditoria[] = [];

  const sincronizar = unaALaVez(async (): Promise<ResultadoSync> => {
    const l = await leerNuevos(fuentes, ['intake', 'gestor', 'permisos'], cursores);
    if (l.clase !== 'ok') return l;
    let nuevos = 0;
    const hechos: readonly Hecho[] = [...l.hechos.intake, ...l.hechos.gestor, ...l.hechos.permisos];
    for (const h of hechos) {
      const clave = claveDeHecho(h);
      if (vistas.has(clave)) continue;
      vistas.add(clave);
      nuevos += 1;
      entradas.push(aEntrada(h));
    }
    cursores = l.cursores;
    entradas.sort(compararHechos);
    return { clase: 'ok', nuevos };
  });

  return Object.freeze({
    sincronizar,
    entradas: (filtro?: { readonly pedidoId?: string }): readonly EntradaAuditoria[] => {
      const pedidoId = filtro?.pedidoId;
      return Object.freeze(pedidoId === undefined ? [...entradas] : entradas.filter((e) => e.pedidoId === pedidoId));
    },
  });
}
