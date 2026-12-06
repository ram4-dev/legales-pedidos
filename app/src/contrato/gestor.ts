import { ESTADO_DE, RUTA_DE, esEstadoEnRuta, normalizarFaltantes } from './vocabulario.ts';
import type { EstadoEnRuta, EstadoGestor, Faltante, Ruta, TipoConocido } from './vocabulario.ts';
import { esDeLegales } from './usuarios.ts';
import type { PersonaLegales, Usuario, UsuarioId } from './usuarios.ts';
import type { Actor, CambioGestor, DatosHechoGestor, FuenteHechos, HechoGestor } from './hechos.ts';

export interface Aplicado { readonly requestId: string; readonly huella: string }
interface BasePedidoGestor { readonly id: string; readonly tipo: TipoConocido; readonly falta: readonly Faltante[]; readonly aplicados: readonly Aplicado[] }
export type PedidoGestor = BasePedidoGestor & (
  | { readonly estado: 'en_triage' }
  | { readonly estado: EstadoEnRuta; readonly responsable: UsuarioId | null }          // null = en la cola de su ruta
  | { readonly estado: 'listo_para_entrega' | 'completado'; readonly ruta: Ruta; readonly responsable: UsuarioId });

export type ComandoGestor =
  | { readonly tipo: 'ingresar'; readonly requestId: string; readonly pedidoId: string; readonly tipoPedido: TipoConocido }
  | { readonly tipo: 'asignar_ruta'; readonly requestId: string; readonly pedidoId: string; readonly ruta: Ruta }
  | { readonly tipo: 'tomar' | 'escalar' | 'marcar_listo' | 'completar'; readonly requestId: string; readonly pedidoId: string; readonly por: UsuarioId }
  | { readonly tipo: 'pedir_datos'; readonly requestId: string; readonly pedidoId: string; readonly por: UsuarioId; readonly faltan: readonly Faltante[] }
  | { readonly tipo: 'subir_version'; readonly requestId: string; readonly pedidoId: string; readonly por: UsuarioId; readonly sha256: string; readonly bytes: number };
export type TipoComando = ComandoGestor['tipo'];
export const TIPOS_COMANDO = [
  'ingresar', 'asignar_ruta', 'tomar', 'escalar', 'pedir_datos', 'subir_version', 'marcar_listo', 'completar',
] as const satisfies readonly TipoComando[];

// En qué estados vale cada comando. ingresar no está: solo crea.
export const ESTADOS_DONDE_VALE: Readonly<Record<Exclude<TipoComando, 'ingresar'>, readonly EstadoGestor[]>> = {
  asignar_ruta: ['en_triage'],
  tomar: ['en_plantilla', 'en_redaccion', 'en_revision_especializada'],
  escalar: ['en_plantilla'],
  pedir_datos: ['en_plantilla', 'en_redaccion', 'en_revision_especializada'],
  subir_version: ['en_plantilla', 'en_redaccion', 'en_revision_especializada'],
  marcar_listo: ['en_plantilla', 'en_redaccion', 'en_revision_especializada'],
  completar: ['listo_para_entrega'],
};

export type ErrorGestor =
  | { readonly error: 'pedido_inexistente' } | { readonly error: 'usuario_desconocido' } | { readonly error: 'no_es_de_legales' }
  | { readonly error: 'transicion_invalida'; readonly estado: EstadoGestor; readonly comando: TipoComando }
  | { readonly error: 'otra_tarea'; readonly tarea: Ruta; readonly ruta: Ruta }
  | { readonly error: 'ya_tomado'; readonly responsable: UsuarioId }
  | { readonly error: 'no_es_responsable' }
  | { readonly error: 'faltan_datos'; readonly falta: readonly Faltante[] }
  | { readonly error: 'request_id_reusado' }
  | { readonly error: 'sin_documento' };   // lo devuelve el Gestor (#21) cuando un subir_version no tiene documento
