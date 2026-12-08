import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { RUTA_ACCESO, RUTA_CAMPOS, RUTA_VISIBLES, TIEMPO_MAXIMO_MS, decisorHttp, fuenteHechosHttp } from '../../src/contrato/index.ts';
import { iniciar } from '../../src/servidor/http.ts';
import { T_INC, T_RESP, accion, mandar, nuevoSecreto, pedir, relojFijo, subir } from './ayudas.ts';
import type { Respuesta } from './ayudas.ts';
import { DIRECTORIO } from '../permisos-falso.ts';

// Algo que necesita la cola de app: si la operación que espera a permisos la tuviera tomada, esto esperaría hasta el tiempo máximo.
const usarLaCola = (puerto: number): Promise<Respuesta> => pedir(puerto, { ruta: '/api/simulador/enviados', xUser: 'laura' });

// Una API de permisos falsa: antes de dar sus hechos, le pide a app algo que usa la cola.
test('#33: una operación que espera a permisos no tiene tomada la cola: otro pedido a app sale sin esperar', async () => {
  const secreto = nuevoSecreto();
  let puertoApp = 0;
  const fichas: { readonly llamada: Respuesta; readonly ms: number }[] = [];
  const falsa = createServer((req, res) => {
    void (async () => {
      if (req.url?.startsWith('/interno/permisos/hechos') === true) {
        const t0 = performance.now();
        const llamada = await usarLaCola(puertoApp);
        fichas.push({ llamada, ms: performance.now() - t0 });
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ clase: 'ok', hechos: [], cursor: null }));
    })();
  });
  await new Promise<void>((r) => falsa.listen(0, '127.0.0.1', r));
  const urlPermisos = `http://127.0.0.1:${(falsa.address() as AddressInfo).port}`;
  const s = await iniciar({ personas: DIRECTORIO, puerto: 0, reloj: relojFijo(), avisar: () => {}, permisos: fuenteHechosHttp({ url: urlPermisos, secreto }), decisor: decisorHttp({ url: urlPermisos, secreto }) });
  puertoApp = s.puerto;
  try {
    assert.equal((await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC })).json['pedidoId'], 'P-0001');
    for (const ruta of ['/api/auditoria', '/api/metricas']) {
      const antes = fichas.length;
      const t0 = performance.now();
      const r = await pedir(s.puerto, { ruta, xUser: 'irene' });
      const ms = performance.now() - t0;
      assert.equal(r.status, 200, ruta);
      assert.ok(ms < TIEMPO_MAXIMO_MS / 2, `${ruta}: ${Math.round(ms)} ms`);
      assert.equal(fichas.length, antes + 1, ruta);
      const f = fichas.at(-1);
      assert.ok(f !== undefined && f.ms < TIEMPO_MAXIMO_MS / 2, `${ruta}: el otro pedido tardó ${Math.round(f?.ms ?? 0)} ms`);
      assert.equal(f.llamada.status, 200, ruta);
    }
  } finally {
    await s.cerrar();
    await new Promise<void>((r) => falsa.close(() => r()));
  }
});

test('CA-U27: tablero, mis pedidos, adjunto, entrega y la consulta de un pedido esperan a permisos sin tener tomada la cola: otro pedido a app sale sin esperar', async () => {
  const secreto = nuevoSecreto();
  let puertoApp = 0;
  const fichas: { readonly llamada: Respuesta; readonly ms: number }[] = [];
  const falsa = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      void (async () => {
        const t0 = performance.now();
        const llamada = await usarLaCola(puertoApp);
        fichas.push({ llamada, ms: performance.now() - t0 });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(req.url === RUTA_VISIBLES ? '{"clase":"ok","visibles":[]}' : req.url === RUTA_ACCESO ? '{"clase":"denegado"}'
          : req.url === RUTA_CAMPOS ? '{"clase":"ok","campos":[]}' : '{}');
      })();
    });
  });
  await new Promise<void>((r) => falsa.listen(0, '127.0.0.1', r));
  const urlPermisos = `http://127.0.0.1:${(falsa.address() as AddressInfo).port}`;
  const s = await iniciar({
    personas: DIRECTORIO,
    puerto: 0, reloj: relojFijo(), avisar: () => {}, permisos: fuenteHechosHttp({ url: urlPermisos, secreto }), decisor: decisorHttp({ url: urlPermisos, secreto }),
  });
  puertoApp = s.puerto;
  try {
    const a = await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
    assert.equal(a.json['pedidoId'], 'P-0001');
    await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_RESP, respondeA: a.json['mensaje'] });
    assert.equal((await subir(s.puerto, 'carla', 'cola-1', 'P-0001', 'borrador')).status, 200);
    assert.equal((await accion(s.puerto, 'carla', 'cola-2', 'marcar_listo', 'P-0001')).status, 200);
    const pantallas: readonly (readonly [string, string, string])[] = [
      ['tablero', '/api/legales/tablero', 'carla'], ['mis pedidos', '/api/mis-pedidos', 'laura'],
      ['adjunto', '/api/adjuntos/P-0001/0', 'carla'], ['entrega', '/api/entregas/P-0001', 'laura'],
      ['estado', '/pedidos/P-0001/estado', 'laura'], ['pedido', '/pedidos/P-0001', 'carla'],
    ];
    for (const [nombre, ruta, u] of pantallas) {
      const antes = fichas.length;
      const t0 = performance.now();
      const r = await pedir(s.puerto, { ruta, xUser: u });
      const ms = performance.now() - t0;
      assert.ok(r.status === 200 || r.status === 404, nombre);
      assert.ok(ms < TIEMPO_MAXIMO_MS / 2, `${nombre}: ${Math.round(ms)} ms`);
      assert.equal(fichas.length, antes + 1, nombre);
      const f = fichas.at(-1);
      assert.ok(f !== undefined && f.ms < TIEMPO_MAXIMO_MS / 2, `${nombre}: el otro pedido tardó ${Math.round(f?.ms ?? 0)} ms`);
      assert.equal(f.llamada.status, 200, nombre);
    }
  } finally {
    await s.cerrar();
    await new Promise<void>((r) => falsa.close(() => r()));
  }
});
