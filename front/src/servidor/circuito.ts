import { crearGestorEnMemoria, crearRepositorioEnMemoria } from '../../../app/src/gestor/memoria.ts';
import { crearAuditoria } from '../../../app/src/auditoria/index.ts';
import type { EntradaAuditoria } from '../../../app/src/auditoria/index.ts';
import { crearMetricas } from '../../../app/src/metricas/index.ts';
import type { Indicadores } from '../../../app/src/metricas/index.ts';
import { crearNotificaciones } from '../../../app/src/notificaciones/index.ts';
import type { Notificacion } from '../../../app/src/notificaciones/index.ts';
import type { ResultadoSync } from '../../../app/src/lectura/index.ts';
import { comandosDeTriage } from '../../../app/src/triage/triage.ts';
import { RUTAS, camposVisibles, esAdmin, esDeLegales, rolSobre } from '../../../app/src/contrato/index.ts';
import type { Cursor, ErrorGestor, EstadoPedido, Faltante, Ruta, TipoConocido, TipoPedido, Usuario, UsuarioId } from '../../../app/src/contrato/index.ts';
import type { Dependencias } from '../../../api-permisos/src/consulta.ts';
import { RegistroAccesos } from '../../../api-permisos/src/registro.ts';
import { createHash } from 'node:crypto';
import { abrirStore } from '../../../intake/src/store.ts';
import type { MensajeEntrante } from '../../../intake/src/tipos.ts';
import { leerArchivoDemo, leerTodaLaDemo, listarDemo } from './demo.ts';
import { detalleDe, fichaDe } from './ficha.ts';
import { crearReloj } from './reloj.ts';

export type CanalSimulado = 'correo' | 'chat';
export interface MensajeSimulado { readonly canal: CanalSimulado; readonly asunto?: string; readonly cuerpo: string; readonly respondeA?: string }
export type ResultadoEnvio =
  | { readonly clase: 'procesado'; readonly pedidoId: string; readonly mensaje: string }
  | { readonly clase: 'no_encontrado' }
  | { readonly clase: 'error'; readonly error: 'cuerpo_vacio' };
// Datos que el solicitante completa desde la pantalla: viajan como una respuesta en el hilo y los lee el Intake.
export type CampoCompletable = 'tipo' | 'contraparte' | 'proposito' | 'objeto_servicio' | 'plazo';
export const CAMPOS_COMPLETABLES: readonly CampoCompletable[] = ['tipo', 'contraparte', 'proposito', 'objeto_servicio', 'plazo'];
export const TIPOS_ELEGIBLES: readonly TipoConocido[] = ['nda', 'proveedor', 'revision_documento'];
export const TOPE_CAMPO = 200;
export type ResultadoCompletar =
  | { readonly clase: 'procesado'; readonly pedidoId: string; readonly mensaje: string; readonly falta: readonly Faltante[] }
  | { readonly clase: 'no_encontrado' }
  | { readonly clase: 'error'; readonly error: 'sin_datos' | 'transicion_invalida' };
const ETIQUETA_CAMPO: Readonly<Record<Exclude<CampoCompletable, 'tipo'>, string>> = {
  contraparte: 'Contraparte', proposito: 'Propósito', objeto_servicio: 'Objeto del servicio', plazo: 'Plazo',
};
const TEXTO_TIPO: Readonly<Record<TipoConocido, string>> = { nda: 'NDA', proveedor: 'contrato con proveedor', revision_documento: 'revisión de documento' };

export interface Enviado { readonly mensaje: string; readonly canal: CanalSimulado; readonly pedidoId: string; readonly en: string }

export interface ArchivoDemo { readonly archivo: string; readonly canal: CanalSimulado }
export type ResultadoDemo =
  | { readonly clase: 'ok'; readonly procesados: number; readonly repetidos: number; readonly errores: number }
  | { readonly clase: 'no_encontrado' };

export type AccionLegales = 'tomar' | 'escalar' | 'marcar_listo' | 'completar';
export interface PedidoAccion { readonly requestId: string; readonly tipo: AccionLegales; readonly pedidoId: string }
export interface PedidoVersion { readonly requestId: string; readonly pedidoId: string; readonly contenido: Uint8Array }
export type ResultadoAccion =
  | { readonly clase: 'aplicado'; readonly version?: number }
  | { readonly clase: 'sin_cambio' }
  | ({ readonly clase: 'error' } & ErrorGestor)
  | { readonly clase: 'error'; readonly error: 'contenido_vacio' | 'muy_grande' | 'request_id_reusado' }
  | { readonly clase: 'no_encontrado' };