export type Decision =
  | { readonly clase: 'aplicado'; readonly pedido: PedidoGestor; readonly hecho: DatosHechoGestor }
  | { readonly clase: 'sin_cambio'; readonly motivo: 'repetido' | 'ya_estaba'; readonly pedido: PedidoGestor }
  | ({ readonly clase: 'error' } & ErrorGestor);
export interface Contexto { readonly ahora: string; usuario(id: UsuarioId): Usuario | undefined }

// JSON.stringify de una tupla fija por tipo, sin requestId.
export function huellaDe(c: ComandoGestor): string {
  switch (c.tipo) {
    case 'ingresar': return JSON.stringify([c.tipo, c.pedidoId, c.tipoPedido]);
    case 'asignar_ruta': return JSON.stringify([c.tipo, c.pedidoId, c.ruta]);
    case 'tomar':
    case 'escalar':
    case 'marcar_listo':
    case 'completar': return JSON.stringify([c.tipo, c.pedidoId, c.por]);
    case 'pedir_datos': return JSON.stringify([c.tipo, c.pedidoId, c.por, normalizarFaltantes(c.faltan)]);
    case 'subir_version': return JSON.stringify([c.tipo, c.pedidoId, c.por, c.sha256, c.bytes]);
  }
}

type EnRuta = Extract<PedidoGestor, { readonly estado: EstadoEnRuta }>;

const esEnRuta = (p: PedidoGestor): p is EnRuta => esEstadoEnRuta(p.estado);
const error = (e: ErrorGestor): Decision => ({ clase: 'error', ...e });

function hecho(c: ComandoGestor, ctx: Contexto, actor: Actor, de: EstadoGestor | null, a: EstadoGestor, cambio: CambioGestor): DatosHechoGestor {
  return { origen: 'gestor', en: ctx.ahora, pedidoId: c.pedidoId, requestId: c.requestId, actor, de, a, ...cambio };
}

