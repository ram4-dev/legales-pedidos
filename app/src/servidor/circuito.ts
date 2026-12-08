import { crearGestorEnMemoria, crearRepositorioEnMemoria } from '../gestor/memoria.ts';
import { crearRegistroMock } from '../gestor/consulta.ts';
import { crearAuditoria } from '../auditoria/index.ts';
import type { EntradaAuditoria } from '../auditoria/index.ts';
import { crearMetricas } from '../metricas/index.ts';
import type { Indicadores } from '../metricas/index.ts';
import { crearNotificaciones, redactarAviso } from '../notificaciones/index.ts';
import type { Adjunto, MensajeAviso, Notificacion } from '../notificaciones/index.ts';
import type { ResultadoSync } from '../lectura/index.ts';
import { comandosDeTriage } from '../triage/triage.ts';
import { comandosDeDespacho } from '../despacho/despacho.ts';
import { esAdmin, esDeLegales } from '../contrato/index.ts';
import type {
  CampoVisible, Cursor, DecisorPermisos, ErrorGestor, EstadoPedido, Faltante, FichaEstado, FuenteHechos, HechoPermisos, TipoPedido, Usuario, UsuarioId,
} from '../contrato/index.ts';
import { createHash } from 'node:crypto';
import { abrirStore } from '../intake/store.ts';
import type { MensajeEntrante } from '../intake/tipos.ts';
import { aAdjunto } from '../intake/lectores/adjunto.ts';
import { bytesDeAdjuntos, leerArchivoDemo, leerTodaLaDemo, listarDemo } from './demo.ts';
import { nombresDeAdjuntos } from './ficha.ts';
import { crearReloj } from './reloj.ts';
import { crearEspejo } from './espejo-permisos.ts';
import type { Directorio } from './directorio.ts';
import { consultarEstado, consultarPedido } from './consulta.ts';
import type { DepsConsulta, EstadoVisible, PedidoVisible } from './consulta.ts';

export type CanalSimulado = 'correo' | 'chat';
export interface ArchivoSimulado { readonly nombre: string; readonly tipoMime: string; readonly contenido: Uint8Array }
export interface MensajeSimulado {
  readonly canal: CanalSimulado; readonly asunto?: string; readonly cuerpo: string; readonly respondeA?: string; readonly archivos?: readonly ArchivoSimulado[];
}
export type ResultadoEnvio =
  | { readonly clase: 'procesado'; readonly pedidoId: string; readonly mensaje: string }
  | { readonly clase: 'no_encontrado' }
  | { readonly clase: 'error'; readonly error: 'cuerpo_vacio' };
// `respondido` solo en faltan_datos: el solicitante ya contestó o el pedido ya no espera datos.
// `canal`: el hilo del solicitante donde sale la respuesta. `adjunto` solo en completado: la versión entregada.
export type AvisoConTexto = Notificacion & MensajeAviso & {
  readonly canal: CanalSimulado; readonly respondido?: boolean; readonly adjunto?: Adjunto & { readonly version: number };
};
export interface Entrega { readonly nombre: string; readonly contenido: Uint8Array }
const nombreEntrega = (pedidoId: string, version: number): string => `${pedidoId}-v${version}`;

export interface Enviado { readonly mensaje: string; readonly canal: CanalSimulado; readonly pedidoId: string; readonly en: string }

export interface ArchivoDemo { readonly archivo: string; readonly canal: CanalSimulado; readonly caso: string }
export interface Descarga { readonly nombre: string; readonly contenido: Uint8Array }
export type ResultadoDemo =
  | { readonly clase: 'ok'; readonly procesados: number; readonly repetidos: number; readonly errores: number }
  | { readonly clase: 'no_encontrado' };

