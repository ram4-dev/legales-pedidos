import { request } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { CABECERA_FIRMA, firmarConCuerpo, firmarPedido } from '../../contrato/src/index.ts';
import type { EstadoPedido, FichaEstado } from '../../contrato/src/index.ts';
import type { Dependencias } from '../src/consulta.ts';
import { escuchar } from '../src/http.ts';
import { RegistroAccesos } from '../src/registro.ts';

export const SECRETO_TEST = 'secreto-e2e-4b9d';
export const RELOJ_FIJO = '2026-12-06T12:00:00.000Z';
export const registroFijo = (): RegistroAccesos => new RegistroAccesos(() => RELOJ_FIJO);

export function depsFicticias(extra: Partial<Dependencias> = {}): { deps: Dependencias; registro: RegistroAccesos; avisos: string[] } {
  const avisos: string[] = [];
  const registro = registroFijo();
  const deps: Dependencias = { registro, avisar: (linea) => { avisos.push(linea); }, ...extra };
  return { deps, registro, avisos };
}

export const TRAMPAS = {
  contenido: 'contenido-trampa-7f3a',
  adjunto: 'adjunto-trampa-7f3a',
  cuerpo: 'cuerpo-trampa-7f3a',
  usuario: 'usuario-trampa-xyz',
  error: 'error-trampa-7f3a',
} as const;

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

export interface Pedido { metodo?: string; ruta: string; headers?: Record<string, string | string[]>; cuerpo?: Uint8Array }
export interface Recibido { status: number; cuerpo: string; crudos: [string, string][] }

// node:http y no fetch: fetch normaliza paths como //pedidos o ..
export function pedir(puerto: number, { metodo = 'GET', ruta, headers, cuerpo }: Pedido): Promise<Recibido> {
  return new Promise((resolver, rechazar) => {
    // Con cuerpo y sin enmarcado explícito, se pone content-length: node:http no enmarca solo un GET, DELETE u OPTIONS,
    // y el servidor leería el cuerpo como otro pedido en la misma conexión (en macOS corta la conexión del caso siguiente).
    const nombres = Object.keys(headers ?? {}).map((n) => n.toLowerCase());
    const enmarcado = cuerpo === undefined || nombres.includes('content-length') || nombres.includes('transfer-encoding')
      ? headers : { ...headers, 'content-length': String(cuerpo.byteLength) };
    const req = request({ host: '127.0.0.1', port: puerto, method: metodo, path: ruta, headers: enmarcado }, (res) => {
      const trozos: Buffer[] = [];
      res.on('data', (t: Buffer) => { trozos.push(t); });
      res.on('end', () => {
        const crudos: [string, string][] = [];
        for (let i = 0; i + 1 < res.rawHeaders.length; i += 2) crudos.push([res.rawHeaders[i] ?? '', res.rawHeaders[i + 1] ?? '']);
        resolver({ status: res.statusCode ?? 0, cuerpo: Buffer.concat(trozos).toString('utf8'), crudos });
      });
    });
    req.once('error', rechazar);
    req.end(cuerpo);
  });
}

export const sinDate = (crudos: [string, string][]): [string, string][] => crudos.filter(([n]) => n.toLowerCase() !== 'date');

// Una ficha por estado, como las manda app. Datos propios de estos tests: permisos no importa nada de app.
export const FICHAS: Readonly<Record<EstadoPedido, FichaEstado>> = {
  recibido: { id: 'P-0001', estado: 'recibido', solicitantes: ['laura.gomez@empresa.test'], responsable: null, falta: [] },
  incompleto: { id: 'P-0002', estado: 'incompleto', solicitantes: ['martin.ruiz@empresa.test'], responsable: null, falta: ['contraparte'] },
  en_triage: { id: 'P-0003', estado: 'en_triage', solicitantes: ['ana.torres@empresa.test'], responsable: null, falta: [] },
  en_plantilla: {
    id: 'P-0004', estado: 'en_plantilla', solicitantes: ['laura.gomez@empresa.test', 'sofia.paz@empresa.test'], responsable: 'carla', falta: [],
  },
  en_redaccion: { id: 'P-0005', estado: 'en_redaccion', solicitantes: ['diego.alvarez@empresa.test'], responsable: 'julia', falta: [] },
  en_revision_especializada: {
    id: 'P-0006', estado: 'en_revision_especializada', solicitantes: ['sofia.paz@empresa.test'], responsable: null, falta: [],   // escalado por carla, en cola
  },
  listo_para_entrega: { id: 'P-0007', estado: 'listo_para_entrega', solicitantes: ['martin.ruiz@empresa.test'], responsable: 'tomas', falta: [] },
  completado: { id: 'P-0008', estado: 'completado', solicitantes: ['ana.torres@empresa.test'], responsable: 'pablo', falta: [] },
};

// Una pregunta firmada, como la hace app.
export async function preguntar(puerto: number, ruta: string, cuerpo: unknown): Promise<Recibido> {
  const bytes = new TextEncoder().encode(JSON.stringify(cuerpo));
  const firma = await firmarConCuerpo(SECRETO_TEST, 'POST', ruta, bytes);
  return pedir(puerto, { metodo: 'POST', ruta, headers: { [CABECERA_FIRMA]: firma, 'content-type': 'application/json' }, cuerpo: bytes });
}

export async function leerFirmado(puerto: number, ruta: string): Promise<Recibido> {
  return pedir(puerto, { ruta, headers: { [CABECERA_FIRMA]: await firmarPedido(SECRETO_TEST, 'GET', ruta) } });
}