// `actual`, si existe, tiene `actual.id === c.pedidoId` (lo garantiza quien llama). No muta nada ni lee el reloj.
export function decidir(actual: PedidoGestor | undefined, c: ComandoGestor, ctx: Contexto): Decision {
  const huella = huellaDe(c);
  // 1) requestId ya aplicado a este pedido
  const previo = actual?.aplicados.find((x) => x.requestId === c.requestId);
  if (actual !== undefined && previo !== undefined) {
    return previo.huella === huella ? { clase: 'sin_cambio', motivo: 'repetido', pedido: actual } : error({ error: 'request_id_reusado' });
  }
  const aplicados = (a: PedidoGestor): readonly Aplicado[] => [...a.aplicados, { requestId: c.requestId, huella }];
  const modulo = (m: 'gestor' | 'triage'): Actor => ({ clase: 'modulo', modulo: m });

  // 2) ingresar solo crea; el resto necesita un pedido
  if (c.tipo === 'ingresar') {
    if (actual !== undefined) return { clase: 'sin_cambio', motivo: 'ya_estaba', pedido: actual };
    const pedido: PedidoGestor = {
      id: c.pedidoId, tipo: c.tipoPedido, falta: [], aplicados: [{ requestId: c.requestId, huella }], estado: 'en_triage',
    };
    return { clase: 'aplicado', pedido, hecho: hecho(c, ctx, modulo('gestor'), null, 'en_triage', { accion: 'ingresado', tipo: c.tipoPedido }) };
  }
  if (actual === undefined) return error({ error: 'pedido_inexistente' });

  // 3) quién
  let persona: PersonaLegales | undefined;
  if (c.tipo !== 'asignar_ruta') {
    const usuario = ctx.usuario(c.por);
    if (usuario === undefined) return error({ error: 'usuario_desconocido' });
    if (!esDeLegales(usuario)) return error({ error: 'no_es_de_legales' });
    persona = usuario;
  }

  // 4) estado
  if (!ESTADOS_DONDE_VALE[c.tipo].includes(actual.estado)) {
    return error({ error: 'transicion_invalida', estado: actual.estado, comando: c.tipo });
  }

  if (c.tipo === 'asignar_ruta') {
    const estado = ESTADO_DE[c.ruta];
    const pedido: PedidoGestor = { id: actual.id, tipo: actual.tipo, falta: actual.falta, aplicados: aplicados(actual), estado, responsable: null };
    return { clase: 'aplicado', pedido, hecho: hecho(c, ctx, modulo('triage'), actual.estado, estado, { accion: 'ruta_asignada', ruta: c.ruta }) };
  }

  const actor: Actor = { clase: 'usuario', id: c.por };

  if (c.tipo === 'completar') {
    // vale solo en listo_para_entrega (chequeo 4); acá solo acota el tipo
    if (actual.estado !== 'listo_para_entrega') return error({ error: 'transicion_invalida', estado: actual.estado, comando: c.tipo });
    if (actual.responsable !== c.por) return error({ error: 'no_es_responsable' });
    const pedido: PedidoGestor = { ...actual, estado: 'completado', aplicados: aplicados(actual) };
    return { clase: 'aplicado', pedido, hecho: hecho(c, ctx, actor, 'listo_para_entrega', 'completado', { accion: 'completado' }) };
  }

  // el resto vale solo en una ruta (chequeo 4); acá solo acota el tipo
  if (!esEnRuta(actual)) return error({ error: 'transicion_invalida', estado: actual.estado, comando: c.tipo });
  const e = actual.estado;

  // 5) tarea y responsable
  if (c.tipo === 'tomar') {
    if (persona !== undefined && persona.tarea !== RUTA_DE[e]) return error({ error: 'otra_tarea', tarea: persona.tarea, ruta: RUTA_DE[e] });
    if (actual.responsable === c.por) return { clase: 'sin_cambio', motivo: 'ya_estaba', pedido: actual };
    if (actual.responsable !== null) return error({ error: 'ya_tomado', responsable: actual.responsable });
    return {
      clase: 'aplicado', pedido: { ...actual, responsable: c.por, aplicados: aplicados(actual) },
      hecho: hecho(c, ctx, actor, e, e, { accion: 'tomado' }),
    };
  }
  if (actual.responsable !== c.por) return error({ error: 'no_es_responsable' });

  // 6) qué falta, y 7) aplicar
  switch (c.tipo) {
    case 'escalar': {
      const pedido: PedidoGestor = {
        id: actual.id, tipo: actual.tipo, falta: actual.falta, aplicados: aplicados(actual), estado: 'en_revision_especializada', responsable: null,
      };
      return { clase: 'aplicado', pedido, hecho: hecho(c, ctx, actor, e, 'en_revision_especializada', { accion: 'escalado' }) };
    }
    case 'pedir_datos': {
      const faltan = normalizarFaltantes(c.faltan);
      if (faltan.length === actual.falta.length && faltan.every((x, i) => x === actual.falta[i])) {
        return { clase: 'sin_cambio', motivo: 'ya_estaba', pedido: actual };
      }
      return {
        clase: 'aplicado', pedido: { ...actual, falta: faltan, aplicados: aplicados(actual) },
        hecho: hecho(c, ctx, actor, e, e, { accion: 'datos_pedidos', faltan }),
      };
    }
    case 'subir_version':
      return {
        clase: 'aplicado', pedido: { ...actual, aplicados: aplicados(actual) },
        hecho: hecho(c, ctx, actor, e, e, { accion: 'version_subida' }),
      };
    case 'marcar_listo': {
      if (actual.falta.length > 0) return error({ error: 'faltan_datos', falta: actual.falta });
      const pedido: PedidoGestor = {
        id: actual.id, tipo: actual.tipo, falta: actual.falta, aplicados: aplicados(actual),
        estado: 'listo_para_entrega', ruta: RUTA_DE[e], responsable: c.por,
      };
      return { clase: 'aplicado', pedido, hecho: hecho(c, ctx, actor, e, 'listo_para_entrega', { accion: 'listo' }) };
    }
  }
}

export interface Gestor extends FuenteHechos<HechoGestor> {   // lo implementa #21
  ejecutar(c: ComandoGestor): Promise<Decision>;
  cola(ruta: Ruta): Promise<readonly PedidoGestor[]>;          // en esa ruta y sin responsable, por orden de ingreso
}