// Sin `tomar`: la asignación la hace el despacho, no la persona de Legales.
export type AccionLegales = 'escalar' | 'marcar_listo' | 'completar';
export interface PedidoAccion { readonly requestId: string; readonly tipo: AccionLegales; readonly pedidoId: string }
export interface PedidoVersion { readonly requestId: string; readonly pedidoId: string; readonly contenido: Uint8Array }
export type ResultadoAccion =
  | { readonly clase: 'aplicado'; readonly version?: number }
  | { readonly clase: 'sin_cambio' }
  | ({ readonly clase: 'error' } & ErrorGestor)
  | { readonly clase: 'error'; readonly error: 'contenido_vacio' | 'muy_grande' | 'request_id_reusado' | 'sin_version' }
  | { readonly clase: 'no_encontrado' };
export interface FilaPedido {
  readonly id: string; readonly tipo: TipoPedido;
  readonly estado?: EstadoPedido; readonly responsable?: UsuarioId | null; readonly falta?: readonly Faltante[];   // según lo que decide la API de permisos, nunca contenido
}
// Sin colas: cada persona ve lo que tiene asignado y los pedidos que esperan datos.
export interface Tablero { readonly incompletos: readonly FilaPedido[]; readonly mios: readonly FilaPedido[] }
export const TOPE_VERSION = 1024 * 1024;   // bytes decodificados

export interface Circuito {
  estado(usuario: UsuarioId | null, id: string): Promise<EstadoVisible | undefined>;   // GET /pedidos/{id}/estado
  pedido(usuario: UsuarioId | null, id: string): Promise<PedidoVisible | undefined>;   // GET /pedidos/{id}
  recibir(por: Usuario, m: MensajeSimulado): Promise<ResultadoEnvio>;
  enviados(por: Usuario): Promise<readonly Enviado[]>;
  archivosDemo(): Promise<readonly ArchivoDemo[]>;
  cargarDemo(archivo?: string): Promise<ResultadoDemo>;
  misPedidos(u: Usuario): Promise<readonly string[]>;
  accion(por: Usuario, p: PedidoAccion): Promise<ResultadoAccion>;
  subirVersion(por: Usuario, p: PedidoVersion): Promise<ResultadoAccion>;
  tablero(u: Usuario): Promise<Tablero | undefined>;
  notificaciones(u: Usuario): Promise<readonly AvisoConTexto[]>;
  entrega(u: Usuario, pedidoId: string): Promise<Entrega | undefined>;
  textoEnviado(u: Usuario, mensaje: string): Promise<string | undefined>;
  adjunto(u: Usuario, pedidoId: string, indice: number): Promise<Descarga | undefined>;
  auditoria(u: Usuario, pedidoId?: string): Promise<readonly EntradaAuditoria[] | undefined>;
  metricas(u: Usuario): Promise<Indicadores | undefined>;
}
export interface OpcionesCircuito {
  readonly reloj?: () => string; readonly bandejaDemo: string; readonly permisos: FuenteHechos<HechoPermisos>; readonly decisor: DecisorPermisos;
  readonly personas: Directorio;   // copia del registro de la API de permisos: quién es de Legales y con qué tarea
}

// El texto queda en el buzón simulado del remitente: solo `textoEnviado` lo devuelve, y solo a esa persona.
interface Registrado {
  readonly idOrigen: string; readonly remitente: string; readonly canal: CanalSimulado; readonly pedidoId: string; readonly en: string;
  readonly asunto?: string; readonly cuerpo: string; readonly nombresAdjuntos: readonly string[];
}

interface Candidato { readonly ficha: FichaEstado; readonly tipo: TipoPedido }
const fila = (c: Candidato, campos: readonly CampoVisible[]): FilaPedido => ({
  id: c.ficha.id, tipo: c.tipo,
  ...(campos.includes('estado') ? { estado: c.ficha.estado } : {}),
  ...(campos.includes('responsable') ? { responsable: c.ficha.responsable } : {}),
  ...(campos.includes('falta') ? { falta: c.ficha.falta } : {}),
});

