import { setTimeout } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { CredencialesInvalidas, leerCredenciales, leerCuentaDeServicio } from './fuentes/credenciales.ts';
import type { Credenciales, CuentaDeServicio } from './fuentes/credenciales.ts';
import { ConfigAvisosInvalida, correrContinuo, leerConfigAvisos, topicCompleto } from './fuentes/gmail-avisos.ts';
import type { ClienteWatch, ConfigAvisos, Suscriptor } from './fuentes/gmail-avisos.ts';
import { crearClienteGmail, ErrorGmail } from './fuentes/gmail-http.ts';
import { ImportacionConCursor, sincronizar } from './fuentes/gmail.ts';
import type { ClienteGmail, InformeTanda } from './fuentes/gmail.ts';
import { crearSuscriptor as crearSuscriptorHttp, ErrorPubSub } from './fuentes/pubsub-http.ts';
import { armarReporte } from './reporte.ts';
import { resumen } from './resumen.ts';
import { errorInesperado } from './errores.ts';
import { abrirStore, BaseIncompatible, resolverRutaBase, RutaBaseInvalida } from './store.ts';
import type { ResultadoEntrada, Store } from './store.ts';
import type { Reporte } from './tipos.ts';

export const USO = 'Uso: npm run recibir -- [--una-vez] [--intervalo <segundos>] [--base <ruta>] [--credenciales <ruta>] [--importar <n>]';
export const CORTE = 'Corte: se guardó hasta la última tanda completa';
export interface ArgumentosRecibir { unaVez: boolean; intervalo: number; base?: string; credenciales?: string; importar?: number }
export interface DependenciasRecibir {
  env: NodeJS.ProcessEnv;
  salida: (texto: string) => void;
  error: (texto: string) => void;
  crearCliente: (cred: Credenciales, señal: AbortSignal) => ClienteGmail & ClienteWatch;
  crearSuscriptor: (config: ConfigAvisos, cuenta: CuentaDeServicio, señal: AbortSignal) => Suscriptor;
  ahora: () => number;
  esperar: (ms: number, señal: AbortSignal) => Promise<void>;
  señal: AbortSignal;
  abrirStore: (ruta: string) => Store;
}

const entero = (v: string, min: number, max: number): number | null => {
  if (!/^\d+$/.test(v)) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
};

export function leerArgumentos(argv: string[]): ArgumentosRecibir | null {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv, strict: true, allowPositionals: false,
      options: {
        'una-vez': { type: 'boolean' }, intervalo: { type: 'string' }, base: { type: 'string' },
        credenciales: { type: 'string' }, importar: { type: 'string' },
      },
    }));
  } catch {
    return null;
  }
  const { intervalo, base, credenciales, importar } = values;
  if ([intervalo, base, credenciales, importar].includes('')) return null;
  const unaVez = values['una-vez'] === true;
  if (unaVez && intervalo !== undefined) return null;
  const segundos = intervalo === undefined ? 60 : entero(intervalo, 10, 3600);
  if (segundos === null) return null;
  const n = importar === undefined ? undefined : entero(importar, 1, 500);
  if (n === null) return null;
  return {
    unaVez, intervalo: segundos,
    ...(base === undefined ? {} : { base }),
    ...(credenciales === undefined ? {} : { credenciales }),
    ...(n === undefined ? {} : { importar: n }),
  };
}

// Solo modo, historyIds y cantidades (05 §5): nunca contenido.
export function lineaInforme(inf: InformeTanda): string {
  const n = (c: ResultadoEntrada['clase']) => inf.entradas.filter((e) => e.clase === c).length;
  return `gmail ${inf.modo}: historyId ${inf.desde ?? '-'} -> ${inf.hasta}; ${inf.entradas.length} leídos (${n('procesado')} procesados, ${n('ya_procesado')} ya procesados, ${n('error')} errores), ${inf.omitidos} omitidos`
    + (inf.hayMas ? '; tope alcanzado: puede haber más mensajes sin leer' : '');
}

// Resumen del estado acumulado de la base (D12).
function reporteDe(store: Store): Reporte {
  const resultado = store.leerResultado();
  return armarReporte({
    mensajesLeidos: resultado.pedidos.reduce((n, p) => n + p.mensajes.length, 0),
    erroresLectura: store.leerErroresLectura(),
    resultado,
    esperado: null,
  });
}

