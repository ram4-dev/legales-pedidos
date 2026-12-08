import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overview } from '../../src/intake/overview.ts';
import type { Report } from '../../src/intake/types.ts';

const metric = { vp: 0, fp: 0, fn: 0, precision: 1, recall: 1 };

const base: Report = {
  readMessages: 0, readErrors: [], requests: [], merges: [], possibleDuplicates: [],
  referrals: [], events: [],
  evaluation: {
    duplicates: metric,
    possibleDuplicates: { expected: 0, marked: 0, match: 0 },
    missingAtEntry: metric,
    requests: {
      expected: 2, obtained: 2,
      differences: [
        { source: 'm01@empresa.test', requestId: 'P-0001', problem: 'estado esperado incompleto, obtenido recibido' },
        { source: 'chat:c09', problem: 'pedido faltante' },
      ],
    },
    readErrors: { expected: 0, obtained: 0, match: 0 },
  },
};

test('las diferencias de la evaluación se listan con origen, pedido opcional y problema', () => {
  const lines = overview(base).split('\n');
  const i = lines.indexOf('  Pedidos: esperados 2, obtenidos 2, diferencias 2');
  assert.notEqual(i, -1);
  assert.equal(lines[i + 1], '    - m01@empresa.test P-0001: estado esperado incompleto, obtenido recibido');
  assert.equal(lines[i + 2], '    - chat:c09: pedido faltante');
});

test('sin evaluación se avisa que no se evalúa', () => {
  const text = overview({ ...base, evaluation: null });
  assert.match(text, /^0 mensajes, 0 pedidos$/m);
  assert.match(text, /Sin esperado\.json: no se evalúa/);
});