export interface FilaPedido {
  readonly id: string; readonly tipo: TipoPedido;
  readonly estado?: EstadoPedido; readonly responsable?: UsuarioId | null; readonly falta?: readonly Faltante[];   // según camposVisibles, nunca contenido
}
export interface Tablero { readonly incompletos: readonly FilaPedido[]; readonly colas: Readonly<Record<Ruta, readonly FilaPedido[]>>; readonly mios: readonly FilaPedido[] }
export const TOPE_VERSION = 1024 * 1024;   // bytes decodificados

export interface Circuito {
  readonly permisos: Dependencias;
  recibir(por: Usuario, m: MensajeSimulado): Promise<ResultadoEnvio>;
  completar(por: Usuario, pedidoId: string, campos: Readonly<Partial<Record<CampoCompletable, string>>>): Promise<ResultadoCompletar>;
  enviados(por: Usuario): Promise<readonly Enviado[]>;
  archivosDemo(): Promise<readonly ArchivoDemo[]>;
  cargarDemo(archivo?: string): Promise<ResultadoDemo>;
  misPedidos(u: Usuario): Promise<readonly string[]>;
  accion(por: Usuario, p: PedidoAccion): Promise<ResultadoAccion>;
  subirVersion(por: Usuario, p: PedidoVersion): Promise<ResultadoAccion>;
  tablero(u: Usuario): Promise<Tablero | undefined>;
  notificaciones(u: Usuario): Promise<readonly Notificacion[]>;
  auditoria(u: Usuario, pedidoId?: string): Promise<readonly EntradaAuditoria[] | undefined>;
  metricas(u: Usuario): Promise<Indicadores | undefined>;
}
export interface OpcionesCircuito { readonly reloj?: () => string; readonly bandejaDemo: string; readonly avisar?: (linea: string) => void }

interface Registrado { readonly idOrigen: string; readonly remitente: string; readonly canal: CanalSimulado; readonly pedidoId: string; readonly en: string }