// Los errores propios tienen mensajes cerrados; de uno desconocido solo se muestran name y code.
function mensajeDeError(e: unknown): string {
  if (e instanceof RutaBaseInvalida || e instanceof BaseIncompatible || e instanceof CredencialesInvalidas
    || e instanceof ErrorGmail || e instanceof ImportacionConCursor || e instanceof ConfigAvisosInvalida
    || e instanceof ErrorPubSub) return e.message;
  return errorInesperado(e);
}

function porDefecto(): DependenciasRecibir {
  return {
    env: process.env,
    salida: (t) => console.log(t),
    error: (t) => console.error(t),
    crearCliente: (cred, señal) => crearClienteGmail(cred, { señal }),
    crearSuscriptor: (config, cuenta, señal) => crearSuscriptorHttp(config, cuenta, { señal }),
    ahora: () => Date.now(),
    esperar: (ms, señal) => setTimeout(ms, undefined, { signal: señal }),
    señal: new AbortController().signal,
    abrirStore,
  };
}

export async function recibir(argv: string[], deps: Partial<DependenciasRecibir> = {}): Promise<number> {
  const d = { ...porDefecto(), ...deps };
  const args = leerArgumentos(argv);
  if (args === null) {
    d.error(USO);
    return 1;
  }
  let store: Store | undefined;
  const corte = () => {
    d.salida(CORTE);
    return 0;
  };
  try {
    const ruta = resolverRutaBase(args.base, d.env);            // no crea nada
    const cred = leerCredenciales(args.credenciales, d.env);    // antes de crear la base (CA-G22)
    const avisos = args.unaVez ? null : leerConfigAvisos(d.env);                              // con --una-vez no se lee
    const servicio = avisos === null ? null : leerCuentaDeServicio(avisos.credenciales);     // antes de crear la base
    const abierto = d.abrirStore(ruta);                         // una vez por proceso
    store = abierto;
    const cliente = d.crearCliente(cred, d.señal);              // una vez por proceso
    let importar = args.importar;
    // Una sincronización + informe. true = tanda guardada; false = falla transitoria informada o corte.
    const vuelta = async (): Promise<boolean> => {
      try {
        const inf = await sincronizar(cliente, abierto, importar === undefined ? {} : { importar });
        importar = undefined;                                    // solo la primera vuelta exitosa importa (CA-G13)
        if (args.unaVez || inf.modo !== 'incremental' || inf.entradas.length > 0) {
          d.salida(lineaInforme(inf));
          d.salida(resumen(reporteDe(abierto)));
        }
        return true;
      } catch (e) {
        if (d.señal.aborted) return false;
        if (!(e instanceof ErrorGmail && e.transitorio) || args.unaVez) throw e;
        d.error(`${e.message}; se reintenta en ${args.intervalo} s`);
        return false;
      }
    };
    if (avisos !== null && servicio !== null) {                  // modo continuo con avisos
      await correrContinuo({
        topic: topicCompleto(avisos), intervaloMs: args.intervalo * 1000,
        suscriptor: d.crearSuscriptor(avisos, servicio, d.señal), watch: cliente,
        sincronizar: vuelta, ahora: d.ahora, esperar: d.esperar, salida: d.salida, error: d.error, señal: d.señal,
      });
      return corte();                                            // solo vuelve al abortar la señal
    }
    for (;;) {
      if (d.señal.aborted) return corte();
      const guardada = await vuelta();
      if (!guardada && d.señal.aborted) return corte();
      if (args.unaVez) return 0;
      try {
        await d.esperar(args.intervalo * 1000, d.señal);
      } catch (e) {
        if (d.señal.aborted) return corte();
        throw e;
      }
    }
  } catch (e) {
    d.error(mensajeDeError(e));
    return 1;
  } finally {
    store?.cerrar();
  }
}

if (import.meta.main) {
  const corte = new AbortController();
  process.once('SIGINT', () => corte.abort());
  process.once('SIGTERM', () => corte.abort());
  process.exitCode = await recibir(process.argv.slice(2), { señal: corte.signal });
}
