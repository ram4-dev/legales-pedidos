import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { CABECERA_FIRMA, RUTA_CAMPOS, RUTA_HECHOS, RUTA_PERSONAS, firmarPedido, lecturaHechosPermisos, respuestaCampos, respuestaPersonas } from '../../contrato/src/index.ts';
import { FICHAS, SECRETO_TEST, depsFicticias, leerFirmado, levantar, pedir, preguntar } from './ayudas.ts';

const MAIN = new URL('../src/main.ts', import.meta.url).pathname;
const CUERPO_404 = '{"error":"no encontrado"}';

// El proceso real con solo PUERTO y SECRETO_SERVICIOS: no conoce a app, app le pregunta.
test('npm start con el secreto arranca, imprime la URL, decide por /interno/permisos/campos y da sus hechos; el secreto y las firmas no salen por ningún lado', async () => {
  const hijo = spawn(process.execPath, [MAIN], { env: { ...process.env, PUERTO: '0', SECRETO_SERVICIOS: SECRETO_TEST }, stdio: ['ignore', 'pipe', 'pipe'] });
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
    const campos = async (usuario: string, pedidoId: string, ficha: unknown): Promise<unknown> =>
      respuestaCampos(JSON.parse((await preguntar(puerto, RUTA_CAMPOS, { usuario, pedidoId, ficha })).cuerpo))?.campos;
    assert.deepEqual(await campos('ana', 'P-0003', FICHAS.en_triage), ['estado', 'responsable', 'falta']);
    assert.deepEqual(await campos('beto', 'P-0003', FICHAS.en_triage), []);
    assert.deepEqual(await campos('beto', 'P-9999', null), []);
    const personas = respuestaPersonas(JSON.parse((await leerFirmado(puerto, RUTA_PERSONAS)).cuerpo));
    assert.ok(personas !== undefined && personas.personas.some((p) => p.id === 'carla' && p.rol === 'legales'));
    const publica = await pedir(puerto, { ruta: '/pedidos/P-0003/estado', headers: { 'x-user': 'ana' } });
    assert.deepEqual([publica.status, publica.cuerpo], [404, CUERPO_404]);
    const firma = await firmarPedido(SECRETO_TEST, 'GET', RUTA_HECHOS);
    const crudo = await pedir(puerto, { ruta: RUTA_HECHOS, headers: { [CABECERA_FIRMA]: firma } });
    const l = lecturaHechosPermisos(JSON.parse(crudo.cuerpo));
    assert.ok(l?.clase === 'ok');
    assert.deepEqual(l.hechos.map((h) => ('pedidoId' in h ? [h.pedidoId, h.usuario, h.accion] : [])), [
      ['P-0003', 'ana', 'acceso_permitido'], ['P-0003', 'beto', 'acceso_denegado'], ['P-9999', 'beto', 'acceso_denegado'],
    ]);
    const visto = [stdout, stderr, publica.cuerpo, crudo.cuerpo, JSON.stringify(publica.crudos), JSON.stringify(crudo.crudos)].join('\n');
    for (const prohibido of [SECRETO_TEST, firma]) assert.ok(!visto.includes(prohibido), prohibido);
  } finally {
    hijo.kill();
    await salio;
  }
});

test('CA-P4: con PUERTO inválido termina con código 1 y un mensaje fijo, sin escuchar', () => {
  for (const p of ['abc', '65536', '-1', '']) {
    const r = spawnSync(process.execPath, [MAIN], { env: { ...process.env, PUERTO: p }, encoding: 'utf8', timeout: 10000 });
    assert.equal(r.status, 1, p);
    assert.equal(r.stderr.trim(), 'api-permisos: PUERTO inválido', p);
    assert.equal(r.stdout, '', p);
  }
});

test('CA-P20: escuchar abre el puerto solo en 127.0.0.1', async () => {
  const s = await levantar(depsFicticias().deps);
  try {
    assert.equal((s.servidor.address() as AddressInfo).address, '127.0.0.1');
  } finally { await s.cerrar(); }
});