export function crearCircuito(o: OpcionesCircuito): Circuito {
  const reloj = o.reloj ?? crearReloj();
  const store = abrirStore(':memory:');
  const gestor = crearGestorEnMemoria({ ahora: reloj });
  const repo = crearRepositorioEnMemoria({ ahora: reloj });
  const registro = new RegistroAccesos(reloj);
  const fuentes = { intake: store, gestor, permisos: registro };
  const avisosDeLegales = crearNotificaciones({ intake: store, gestor });
  const auditoria = crearAuditoria(fuentes);
  const indicadores = crearMetricas(fuentes);
  const sincronizado = (r: ResultadoSync): void => { if (r.clase !== 'ok') throw new Error('cursor_invalido'); };
  const mensajes = new Map<string, Registrado>();
  let contador = 0;
  let cursorIntake: Cursor | null = null;

  // Una cadena de promesas: cada operación corre después de la anterior; un rechazo no corta la cadena.
  let cola: Promise<unknown> = Promise.resolve();
  function enSerie<T>(f: () => Promise<T>): Promise<T> {
    const r = cola.then(f);
    cola = r.catch(() => undefined);
    return r;
  }

  async function bombear(): Promise<void> {
    const l = await store.leerDesde(cursorIntake);
    if (l.clase !== 'ok') throw new Error('cursor_invalido');
    for (const h of l.hechos) {
      for (const c of comandosDeTriage(h)) await gestor.ejecutar(c);
    }
    cursorIntake = l.cursor;
  }

  async function fichaPorId(id: string): Promise<ReturnType<typeof fichaDe> | undefined> {
    const i = store.leerResultado().pedidos.find((p) => p.id === id);
    return i === undefined ? undefined : fichaDe(i, await gestor.pedido(id));
  }

  const permisos: Dependencias = {
    lectura: { ficha: (id) => enSerie(() => fichaPorId(id)) },
    contenido: {
      detalle: (id) => enSerie(async () => {
        const i = store.leerResultado().pedidos.find((p) => p.id === id);
        return i === undefined ? undefined : detalleDe(i, await repo.historial(id));
      }),
    },
    registro,
    ...(o.avisar === undefined ? {} : { avisar: o.avisar }),
  };

  // Entra un mensaje del simulador al Intake real y lo registra como enviado por `por`.
  async function ingresar(por: Usuario, m: MensajeSimulado, hilo: string[]): Promise<{ pedidoId: string; mensaje: string }> {
    const n = ++contador;
    const idOrigen = m.canal === 'correo' ? `sim-${n}@empresa.test` : `chat:sim-${n}`;
    const en = reloj();
    const entrante: MensajeEntrante = {
      canal: m.canal, idOrigen, hiloOrigen: hilo, remitente: por.email.toLowerCase(), recibidoEn: en,
      ...(m.canal === 'correo' && m.asunto !== undefined && m.asunto.trim() !== '' ? { asunto: m.asunto } : {}),
      cuerpo: m.cuerpo, adjuntos: [],
    };
    const r = store.procesarNuevos({ mensajes: [entrante] })[0];
    if (r === undefined || r.clase !== 'procesado') throw new Error('mensaje_no_procesado');
    await bombear();
    const mensaje = `m-${mensajes.size + 1}`;
    mensajes.set(mensaje, { idOrigen, remitente: entrante.remitente, canal: m.canal, pedidoId: r.pedidoId, en });
    return { pedidoId: r.pedidoId, mensaje };
  }

  return {
    permisos,
    recibir: (por, m) => enSerie(async (): Promise<ResultadoEnvio> => {
      if (por.rol === 'admin') return { clase: 'no_encontrado' };
      if (m.cuerpo.trim() === '') return { clase: 'error', error: 'cuerpo_vacio' };
      let hilo: string[] = [];
      if (m.respondeA !== undefined) {
        const previo = mensajes.get(m.respondeA);
        if (previo === undefined || previo.remitente !== por.email.toLowerCase()) return { clase: 'no_encontrado' };
        hilo = [previo.idOrigen];
      }
      return { clase: 'procesado', ...(await ingresar(por, m, hilo)) };
    }),
    // Solo el solicitante de un pedido incompleto; cada dato va en su línea «Etiqueta: valor», que el Intake ya sabe leer.
    completar: (por, pedidoId, campos) => enSerie(async (): Promise<ResultadoCompletar> => {
      if (por.rol === 'admin') return { clase: 'no_encontrado' };
      const i = store.leerResultado().pedidos.find((p) => p.id === pedidoId);
      if (i === undefined || rolSobre(por, fichaDe(i, await gestor.pedido(pedidoId))) !== 'solicitante') return { clase: 'no_encontrado' };
      if (i.estado !== 'incompleto') return { clase: 'error', error: 'transicion_invalida' };
      const faltan = new Set<string>(i.faltantes);
      const lineas: string[] = [];
      for (const campo of CAMPOS_COMPLETABLES) {
        const valor = campos[campo]?.replace(/\s+/gu, ' ').trim();
        if (valor === undefined || valor === '' || !faltan.has(campo)) continue;
        if (campo === 'tipo') lineas.push(`Tipo de pedido: ${TEXTO_TIPO[valor as TipoConocido]}`);
        else lineas.push(`${ETIQUETA_CAMPO[campo]}: ${valor}`);
      }
      if (lineas.length === 0) return { clase: 'error', error: 'sin_datos' };
      const ultimo = i.mensajes[i.mensajes.length - 1];
      if (ultimo === undefined) return { clase: 'no_encontrado' };
      const canal: CanalSimulado = ultimo.startsWith('chat:') ? 'chat' : 'correo';
      const r = await ingresar(por, { canal, cuerpo: lineas.join('\n') }, [ultimo]);
      const despues = store.leerResultado().pedidos.find((p) => p.id === r.pedidoId);
      const falta = despues === undefined ? [] : fichaDe(despues, await gestor.pedido(r.pedidoId)).falta;
      return { clase: 'procesado', pedidoId: r.pedidoId, mensaje: r.mensaje, falta };
    }),
    enviados: (por) => enSerie(async () =>
      [...mensajes].filter(([, r]) => r.remitente === por.email.toLowerCase())
        .map(([mensaje, r]): Enviado => ({ mensaje, canal: r.canal, pedidoId: r.pedidoId, en: r.en }))),
    accion: (por, p) => enSerie(async (): Promise<ResultadoAccion> => {
      if (!esDeLegales(por)) return { clase: 'no_encontrado' };
      const d = await gestor.ejecutar({ requestId: p.requestId, pedidoId: p.pedidoId, tipo: p.tipo, por: por.id });
      if (d.clase === 'aplicado') return { clase: 'aplicado' };
      if (d.clase === 'sin_cambio') return { clase: 'sin_cambio' };
      const { clase: _, ...detalle } = d;
      return { clase: 'error', ...detalle };
    }),
    subirVersion: (por, p) => enSerie(async (): Promise<ResultadoAccion> => {
      if (!esDeLegales(por)) return { clase: 'no_encontrado' };
      if (p.contenido.length === 0) return { clase: 'error', error: 'contenido_vacio' };
      if (p.contenido.length > TOPE_VERSION) return { clase: 'error', error: 'muy_grande' };
      const d = await gestor.ejecutar({
        tipo: 'subir_version', requestId: p.requestId, pedidoId: p.pedidoId, por: por.id,
        sha256: createHash('sha256').update(p.contenido).digest('hex'), bytes: p.contenido.length,
      });
      if (d.clase === 'sin_cambio') return { clase: 'sin_cambio' };
      if (d.clase === 'error') { const { clase: _, ...detalle } = d; return { clase: 'error', ...detalle }; }
      const r = await repo.subirVersion({ requestId: p.requestId, pedidoId: p.pedidoId, por: por.id, contenido: p.contenido });
      if (r.clase === 'subida') return { clase: 'aplicado', version: r.version.version };
      if (r.clase === 'sin_cambio') return { clase: 'sin_cambio' };
      return { clase: 'error', error: r.error };
    }),
    tablero: (u) => enSerie(async (): Promise<Tablero | undefined> => {
      if (!esDeLegales(u)) return undefined;
      const intake = store.leerResultado().pedidos;
      const tipoDe = (id: string): TipoPedido => intake.find((i) => i.id === id)?.tipo ?? 'desconocido';
      const fila = (f: ReturnType<typeof fichaDe>, tipo: TipoPedido): FilaPedido => {
        const c = camposVisibles(u, f);
        return {
          id: f.id, tipo,
          ...(c.includes('estado') ? { estado: f.estado } : {}),
          ...(c.includes('responsable') ? { responsable: f.responsable } : {}),
          ...(c.includes('falta') ? { falta: f.falta } : {}),
        };
      };
      const delGestor = new Map((await gestor.pedidos()).map((g) => [g.id, g]));
      const filasDe = (gs: readonly (typeof delGestor extends Map<string, infer G> ? G : never)[]): FilaPedido[] =>
        gs.flatMap((g) => { const i = intake.find((x) => x.id === g.id); return i === undefined ? [] : [fila(fichaDe(i, g), i.tipo)]; });
      const colas = {} as Record<Ruta, FilaPedido[]>;
      for (const r of RUTAS) colas[r] = filasDe(await gestor.cola(r));
      return {
        incompletos: intake.filter((i) => i.estado === 'incompleto' && !delGestor.has(i.id)).map((i) => fila(fichaDe(i, undefined), tipoDe(i.id))),
        colas,
        mios: filasDe([...delGestor.values()].filter((g) => 'responsable' in g && g.responsable === u.id)),
      };
    }),
    notificaciones: (u) => enSerie(async () => {
      sincronizado(await avisosDeLegales.sincronizar());
      const email = u.email.toLowerCase();
      return esAdmin(u) ? avisosDeLegales.bandeja() : avisosDeLegales.bandeja().filter((n) => n.para === email);
    }),
    auditoria: (u, pedidoId) => enSerie(async () => {
      if (!esAdmin(u)) return undefined;
      sincronizado(await auditoria.sincronizar());
      return auditoria.entradas(pedidoId === undefined ? undefined : { pedidoId });
    }),
    metricas: (u) => enSerie(async () => {
      if (!esAdmin(u)) return undefined;
      sincronizado(await indicadores.sincronizar());
      return indicadores.calcular();
    }),
    archivosDemo: () => enSerie(() => listarDemo(o.bandejaDemo)),
    cargarDemo: (archivo) => enSerie(async (): Promise<ResultadoDemo> => {
      if (archivo !== undefined && !(await listarDemo(o.bandejaDemo)).some((a) => a.archivo === archivo)) return { clase: 'no_encontrado' };
      const { mensajes: entrantes, errores } = archivo === undefined ? await leerTodaLaDemo(o.bandejaDemo) : await leerArchivoDemo(o.bandejaDemo, archivo);
      const resultados = store.procesarNuevos({ mensajes: entrantes, errores });
      let procesados = 0;
      let repetidos = 0;
      for (const r of resultados) {
        if (r.clase === 'ya_procesado') { repetidos++; continue; }
        if (r.clase !== 'procesado') continue;
        procesados++;
        const m = entrantes.find((e) => e.idOrigen === r.idOrigen);
        if (m === undefined) continue;
        mensajes.set(`m-${mensajes.size + 1}`, { idOrigen: m.idOrigen, remitente: m.remitente, canal: m.canal, pedidoId: r.pedidoId, en: m.recibidoEn });
      }
      await bombear();
      return { clase: 'ok', procesados, repetidos, errores: errores.length };
    }),
    misPedidos: (u) => enSerie(async () => {
      const ids: string[] = [];
      for (const i of store.leerResultado().pedidos) {
        if (rolSobre(u, fichaDe(i, await gestor.pedido(i.id))) === 'solicitante') ids.push(i.id);
      }
      return ids.sort();
    }),
  };
}
