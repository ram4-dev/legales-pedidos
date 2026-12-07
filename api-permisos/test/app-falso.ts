import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { CABECERA_FIRMA, FICHAS, verificarFirma } from '../../app/src/contrato/index.ts';
import type { VerificacionFirma } from '../../app/src/contrato/index.ts';
import { DETALLE_P0004, TRAMPAS, TRAMPAS_CONTENIDO } from './ayudas.ts';

export type ModoApp = 'normal' | 'lento' | 'cuerpo_colgado' | 'basura' | 'error500' | 'ajena' | 'trampa' | 'redirige';
// firma = valor de x-firma-servicio si es texto; verificacion = verificarFirma al recibir; crudos = req.rawHeaders
export interface Recibida { readonly metodo: string; readonly ruta: string; readonly firma: string | undefined; readonly verificacion: VerificacionFirma; readonly crudos: readonly string[] }
export interface AppFalso {
  readonly url: string;                       // http://127.0.0.1:<puerto>
  readonly recibidas: Recibida[];
  modo: ModoApp;                              // vale para ficha y detalle
  modoDetalle: ModoApp | undefined;           // si está, pisa a modo solo en /detalle
  redirigirA: string | undefined;             // origen destino para modo redirige
  cerrar(): Promise<void>;                    // closeAllConnections + close
}
export const SECRETO_TEST = 'secreto-e2e-4b9d';

const RUTA = /^\/interno\/pedidos\/([^/]+)\/(ficha|detalle)$/;
const FICHA_P0004 = FICHAS.en_plantilla;

function json(res: ServerResponse, status: number, cuerpo: unknown): void {
  const t = JSON.stringify(cuerpo);
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(t);
}

function detalleTrampa(): unknown {
  const T = TRAMPAS_CONTENIDO;
  return {
    texto: T.texto,
    contenido: {
      texto: T.texto, cuerpo: T.cuerpo,
      campos: { ...DETALLE_P0004.contenido.campos, texto: T.texto, datos: T.datos },
      versiones: DETALLE_P0004.contenido.versiones.map((v) => ({ ...v, texto: T.texto, contenido: T.versionContenido })),
    },
    adjuntos: DETALLE_P0004.adjuntos.map((a) => ({ ...a, texto: T.texto, datos: T.datos })),
    cuerpo: T.cuerpo,
  };
}

function responder(modo: ModoApp, que: string, id: string, req: IncomingMessage, res: ServerResponse, redirigirA: string | undefined): void {
  const esFicha = que === 'ficha';
  switch (modo) {
    case 'lento': return;
    case 'cuerpo_colgado':
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"clase":');
      return;
    case 'basura':
      res.writeHead(200);
      res.end('no es json');
      return;
    case 'error500': json(res, 500, { error: 'x' }); return;
    case 'redirige':
      res.writeHead(302, { location: `${redirigirA ?? ''}${req.url ?? ''}` });
      res.end();
      return;
    case 'ajena':
      if (esFicha) json(res, 200, { clase: 'ok', ficha: FICHA_P0004 });
      else json(res, 200, { clase: 'ok', detalle: { ...DETALLE_P0004, contenido: { ...DETALLE_P0004.contenido, versiones: DETALLE_P0004.contenido.versiones.map((v) => ({ ...v, pedidoId: 'P-0003' })) } } });
      return;
    case 'normal':
    case 'trampa': {
      const trampa = modo === 'trampa';
      if (esFicha) {
        const f = Object.values(FICHAS).find((x) => x.id === id);
        if (f === undefined) json(res, 200, { clase: 'no_existe' });
        else json(res, 200, { clase: 'ok', ficha: trampa ? { ...f, contenido: TRAMPAS.contenido, cuerpo: TRAMPAS.cuerpo } : f, ...(trampa ? { contenido: TRAMPAS.contenido, cuerpo: TRAMPAS.cuerpo } : {}) });
      } else if (id !== 'P-0004') {
        json(res, 200, { clase: 'no_existe' });
      } else {
        json(res, 200, { clase: 'ok', detalle: trampa ? detalleTrampa() : DETALLE_P0004 });
      }
    }
  }
}

export async function levantarAppFalso(secreto: string): Promise<AppFalso> {
  const recibidas: Recibida[] = [];
  const app: AppFalso = {
    url: '', recibidas, modo: 'normal', modoDetalle: undefined, redirigirA: undefined,
    cerrar: async () => { /* se reemplaza abajo */ },
  };
  const s: Server = createServer((req, res) => {
    void (async () => {
      const enviado = req.headers[CABECERA_FIRMA];
      const verificacion = await verificarFirma(enviado, secreto, req.method ?? '', req.url ?? '');
      recibidas.push({ metodo: req.method ?? '', ruta: req.url ?? '', firma: typeof enviado === 'string' ? enviado : undefined, verificacion, crudos: req.rawHeaders });
      const m = RUTA.exec(req.url ?? '');
      if (req.method !== 'GET' || m === null || verificacion !== 'valida') {
        json(res, 404, { error: 'no encontrado' });
        return;
      }
      const que = m[2] ?? '';
      const modo = que === 'detalle' && app.modoDetalle !== undefined ? app.modoDetalle : app.modo;
      responder(modo, que, decodeURIComponent(m[1] ?? ''), req, res, app.redirigirA);
    })();
  });
  await new Promise<void>((r) => { s.listen(0, '127.0.0.1', r); });
  const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  return Object.assign(app, {
    url,
    cerrar: () => new Promise<void>((r) => { s.close(() => { r(); }); s.closeAllConnections(); }),
  });
}

export async function urlCaida(): Promise<string> {
  const s = createServer();
  await new Promise<void>((r) => { s.listen(0, '127.0.0.1', r); });
  const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  await new Promise<void>((r) => { s.close(() => { r(); }); });
  return url;
}
