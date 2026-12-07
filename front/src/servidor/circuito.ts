import { crearGestorEnMemoria, crearRepositorioEnMemoria } from '../../../app/src/gestor/memoria.ts';
import { comandosDeTriage } from '../../../app/src/triage/triage.ts';
import { rolSobre } from '../../../app/src/contrato/index.ts';
import type { Cursor, Usuario } from '../../../app/src/contrato/index.ts';
import type { Dependencias } from '../../../api-permisos/src/consulta.ts';
import { RegistroAccesos } from '../../../api-permisos/src/registro.ts';
import { abrirStore } from '../../../intake/src/store.ts';
import type { MensajeEntrante } from '../../../intake/src/tipos.ts';
import { detalleDe, fichaDe } from './ficha.ts';
import { crearReloj } from './reloj.ts';

export type CanalSimulado = 'correo' | 'chat';
export interface MensajeSimulado { readonly canal: CanalSimulado; readonly asunto?: string; readonly cuerpo: string; readonly respondeA?: string }
export type ResultadoEnvio =
  | { readonly clase: 'procesado'; readonly pedidoId: string; readonly mensaje: string }
  | { readonly clase: 'no_encontrado' }
  | { readonly clase: 'error'; readonly error: 'cuerpo_vacio' };
export interface Enviado { readonly mensaje: string; readonly canal: CanalSimulado; readonly pedidoId: string; readonly en: string }

export interface Circuito {
  readonly permisos: Dependencias;
  recibir(por: Usuario, m: MensajeSimulado): Promise<ResultadoEnvio>;
  enviados(por: Usuario): Promise<readonly Enviado[]>;
  misPedidos(u: Usuario): Promise<readonly string[]>;
}
export interface OpcionesCircuito { readonly reloj?: () => string; readonly bandejaDemo: string; readonly avisar?: (linea: string) => void }

interface Registrado { readonly idOrigen: string; readonly remitente: string; readonly canal: CanalSimulado; readonly pedidoId: string; readonly en: string }

export function crearCircuito(o: OpcionesCircuito): Circuito {
  const reloj = o.reloj ?? crearReloj();
  const store = abrirStore(':memory:');
  const gestor = crearGestorEnMemoria({ ahora: reloj });
  const repo = crearRepositorioEnMemoria({ ahora: reloj });
  const registro = new RegistroAccesos(reloj);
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
      return { clase: 'procesado', pedidoId: r.pedidoId, mensaje };
    }),
    enviados: (por) => enSerie(async () =>
      [...mensajes].filter(([, r]) => r.remitente === por.email.toLowerCase())
        .map(([mensaje, r]): Enviado => ({ mensaje, canal: r.canal, pedidoId: r.pedidoId, en: r.en }))),
    misPedidos: (u) => enSerie(async () => {
      const ids: string[] = [];
      for (const i of store.leerResultado().pedidos) {
        if (rolSobre(u, fichaDe(i, await gestor.pedido(i.id))) === 'solicitante') ids.push(i.id);
      }
      return ids.sort();
    }),
  };
}
