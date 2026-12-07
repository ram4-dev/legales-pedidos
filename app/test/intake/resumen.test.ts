import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumen } from '../../src/intake/resumen.ts';
import type { Reporte } from '../../src/intake/tipos.ts';

const metrica = { vp: 0, fp: 0, fn: 0, precision: 1, recall: 1 };

const base: Reporte = {
  mensajesLeidos: 0, erroresLectura: [], pedidos: [], fusiones: [], posiblesDuplicados: [],
  derivaciones: [], avisos: [], eventos: [],
  evaluacion: {
    duplicados: metrica,
    posiblesDuplicados: { esperados: 0, marcados: 0, coinciden: 0 },
    faltantesAlIngresar: metrica,
    pedidos: {
      esperados: 2, obtenidos: 2,
      diferencias: [
        { origen: 'm01@empresa.test', pedidoId: 'P-0001', problema: 'estado esperado incompleto, obtenido recibido' },
        { origen: 'chat:c09', problema: 'pedido faltante' },
      ],
    },
    erroresLectura: { esperados: 0, obtenidos: 0, coinciden: 0 },
  },
};

test('las diferencias de la evaluación se listan con origen, pedido opcional y problema', () => {
  const lineas = resumen(base).split('\n');
  const i = lineas.indexOf('  Pedidos: esperados 2, obtenidos 2, diferencias 2');
  assert.notEqual(i, -1);
  assert.equal(lineas[i + 1], '    - m01@empresa.test P-0001: estado esperado incompleto, obtenido recibido');
  assert.equal(lineas[i + 2], '    - chat:c09: pedido faltante');
});

test('sin evaluación se avisa que no se evalúa', () => {
  const texto = resumen({ ...base, evaluacion: null });
  assert.match(texto, /^0 mensajes, 0 pedidos$/m);
  assert.match(texto, /Sin esperado\.json: no se evalúa/);
});
