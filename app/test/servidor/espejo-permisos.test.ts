import test from 'node:test';
import assert from 'node:assert/strict';
import { cursor, numeroDeCursor } from '../../src/contrato/index.ts';
import type { FuenteHechos, HechoPermisos } from '../../src/contrato/index.ts';
import { crearEspejo } from '../../src/servidor/espejo-permisos.ts';

const hecho = (n: number): HechoPermisos => ({
  id: cursor('permisos', n), origen: 'permisos', en: `2026-12-06T12:00:0${n}.000Z`, pedidoId: 'P-0001', usuario: 'laura', accion: 'acceso_permitido',
});

// Como la API de permisos: solo agrega, y un cursor posterior al último no vale. Cada lectura tarda un poco.
function remota(): { hechos: HechoPermisos[]; fuente: FuenteHechos<HechoPermisos> } {
  const hechos: HechoPermisos[] = [];
  return {
    hechos,
    fuente: {
      leerDesde: async (desde) => {
        await new Promise((r) => setTimeout(r, 10));
        const n = desde === null ? 0 : numeroDeCursor('permisos', desde);
        if (n === undefined || n > hechos.length) return { clase: 'cursor_invalido' };
        const nuevos = hechos.slice(n);
        return { clase: 'ok', hechos: nuevos, cursor: nuevos.at(-1)?.id ?? desde };
      },
    },
  };
}

test('#33: el espejo copia cada hecho una vez, aunque se actualice varias veces a la vez', async () => {
  const r = remota();
  r.hechos.push(hecho(1), hecho(2));
  const e = crearEspejo(r.fuente);
  assert.deepEqual(await e.fuente.leerDesde(null), { clase: 'ok', hechos: [], cursor: null });
  await Promise.all([e.actualizar(), e.actualizar(), e.actualizar()]);
  r.hechos.push(hecho(3));
  await Promise.all([e.actualizar(), e.actualizar()]);
  assert.deepEqual(await e.fuente.leerDesde(null), { clase: 'ok', hechos: [hecho(1), hecho(2), hecho(3)], cursor: 'permisos:3' });
});

test('#33: el espejo lee como la API de permisos: desde el principio, después de un hecho conocido, o cursor_invalido', async () => {
  const r = remota();
  r.hechos.push(hecho(1), hecho(2));
  const e = crearEspejo(r.fuente);
  await e.actualizar();
  assert.deepEqual(await e.fuente.leerDesde('permisos:1'), { clase: 'ok', hechos: [hecho(2)], cursor: 'permisos:2' });
  assert.deepEqual(await e.fuente.leerDesde('permisos:2'), { clase: 'ok', hechos: [], cursor: 'permisos:2' });
  for (const desconocido of ['permisos:3', 'intake:1', 'otro']) {
    assert.deepEqual(await e.fuente.leerDesde(desconocido), { clase: 'cursor_invalido' }, desconocido);
  }
});

test('#33: si la API de permisos responde cursor_invalido (por ejemplo, se reinició), actualizar rechaza', async () => {
  const r = remota();
  r.hechos.push(hecho(1), hecho(2));
  const e = crearEspejo(r.fuente);
  await e.actualizar();
  r.hechos.length = 0;
  await assert.rejects(e.actualizar());
  assert.deepEqual(await e.fuente.leerDesde(null), { clase: 'ok', hechos: [hecho(1), hecho(2)], cursor: 'permisos:2' });
});
