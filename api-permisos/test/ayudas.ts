import { request } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { FICHAS } from '../../app/src/contrato/index.ts';
import type { FichaEstado, LecturaEstado } from '../../app/src/contrato/index.ts';
import type { Dependencias } from '../src/consulta.ts';
import { escuchar } from '../src/http.ts';
import { lecturaEnMemoria } from '../src/lectura-memoria.ts';
import { RegistroAccesos } from '../src/registro.ts';

export const RELOJ_FIJO = '2026-12-06T12:00:00.000Z';
export const registroFijo = (): RegistroAccesos => new RegistroAccesos(() => RELOJ_FIJO);

export function depsFicticias(extra: Partial<Dependencias> = {}): { deps: Dependencias; registro: RegistroAccesos; avisos: string[] } {
  const avisos: string[] = [];
  const registro = registroFijo();
  const deps: Dependencias = {
    lectura: lecturaEnMemoria(Object.values(FICHAS)),
    registro,
    avisar: (linea) => { avisos.push(linea); },
    ...extra,
  };
  return { deps, registro, avisos };
}

export const TRAMPAS = {
  contenido: 'contenido-trampa-7f3a',
  adjunto: 'adjunto-trampa-7f3a',
  cuerpo: 'cuerpo-trampa-7f3a',
  usuario: 'usuario-trampa-xyz',
  error: 'error-trampa-7f3a',
} as const;

// Cada ficha de FICHAS con claves extra que la API nunca debe dejar salir.
export function lecturaTrampa(): LecturaEstado {
  const mapa = new Map(Object.values(FICHAS).map((f) => [
    f.id,
    { ...f, contenido: TRAMPAS.contenido, adjuntos: [TRAMPAS.adjunto], cuerpo: TRAMPAS.cuerpo } as unknown as FichaEstado,
  ]));
  return { ficha: async (id) => mapa.get(id) };
}

export async function levantar(deps: Dependencias): Promise<{ puerto: number; servidor: Server; cerrar(): Promise<void> }> {
  const servidor = await escuchar(deps, 0);
  const puerto = (servidor.address() as AddressInfo).port;
  return {
    puerto,
    servidor,
    cerrar: () => new Promise<void>((resolver) => {
      servidor.close(() => { resolver(); });
      servidor.closeAllConnections();
    }),
  };
}

export interface Pedido { metodo?: string; ruta: string; headers?: Record<string, string | string[]> }
export interface Recibido { status: number; cuerpo: string; crudos: [string, string][] }

// node:http y no fetch: fetch normaliza paths como //pedidos o ..
export function pedir(puerto: number, { metodo = 'GET', ruta, headers }: Pedido): Promise<Recibido> {
  return new Promise((resolver, rechazar) => {
    const req = request({ host: '127.0.0.1', port: puerto, method: metodo, path: ruta, headers }, (res) => {
      const trozos: Buffer[] = [];
      res.on('data', (t: Buffer) => { trozos.push(t); });
      res.on('end', () => {
        const crudos: [string, string][] = [];
        for (let i = 0; i + 1 < res.rawHeaders.length; i += 2) crudos.push([res.rawHeaders[i] ?? '', res.rawHeaders[i + 1] ?? '']);
        resolver({ status: res.statusCode ?? 0, cuerpo: Buffer.concat(trozos).toString('utf8'), crudos });
      });
    });
    req.once('error', rechazar);
    req.end();
  });
}

export const sinDate = (crudos: [string, string][]): [string, string][] => crudos.filter(([n]) => n.toLowerCase() !== 'date');
