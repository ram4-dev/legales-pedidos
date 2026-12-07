import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { decidirVisibles, decisorHttp, fuenteHechosHttp, puedeAcceder, usuarioPorId } from '../../src/contrato/index.ts';
import type { DecisorPermisos, FuenteHechos, HechoPermisos } from '../../src/contrato/index.ts';
import { crearReloj } from '../../src/servidor/reloj.ts';
import { iniciar } from '../../src/servidor/http.ts';
import type { Servidor } from '../../src/servidor/http.ts';

export const RELOJ_FIJO = '2026-12-06T12:00:00.000Z';
// Estrictamente creciente desde una fecha fija: los tests no dependen de la hora real.
export const relojFijo = (): (() => string) => crearReloj(() => Date.parse(RELOJ_FIJO));

export const TRAMPAS = {
  asunto: 'asunto-trampa-7f3a',
  cuerpo: 'cuerpo-trampa-7f3a',
} as const;

export const T_INC = 'Necesito un NDA';
export const T_RESP = 'Es con Acme SA para evaluar integracion';

export interface Respuesta { readonly status: number; readonly cabeceras: Record<string, string | string[] | undefined>; readonly texto: string }

export const nuevoSecreto = (): string => randomBytes(32).toString('hex');
const SIN_PERMISOS: FuenteHechos<HechoPermisos> = { leerDesde: () => Promise.reject(new Error('sin permisos')) };

// Las reglas del contrato en memoria: lo que antes decidía app. Los tests sí pueden importar decidirVisibles y puedeAcceder.
export const DECISOR_MEMORIA: DecisorPermisos = {
  visibles: async (usuario, fichas) => decidirVisibles(usuario === null ? undefined : usuarioPorId(usuario), fichas),
  acceso: async (a, usuario, ficha) => puedeAcceder(a, usuario === null ? undefined : usuarioPorId(usuario), ficha),
};
export const DECISOR_CAIDO: DecisorPermisos = { visibles: async () => [], acceso: async () => 'denegado' };
// Un decisor que delega en otro que se puede cambiar en medio del test.
export function decisorCambiable(inicial: DecisorPermisos): { readonly decisor: DecisorPermisos; usar(d: DecisorPermisos): void } {
  let actual = inicial;
  return {
    decisor: { visibles: (u, f) => actual.visibles(u, f), acceso: (a, u, f) => actual.acceso(a, u, f) },
    usar: (d) => { actual = d; },
  };
}

// app en este proceso, sin API de permisos: /api/auditoria y /api/metricas dan 500. Decide con las reglas en memoria.
export async function levantar(secreto: string = nuevoSecreto(), o: { readonly decisor?: DecisorPermisos } = {}): Promise<Servidor> {
  return iniciar({ puerto: 0, reloj: relojFijo(), avisar: () => {}, secreto, permisos: SIN_PERMISOS, decisor: o.decisor ?? DECISOR_MEMORIA });
}

const MAIN_PERMISOS = fileURLToPath(new URL('../../../api-permisos/src/main.ts', import.meta.url));

export interface ConPermisos extends Servidor {
  readonly permisos: number;
  readonly avisosDecisor: readonly string[];   // lo que avisó decisorHttp
  cortarPermisos(): Promise<void>;             // termina el proceso hijo; cerrar() sigue funcionando
}

