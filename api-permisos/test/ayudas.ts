import { request } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { FICHAS } from '../../app/src/contrato/index.ts';
import type { DetallePedido, FichaEstado, LecturaContenido, LecturaEstado } from '../../app/src/contrato/index.ts';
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

export const DETALLE_P0004: DetallePedido = {
  contenido: {
    campos: { contraparte: 'Acme SA', objeto_servicio: 'evaluar integracion' },
    versiones: [{
      pedidoId: 'P-0004', version: 1, sha256: 'a'.repeat(64), bytes: 17, subidoPor: 'carla', en: '2026-12-01T09:08:00.000Z',
      link: 'interno:documentos/P-0004/v1',
    }],
  },
  adjuntos: [{ nombre: 'borrador.docx', tipoMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: 2048 }],
};

// Fuente ficticia: solo P-0004 tiene detalle. `llamadas` cuenta cuántas veces se leyó.
export function contenidoFicticio(): LecturaContenido & { readonly llamadas: string[] } {
  const llamadas: string[] = [];
  return {
    llamadas,
    detalle: async (id) => {
      llamadas.push(id);
      return id === 'P-0004' ? DETALLE_P0004 : undefined;
    },
  };
}

export const TRAMPAS_CONTENIDO = { texto: 'texto-trampa-9c1d', cuerpo: 'cuerpo-extra-9c1d', datos: 'datos-trampa-9c1d', versionContenido: 'version-trampa-9c1d' } as const;

// Un detalle con claves extra (texto, cuerpo, datos, contenido en versiones) que la API nunca debe dejar salir.
export function contenidoTrampa(): LecturaContenido {
  const v = { ...DETALLE_P0004.contenido.versiones[0], contenido: TRAMPAS_CONTENIDO.versionContenido, texto: TRAMPAS_CONTENIDO.texto };
  const detalle = {
    contenido: {
      campos: { ...DETALLE_P0004.contenido.campos, texto: TRAMPAS_CONTENIDO.texto, datos: TRAMPAS_CONTENIDO.datos, plazo: 7 },
      versiones: [v], cuerpo: TRAMPAS_CONTENIDO.cuerpo,
    },
    adjuntos: [{ ...DETALLE_P0004.adjuntos[0], datos: TRAMPAS_CONTENIDO.datos, cuerpo: TRAMPAS_CONTENIDO.cuerpo }],
    texto: TRAMPAS_CONTENIDO.texto,
  } as unknown as DetallePedido;
  return { detalle: async (id) => (id === 'P-0004' ? detalle : undefined) };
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
