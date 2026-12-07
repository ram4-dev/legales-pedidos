import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { CABECERA_FIRMA, RUTA_HECHOS, firmarPedido, fuenteHechosHttp } from '../../app/src/contrato/index.ts';
import { DETALLE_P0004, pedir, sinDate } from './ayudas.ts';
import type { Recibido } from './ayudas.ts';
import { SECRETO_TEST, levantarAppFalso } from './app-falso.ts';
import type { Recibida } from './app-falso.ts';

const MAIN = new URL('../src/main.ts', import.meta.url).pathname;
const CUERPO_404 = '{"error":"no encontrado"}';
const PRUEBA_A = '{"id":"P-0003","estado":"en_triage","responsable":null,"falta":[]}';
const usuario = (u: string) => ({ 'x-user': u });

interface Corrida {
  readonly stdout: string; readonly stderr: string;
  readonly respuestas: Record<'referencia' | 'ana' | 'carla' | 'beto' | 'hechos' | 'sinFirma' | 'incorrecto' | 'viejo' | 'caido' | 'hechosFinal', Recibido>;
  readonly recibidasApp: readonly Recibida[];
  readonly lecturaFuente: unknown;
  readonly firmasEnviadas: readonly string[];   // las que mandó el test al endpoint de hechos
}

// Una sola corrida del proceso real para CA-H22, CA-H20 y CA-H28.
async function correr(): Promise<Corrida> {
  const app = await levantarAppFalso(SECRETO_TEST);
  const hijo = spawn(process.execPath, [MAIN], {
    env: { ...process.env, PUERTO: '0', URL_APP: app.url, SECRETO_SERVICIOS: SECRETO_TEST }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  hijo.stderr.on('data', (t: Buffer) => { stderr += t.toString('utf8'); });
  const salio = new Promise<void>((resolver) => { hijo.once('exit', () => { resolver(); }); });
  try {
    const puerto = await new Promise<number>((resolver, rechazar) => {
      hijo.stdout.on('data', (t: Buffer) => {
        stdout += t.toString('utf8');
        const m = /^api-permisos escuchando en http:\/\/127\.0\.0\.1:(\d+)\n/.exec(stdout);
        if (m !== null) resolver(Number(m[1]));
      });
      hijo.once('exit', () => { rechazar(new Error('terminó antes de escuchar')); });
    });
    const url = `http://127.0.0.1:${puerto}`;
    const get = (ruta: string, headers?: Record<string, string>): Promise<Recibido> => pedir(puerto, { ruta, headers });
    const referencia = await get('/pedidos/P-9999/estado', usuario('beto'));
    const ana = await get('/pedidos/P-0003', usuario('ana'));
    const carla = await get('/pedidos/P-0004', usuario('carla'));
    const beto = await get('/pedidos/P-0003', usuario('beto'));
    const firmasEnviadas: string[] = [];
    const firmado = async (secreto: string): Promise<Record<string, string>> => {
      const f = await firmarPedido(secreto, 'GET', RUTA_HECHOS);
      firmasEnviadas.push(f);
      return { [CABECERA_FIRMA]: f };
    };
    const hechos = await get(RUTA_HECHOS, await firmado(SECRETO_TEST));
    const sinFirma = await get(RUTA_HECHOS);
    const incorrecto = await get(RUTA_HECHOS, await firmado('secreto-incorrecto'));
    const viejo = await get(RUTA_HECHOS, { 'x-secreto-servicio': SECRETO_TEST });
    const lecturaFuente = await fuenteHechosHttp({ url, secreto: SECRETO_TEST }).leerDesde(null);
    await app.cerrar();
    const caido = await get('/pedidos/P-0003', usuario('ana'));
    const hechosFinal = await get(RUTA_HECHOS, await firmado(SECRETO_TEST));
    for (let i = 0; i < 40 && !stderr.includes('falló la lectura de estado'); i++) await new Promise((r) => setTimeout(r, 50));
    return {
      stdout, stderr, lecturaFuente, firmasEnviadas, recibidasApp: app.recibidas,
      respuestas: { referencia, ana, carla, beto, hechos, sinFirma, incorrecto, viejo, caido, hechosFinal },
    };
  } finally {
    hijo.kill();
    await salio;
    await app.cerrar();
  }
}
let memo: Promise<Corrida> | undefined;
const corrida = (): Promise<Corrida> => (memo ??= correr());

function igualA404(r: Recibido, ref: Recibido, msg: string): void {
  assert.equal(r.status, ref.status, msg);
  assert.equal(r.cuerpo, ref.cuerpo, msg);
  assert.deepEqual(sinDate(r.crudos), sinDate(ref.crudos), msg);
  assert.ok(r.crudos.some(([n]) => n.toLowerCase() === 'date'), msg);
}

test('CA-H22: la API real contra un app falso: solicitante 200 sin contenido, responsable 200 con contenido, otro empleado 404, hechos con firma sí y sin firma 404, app caído 404', async () => {
  const c = await corrida();
  const r = c.respuestas;
  assert.equal(r.referencia.status, 404);
  assert.equal(r.referencia.cuerpo, CUERPO_404);

  assert.equal(r.ana.status, 200);
  assert.equal(r.ana.cuerpo, PRUEBA_A);

  assert.equal(r.carla.status, 200);
  const carla = JSON.parse(r.carla.cuerpo) as Record<string, unknown>;
  assert.deepEqual(Object.keys(carla).sort(), ['adjuntos', 'contenido', 'estado', 'falta', 'id', 'responsable']);
  assert.deepEqual(carla['contenido'], DETALLE_P0004.contenido);
  assert.deepEqual(carla['adjuntos'], DETALLE_P0004.adjuntos);

  igualA404(r.beto, r.referencia, 'otro empleado');

  assert.equal(r.hechos.status, 200);
  const lectura = JSON.parse(r.hechos.cuerpo) as { clase: string; hechos: { id: string; pedidoId: string; usuario: string | null; accion: string }[]; cursor: string };
  assert.equal(lectura.clase, 'ok');
  assert.deepEqual(lectura.hechos.map((h) => [h.id, h.usuario, h.pedidoId, h.accion]), [
    ['permisos:1', 'beto', 'P-9999', 'acceso_denegado'],
    ['permisos:2', 'ana', 'P-0003', 'acceso_permitido'],
    ['permisos:3', 'carla', 'P-0004', 'acceso_permitido'],
    ['permisos:4', 'beto', 'P-0003', 'acceso_denegado'],
  ]);
  assert.equal(lectura.cursor, 'permisos:4');
  igualA404(r.sinFirma, r.referencia, 'sin firma');
  igualA404(r.incorrecto, r.referencia, 'firma con otro secreto');
  igualA404(r.viejo, r.referencia, 'solo x-secreto-servicio');

  igualA404(r.caido, r.referencia, 'app caído');
  const lineas = c.stderr.split('\n').filter((l) => l.startsWith('api-permisos:'));
  assert.deepEqual(lineas, ['api-permisos: app no responde', 'api-permisos: falló la lectura de estado']);

  assert.ok(c.recibidasApp.length > 0);
  assert.ok(c.recibidasApp.every((x) => x.verificacion === 'valida'));
  assert.deepEqual(c.lecturaFuente, lectura);
});

test('CA-H20: ni el secreto ni las firmas aparecen en stdout, stderr, respuestas, headers ni hechos de la corrida completa', async () => {
  const c = await corrida();
  const firmas = [...c.firmasEnviadas, ...c.recibidasApp.map((x) => x.firma ?? '')];
  assert.ok(c.firmasEnviadas.length > 0 && c.recibidasApp.length > 0);
  const prohibidos = [SECRETO_TEST, ...firmas, ...firmas.map((f) => f.split('f=')[1] ?? '')];
  assert.ok(prohibidos.every((p) => p !== ''));
  const limpio = (texto: string, donde: string): void => {
    for (const p of prohibidos) assert.ok(!texto.includes(p), `${donde} contiene un valor secreto`);
  };
  limpio(c.stdout, 'stdout');
  limpio(c.stderr, 'stderr');
  for (const [nombre, r] of Object.entries(c.respuestas)) {
    limpio(r.cuerpo, `${nombre}: cuerpo`);
    for (const [n, v] of r.crudos) limpio(`${n}: ${v}`, `${nombre}: header ${n}`);
  }
  limpio(JSON.stringify(c.lecturaFuente), 'hechos por fuenteHechosHttp');
  const final = JSON.parse(c.respuestas.hechosFinal.cuerpo) as { hechos: unknown[] };
  assert.equal(final.hechos.length, 5);
});

test('CA-H28: ninguna request que recibe el app falso de la API real trae el secreto ni x-secreto-servicio', async () => {
  const c = await corrida();
  assert.ok(c.recibidasApp.length > 0);
  for (const x of c.recibidasApp) {
    const visto = `${x.crudos.join('\n')}\n${x.ruta}`.toLowerCase();
    assert.ok(!visto.includes(SECRETO_TEST), x.ruta);
    assert.ok(!visto.includes('x-secreto-servicio'), x.ruta);
  }
});