export function crearCircuito(o: OpcionesCircuito): Circuito {
  const reloj = o.reloj ?? crearReloj();
  const store = abrirStore(':memory:');
  const gestor = crearGestorEnMemoria({ ahora: reloj, usuario: (id) => o.personas.persona(id) });
  const repo = crearRepositorioEnMemoria({ ahora: reloj });
  // Los pedidos se consultan al Gestor. El Intake le entrega cada pedido que crea o cambia y solo da sus hechos.
  const consulta = crearRegistroMock(gestor, repo);
  const entregar = consulta.recibir;
  const espejo = crearEspejo(o.permisos);
  const fuentes = { intake: store, gestor, permisos: espejo.fuente };
  const avisosDeLegales = crearNotificaciones({ intake: store, gestor });
  const auditoria = crearAuditoria(fuentes);
  const indicadores = crearMetricas(fuentes);
  const sincronizado = (r: ResultadoSync): void => { if (r.clase !== 'ok') throw new Error('cursor_invalido'); };
  const mensajes = new Map<string, Registrado>();
  const archivos = new Map<string, Uint8Array>();   // bytes de los adjuntos, por SHA-256
  const reiteraciones: Notificacion[] = [];         // respuestas a un pedido de datos que no completaron nada
  let contador = 0;
  let cursorIntake: Cursor | null = null;

  // Una cadena de promesas: cada operación corre después de la anterior; un rechazo no corta la cadena.
  // Adentro solo hay trabajo local: nada espera a otro servicio con la cola tomada.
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
    await despachar();
  }

  // El hilo donde sale la respuesta al solicitante: su último mensaje de ese pedido o, si no se sabe, el último del pedido.
  async function canalDelHilo(pedidoId: string, para: string): Promise<CanalSimulado> {
    const propio = [...mensajes.values()].filter((m) => m.pedidoId === pedidoId && m.remitente === para).at(-1);
    if (propio !== undefined) return propio.canal;
    const ultimo = (await consulta.pedido(pedidoId))?.ultimoMensaje;
    return ultimo !== undefined && ultimo.startsWith('chat:') ? 'chat' : 'correo';
  }

  // Asigna responsable a lo que quedó en una ruta sin nadie: lo que derivó el Triage y lo escalado.
  async function despachar(): Promise<void> {
    for (const c of comandosDeDespacho(await gestor.pedidos(), o.personas.lista())) await gestor.ejecutar(c);
  }

  async function fichaPorId(id: string): Promise<FichaEstado | undefined> {
    return (await consulta.pedido(id))?.ficha;
  }

  // Cada lectura toma la cola y la suelta; la pregunta a permisos va afuera.
  const lecturas: DepsConsulta = {
    lectura: { ficha: (id) => enSerie(() => fichaPorId(id)) },
    contenido: { detalle: (id) => enSerie(() => consulta.detalle(id)) },
    decisor: o.decisor,
  };

  return {
    estado: (usuario, id) => consultarEstado(id, usuario, lecturas),
    pedido: (usuario, id) => consultarPedido(id, usuario, lecturas),
    recibir: (por, m) => enSerie(async (): Promise<ResultadoEnvio> => {
      if (por.rol === 'admin') return { clase: 'no_encontrado' };
      if (m.cuerpo.trim() === '') return { clase: 'error', error: 'cuerpo_vacio' };
      let hilo: string[] = [];
      if (m.respondeA !== undefined) {
        const previo = mensajes.get(m.respondeA);
        if (previo === undefined || previo.remitente !== por.email.toLowerCase()) return { clase: 'no_encontrado' };
        hilo = [previo.idOrigen];
      }
      const antes = m.respondeA === undefined ? undefined : await fichaPorId(mensajes.get(m.respondeA)?.pedidoId ?? '');
      const n = ++contador;
      const idOrigen = m.canal === 'correo' ? `sim-${n}@empresa.test` : `chat:sim-${n}`;
      const en = reloj();
      const deArchivos = (m.archivos ?? []).map((a) => aAdjunto(a.nombre, a.tipoMime, a.contenido));
      const entrante: MensajeEntrante = {
        canal: m.canal, idOrigen, hiloOrigen: hilo, remitente: por.email.toLowerCase(), recibidoEn: en,
        ...(m.canal === 'correo' && m.asunto !== undefined && m.asunto.trim() !== '' ? { asunto: m.asunto } : {}),
        cuerpo: m.cuerpo, adjuntos: deArchivos,
      };
      for (const [i, a] of deArchivos.entries()) { const b = m.archivos?.[i]?.contenido; if (b !== undefined) archivos.set(a.sha256, b); }
      const r = store.procesarNuevos({ mensajes: [entrante] }, entregar)[0];
      if (r === undefined || r.clase !== 'procesado') throw new Error('mensaje_no_procesado');
      await bombear();
      const mensaje = `m-${mensajes.size + 1}`;
      mensajes.set(mensaje, {
        idOrigen, remitente: entrante.remitente, canal: m.canal, pedidoId: r.pedidoId, en,
        ...(entrante.asunto === undefined ? {} : { asunto: entrante.asunto }), cuerpo: m.cuerpo, nombresAdjuntos: nombresDeAdjuntos(entrante),
      });
      // Contestó un pedido de datos y no completó nada: Legales le vuelve a pedir lo que falta, en el mismo hilo.
      const despues = await fichaPorId(r.pedidoId);
      if (antes !== undefined && antes.id === r.pedidoId && antes.estado === 'incompleto' && despues?.estado === 'incompleto'
        && despues.falta.join() === antes.falta.join()) {
        reiteraciones.push(Object.freeze({
          hechoId: `circuito:${n}`, pedidoId: r.pedidoId, para: entrante.remitente, en,
          motivo: 'faltan_datos', estado: 'incompleto', faltan: Object.freeze([...despues.falta]), reiterado: true,
        } as const));
      }
      return { clase: 'procesado', pedidoId: r.pedidoId, mensaje };
    }),
    enviados: (por) => enSerie(async () =>
      [...mensajes].filter(([, r]) => r.remitente === por.email.toLowerCase())
        .map(([mensaje, r]): Enviado => ({ mensaje, canal: r.canal, pedidoId: r.pedidoId, en: r.en }))),
    accion: (por, p) => enSerie(async (): Promise<ResultadoAccion> => {
      if (!esDeLegales(por)) return { clase: 'no_encontrado' };
      // Lo que se entrega es la versión vigente: sin documento no hay nada para entregar.
      if (p.tipo === 'marcar_listo' && (await repo.vigente(p.pedidoId)) === undefined) {
        const g = await gestor.pedido(p.pedidoId);
        if (g !== undefined && 'responsable' in g && g.responsable === por.id) return { clase: 'error', error: 'sin_version' };
      }
      const d = await gestor.ejecutar({ requestId: p.requestId, pedidoId: p.pedidoId, tipo: p.tipo, por: por.id });
      if (d.clase === 'aplicado') { await despachar(); return { clase: 'aplicado' }; }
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
    // Una foto en la cola, se suelta la cola y recién entonces se le pregunta a permisos.
    tablero: async (u): Promise<Tablero | undefined> => {
      if (!esDeLegales(u)) return undefined;
      const foto = await enSerie(async () => {
        const todos = await consulta.pedidos();
        const incompletos: Candidato[] = todos.filter((p) => !p.derivado && p.ficha.estado === 'incompleto');
        const porId = new Map(todos.map((p) => [p.id, p]));
        // En el orden en que el Gestor los recibió.
        const mios: Candidato[] = (await gestor.pedidos()).filter((g) => 'responsable' in g && g.responsable === u.id)
          .flatMap((g) => { const p = porId.get(g.id); return p === undefined ? [] : [p]; });
        return { incompletos, mios };
      });
      const ds = await o.decisor.visibles(u.id, [...foto.incompletos, ...foto.mios].map((c) => c.ficha));
      const campos = new Map(ds.map(({ id, campos }) => [id, campos]));
      const filas = (cs: readonly Candidato[]): FilaPedido[] => cs.flatMap((c) => { const k = campos.get(c.ficha.id); return k === undefined ? [] : [fila(c, k)]; });
      return { incompletos: filas(foto.incompletos), mios: filas(foto.mios) };
    },
    notificaciones: (u) => enSerie(async () => {
      sincronizado(await avisosDeLegales.sincronizar());
      const email = u.email.toLowerCase();
      const todas = [...avisosDeLegales.bandeja(), ...reiteraciones].sort((a, b) => a.en.localeCompare(b.en));   // estable: a igual fecha, el orden de la bandeja
      const propias = esAdmin(u) ? todas : todas.filter((n) => n.para === email);
      // Un pedido de datos queda respondido si después hubo otro para el mismo pedido y destinatario, o si ya no falta nada.
      const faltanAhora = new Map<string, boolean>();
      for (const n of propias) {
        if (n.motivo !== 'faltan_datos' || faltanAhora.has(n.pedidoId)) continue;
        faltanAhora.set(n.pedidoId, ((await fichaPorId(n.pedidoId))?.falta.length ?? 0) > 0);
      }
      const ultimo = new Map<string, number>();
      propias.forEach((n, i) => { if (n.motivo === 'faltan_datos') ultimo.set(`${n.pedidoId}>${n.para}`, i); });
      // Con el texto que recibe el solicitante: un correo o chat, nunca un formulario.
      const avisos: AvisoConTexto[] = [];
      for (const [i, n] of propias.entries()) {
        const canal = await canalDelHilo(n.pedidoId, n.para);
        if (n.motivo === 'faltan_datos') {
          avisos.push({ ...n, ...redactarAviso(n), canal, respondido: ultimo.get(`${n.pedidoId}>${n.para}`) !== i || faltanAhora.get(n.pedidoId) !== true });
        } else if (n.motivo === 'completado') {
          // La respuesta de «completado» lleva adjunta la versión vigente.
          const v = await repo.vigente(n.pedidoId);
          const adjunto = v === undefined ? undefined : { nombre: nombreEntrega(n.pedidoId, v.version), bytes: v.bytes, version: v.version };
          avisos.push(adjunto === undefined ? { ...n, ...redactarAviso(n), canal } : { ...n, ...redactarAviso(n, adjunto), canal, adjunto });
        } else avisos.push({ ...n, ...redactarAviso(n), canal });
      }
      return avisos;
    }),
    // Primero el HTTP a permisos, fuera de la cola; después, en la cola, lo local.
    auditoria: async (u, pedidoId) => {
      if (!esAdmin(u)) return undefined;
      await espejo.actualizar();
      return enSerie(async () => {
        sincronizado(await auditoria.sincronizar());
        return auditoria.entradas(pedidoId === undefined ? undefined : { pedidoId });
      });
    },
    metricas: async (u) => {
      if (!esAdmin(u)) return undefined;
      await espejo.actualizar();
      return enSerie(async () => {
        sincronizado(await indicadores.sincronizar());
        return indicadores.calcular();
      });
    },
    archivosDemo: () => enSerie(() => listarDemo(o.bandejaDemo)),
    cargarDemo: (archivo) => enSerie(async (): Promise<ResultadoDemo> => {
      if (archivo !== undefined && !(await listarDemo(o.bandejaDemo)).some((a) => a.archivo === archivo)) return { clase: 'no_encontrado' };
      const { mensajes: entrantes, errores } = archivo === undefined ? await leerTodaLaDemo(o.bandejaDemo) : await leerArchivoDemo(o.bandejaDemo, archivo);
      const resultados = store.procesarNuevos({ mensajes: entrantes, errores }, entregar);
      let procesados = 0;
      let repetidos = 0;
      for (const r of resultados) {
        if (r.clase === 'ya_procesado') { repetidos++; continue; }
        if (r.clase !== 'procesado') continue;
        procesados++;
        const m = entrantes.find((e) => e.idOrigen === r.idOrigen);
        if (m === undefined) continue;
        mensajes.set(`m-${mensajes.size + 1}`, {
          idOrigen: m.idOrigen, remitente: m.remitente, canal: m.canal, pedidoId: r.pedidoId, en: m.recibidoEn,
          ...(m.asunto === undefined ? {} : { asunto: m.asunto }), cuerpo: m.cuerpo, nombresAdjuntos: nombresDeAdjuntos(m),
        });
      }
      const lista = archivo === undefined ? (await listarDemo(o.bandejaDemo)).map((a) => a.archivo) : [archivo];
      for (const [sha, b] of await bytesDeAdjuntos(o.bandejaDemo, lista)) archivos.set(sha, b);
      await bombear();
      return { clase: 'ok', procesados, repetidos, errores: errores.length };
    }),
    // El mensaje tal como quedó en el buzón de quien lo mandó: encabezados «Asunto:» y «Adjuntos:», línea vacía y el texto.
    // No es el contenido del pedido (eso sigue siendo de quien lo tomó): es lo que esa persona escribió.
    textoEnviado: (u, mensaje) => enSerie(async () => {
      const r = mensajes.get(mensaje);
      if (r === undefined || r.remitente !== u.email.toLowerCase()) return undefined;
      const encabezados = [...(r.asunto === undefined ? [] : [`Asunto: ${r.asunto}`]), ...(r.nombresAdjuntos.length === 0 ? [] : [`Adjuntos: ${r.nombresAdjuntos.join(', ')}`])];
      return `${encabezados.join('\n')}\n\n${r.cuerpo}`;
    }),
    // Un adjunto del pedido, solo si la API de permisos lo permite: la foto (ficha y bytes) sale de un solo tramo de la cola.
    adjunto: async (u, pedidoId, indice): Promise<Descarga | undefined> => {
      const foto = await enSerie(async () => {
        const p = await consulta.pedido(pedidoId);
        if (p === undefined) return undefined;
        const a = await consulta.adjunto(pedidoId, indice);
        const contenido = a === undefined ? undefined : archivos.get(a.sha256);
        const descarga: Descarga | undefined = a === undefined || contenido === undefined ? undefined : { nombre: a.nombre, contenido };
        return { ficha: p.ficha, descarga };
      });
      if (foto === undefined) return undefined;
      return (await o.decisor.acceso('adjunto', u.id, foto.ficha)) === 'permitido' ? foto.descarga : undefined;
    },
    // Solo si la API de permisos lo permite, y solo la versión entregada: lo mismo que le llegó adjunto.
    entrega: async (u, pedidoId): Promise<Entrega | undefined> => {
      const foto = await enSerie(async () => {
        const ficha = (await consulta.pedido(pedidoId))?.ficha;
        if (ficha === undefined) return undefined;
        const v = await repo.vigente(pedidoId);
        const contenido = v === undefined ? undefined : await repo.contenido(pedidoId, v.version);
        const entrega: Entrega | undefined = v === undefined || contenido === undefined ? undefined : { nombre: nombreEntrega(pedidoId, v.version), contenido };
        return { ficha, entrega };
      });
      if (foto === undefined) return undefined;
      return (await o.decisor.acceso('entrega', u.id, foto.ficha)) === 'permitido' ? foto.entrega : undefined;
    },
    misPedidos: async (u) => {
      const fichas = await enSerie(async () => {
        return (await consulta.pedidos()).map((p) => p.ficha);
      });
      const ds = await o.decisor.visibles(u.id, fichas);
      return ds.filter((d) => d.rol === 'solicitante').map((d) => d.id).sort();
    },
  };
}
