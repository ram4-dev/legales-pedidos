import test from 'node:test';
import assert from 'node:assert/strict';
import { FICHAS } from '../../app/src/contrato/index.ts';
import { AVISOS_APP, lecturasHttp } from '../src/app-http.ts';
import { DETALLE_P0004 } from './ayudas.ts';
import { SECRETO_TEST, levantarAppFalso, urlCaida } from './app-falso.ts';
import type { ModoApp } from './app-falso.ts';

test('CA-H9: con app sano, ficha y detalle devuelven lo de app o undefined, cada request lleva una firma válida sin el secreto y no hay avisos', async () => {
  const app = await levantarAppFalso(SECRETO_TEST);
  try {
    const avisos: string[] = [];
    const { lectura, contenido } = lecturasHttp({ url: app.url, secreto: SECRETO_TEST, avisar: (l) => { avisos.push(l); } });
    assert.deepEqual(await lectura.ficha('P-0003'), FICHAS.en_triage);
    assert.equal(await lectura.ficha('P-9999'), undefined);
    assert.deepEqual(await contenido.detalle('P-0004'), DETALLE_P0004);
    assert.equal(await contenido.detalle('P-0003'), undefined);
    assert.equal(app.recibidas.length, 4);
    assert.ok(app.recibidas.every((r) => r.verificacion === 'valida' && r.metodo === 'GET'));
    assert.ok(app.recibidas.every((r) => !`${r.crudos.join('\n')}\n${r.ruta}`.includes(SECRETO_TEST)));
    assert.deepEqual(avisos, []);
  } finally {
    await app.cerrar();
  }
});

test('CA-H10: app caído, lento, que rechaza o fuera de contrato rechaza la lectura con un solo aviso fijo sin ID, URL ni secreto', async () => {
  const casos: readonly (readonly [string, ModoApp | 'caido' | 'secreto_malo', string, string])[] = [
    ['caído', 'caido', 'sin_respuesta', 'api-permisos: app no responde'],
    ['lento', 'lento', 'tiempo_agotado', 'api-permisos: app tardó de más'],
    ['cuerpo colgado', 'cuerpo_colgado', 'tiempo_agotado', 'api-permisos: app tardó de más'],
    ['500', 'error500', 'rechazado', 'api-permisos: app rechazó la consulta'],
    ['secreto distinto', 'secreto_malo', 'rechazado', 'api-permisos: app rechazó la consulta'],
    ['no es JSON', 'basura', 'fuera_de_contrato', 'api-permisos: respuesta de app fuera de contrato'],
    ['pedido ajeno', 'ajena', 'fuera_de_contrato', 'api-permisos: respuesta de app fuera de contrato'],
  ];
  for (const [d, modo, falla, aviso] of casos) {
    assert.equal(AVISOS_APP[falla as keyof typeof AVISOS_APP], aviso, d);
    const app = await levantarAppFalso(SECRETO_TEST);
    try {
      if (modo !== 'caido' && modo !== 'secreto_malo') app.modo = modo;
      const url = modo === 'caido' ? await urlCaida() : app.url;
      const secreto = modo === 'secreto_malo' ? 'otro-secreto-0000' : SECRETO_TEST;
      const avisos: string[] = [];
      const { lectura, contenido } = lecturasHttp({ url, secreto, tiempoMs: 200, avisar: (l) => { avisos.push(l); } });
      for (const [que, id, leer] of [['ficha', 'P-0003', () => lectura.ficha('P-0003')], ['detalle', 'P-0004', () => contenido.detalle('P-0004')]] as const) {
        avisos.length = 0;
        const error = await leer().then(() => undefined, (e: unknown) => e);
        assert.ok(error instanceof Error, `${d} ${que}: tiene que rechazar`);
        assert.deepEqual(avisos, [aviso], `${d} ${que}`);
        for (const salida of [error.message, ...avisos]) {
          for (const prohibido of [id, url, SECRETO_TEST, 'otro-secreto-0000', '127.0.0.1', '404', '500']) assert.ok(!salida.includes(prohibido), `${d} ${que}: «${salida}» contiene «${prohibido}»`);
        }
      }
    } finally {
      await app.cerrar();
    }
  }
});