// Lanza la API de permisos real (`node api-permisos/src/main.ts`) apuntada a `urlApp` y espera su línea de arranque.
export async function lanzarPermisos(urlApp: string, secreto: string, puertoPedido = 0): Promise<{ puerto: number; terminar(): Promise<void> }> {
  const hijo = spawn(process.execPath, [MAIN_PERMISOS], {
    env: { ...process.env, PUERTO: String(puertoPedido), URL_APP: urlApp, SECRETO_SERVICIOS: secreto }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = ''; let stderr = '';
  hijo.stderr.on('data', (t: Buffer) => { stderr += t.toString('utf8'); });
  const cerrado = new Promise<void>((r) => { hijo.once('close', () => { r(); }); });
  const puerto = await new Promise<number>((resolver, rechazar) => {
    hijo.stdout.on('data', (t: Buffer) => {
      stdout += t.toString('utf8');
      const m = /^api-permisos escuchando en http:\/\/127\.0\.0\.1:(\d+)\n/.exec(stdout);
      if (m !== null) resolver(Number(m[1]));
    });
    hijo.once('close', () => { rechazar(new Error(`api-permisos terminó antes de escuchar: ${stderr}`)); });
  });
  return { puerto, terminar: () => { if (hijo.exitCode === null) hijo.kill(); return cerrado; } };
}

// Como el proxy del front: /pedidos/* va a la API de permisos y lo demás a app.
export const servicio = (s: ConPermisos, ruta: string): number => (ruta.startsWith('/pedidos/') ? s.permisos : s.puerto);

// app en este proceso y la API de permisos real como proceso hijo, con el mismo secreto. `/pedidos/*` va a `permisos`.
// app decide con el proceso real: el decisor arranca caído y se conecta cuando se sabe el puerto del hijo.
export async function levantarConPermisos(): Promise<ConPermisos> {
  const secreto = nuevoSecreto();
  let fuente = SIN_PERMISOS;
  const avisosDecisor: string[] = [];
  const decisor = decisorCambiable(DECISOR_CAIDO);
  const app = await iniciar({ puerto: 0, reloj: relojFijo(), avisar: () => {}, secreto, permisos: { leerDesde: (d) => fuente.leerDesde(d) }, decisor: decisor.decisor });
  try {
    const p = await lanzarPermisos(`http://127.0.0.1:${app.puerto}`, secreto);
    const destino = { url: `http://127.0.0.1:${p.puerto}`, secreto };
    fuente = fuenteHechosHttp(destino);
    decisor.usar(decisorHttp(destino, (l) => { avisosDecisor.push(l); }));
    return {
      puerto: app.puerto, permisos: p.puerto, avisosDecisor,
      cortarPermisos: p.terminar,
      cerrar: async () => { await p.terminar(); await app.cerrar(); },
    };
  } catch (e) {
    await app.cerrar();
    throw e;
  }
}

export interface Pedido {
  readonly metodo?: string;
  readonly ruta: string;
  readonly xUser?: string | readonly string[];
  readonly cuerpo?: unknown;
  readonly cabeceras?: Readonly<Record<string, string>>;
}

// node:http y no fetch: permite repetir cabeceras y mandar rutas sin normalizar.
export function pedir(puerto: number, p: Pedido): Promise<Respuesta> {
  return new Promise((resolver, rechazar) => {
    const cabeceras: Record<string, string | string[]> = { ...p.cabeceras };
    if (p.xUser !== undefined) cabeceras['x-user'] = typeof p.xUser === 'string' ? p.xUser : [...p.xUser];
    const cuerpo = p.cuerpo === undefined ? undefined : JSON.stringify(p.cuerpo);
    if (cuerpo !== undefined) cabeceras['content-type'] = 'application/json';
    const req = request({ host: '127.0.0.1', port: puerto, method: p.metodo ?? 'GET', path: p.ruta, headers: cabeceras }, (res) => {
      const trozos: Buffer[] = [];
      res.on('data', (t: Buffer) => trozos.push(t));
      res.on('end', () => resolver({ status: res.statusCode ?? 0, cabeceras: res.headers, texto: Buffer.concat(trozos).toString('utf8') }));
    });
    req.on('error', rechazar);
    req.end(cuerpo);
  });
}

// Atajo: manda un mensaje como `usuario` y devuelve el JSON de la respuesta.
export async function mandar(puerto: number, usuario: string, cuerpo: Record<string, unknown>): Promise<Respuesta & { json: Record<string, string> }> {
  const r = await pedir(puerto, { metodo: 'POST', ruta: '/api/simulador/mensajes', xUser: usuario, cuerpo });
  return { ...r, json: JSON.parse(r.texto) as Record<string, string> };
}

export const json = (r: Respuesta): Record<string, unknown> => JSON.parse(r.texto) as Record<string, unknown>;

export function accion(puerto: number, usuario: string, requestId: string, tipo: string, pedidoId: string): Promise<Respuesta> {
  return pedir(puerto, { metodo: 'POST', ruta: '/api/legales/acciones', xUser: usuario, cuerpo: { requestId, tipo, pedidoId } });
}

export function subir(puerto: number, usuario: string, requestId: string, pedidoId: string, contenido: Uint8Array | string): Promise<Respuesta> {
  const contenidoBase64 = typeof contenido === 'string' ? Buffer.from(contenido).toString('base64') : Buffer.from(contenido).toString('base64');
  return pedir(puerto, { metodo: 'POST', ruta: '/api/legales/versiones', xUser: usuario, cuerpo: { requestId, pedidoId, contenidoBase64 } });
}

export interface FilaTablero { readonly id: string; readonly estado?: string }
export interface TableroJson {
  readonly incompletos: readonly FilaTablero[]; readonly mios: readonly FilaTablero[];
}

export async function tablero(puerto: number, usuario: string): Promise<TableroJson> {
  const r = await pedir(puerto, { ruta: '/api/legales/tablero', xUser: usuario });
  assert.equal(r.status, 200);
  return JSON.parse(r.texto) as TableroJson;
}

// Lo que el despacho le asignó a cada persona de Legales (sus «mios»), por id de persona.
export const LEGALES = ['carla', 'pablo', 'julia', 'tomas'] as const;
export async function asignados(puerto: number): Promise<Record<string, string[]>> {
  const r: Record<string, string[]> = {};
  for (const u of LEGALES) r[u] = (await tablero(puerto, u)).mios.map((f) => f.id);
  return r;
}
export async function enTablero(puerto: number): Promise<number> {
  return Object.values(await asignados(puerto)).flat().length + (await tablero(puerto, 'carla')).incompletos.length;
}

// T-INC y T-RESP de Laura; el despacho se lo asigna a Carla, que sube un borrador, marca listo y completa. Devuelve el ID.
export async function flujoBasico(puerto: number): Promise<string> {
  const a = await mandar(puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
  await mandar(puerto, 'laura', { canal: 'chat', cuerpo: T_RESP, respondeA: a.json['mensaje'] });
  const id = a.json['pedidoId'] ?? '';
  assert.deepEqual((await tablero(puerto, 'carla')).mios.map((f) => f.id), [id]);
  assert.equal((await subir(puerto, 'carla', 'fb-2', id, 'borrador ficticio')).status, 200);
  for (const [tipo, requestId] of [['marcar_listo', 'fb-3'], ['completar', 'fb-4']] as const) {
    assert.equal((await accion(puerto, 'carla', requestId, tipo, id)).status, 200, tipo);
  }
  return id;
}

// Proceso hijo `node src/servidor/main.ts` de app.
export const MAIN = fileURLToPath(new URL('../../src/servidor/main.ts', import.meta.url));
export const CWD = fileURLToPath(new URL('../../', import.meta.url));

export interface Salida { readonly codigo: number | null; readonly stdout: string; readonly stderr: string }

export async function puertoLibre(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

// Lanza main.ts sobre el entorno de este proceso (una variable en undefined se quita); `linea` es la primera línea de stdout.
export function lanzar(env: Readonly<Record<string, string | undefined>>): { terminar: (matar?: boolean) => Promise<Salida>; linea: Promise<string> } {
  const completo: Record<string, string | undefined> = { ...process.env, ...env };
  for (const [k, v] of Object.entries(completo)) if (v === undefined) delete completo[k];
  const hijo = spawn(process.execPath, [MAIN], { cwd: CWD, env: completo });
  let stdout = ''; let stderr = '';
  hijo.stderr.on('data', (t: Buffer) => { stderr += t.toString('utf8'); });
  const linea = new Promise<string>((resolver) => {
    hijo.stdout.on('data', (t: Buffer) => { stdout += t.toString('utf8'); if (stdout.includes('\n')) resolver(stdout); });
    hijo.on('close', () => { resolver(stdout); });
  });
  const cerrado = new Promise<Salida>((resolver) => { hijo.on('close', (codigo) => { resolver({ codigo, stdout, stderr }); }); });
  return { linea, terminar: (matar = true) => { if (matar && hijo.exitCode === null) hijo.kill(); return cerrado; } };
}

