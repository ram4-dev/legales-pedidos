import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cursor, numeroDeCursor, ORIGENES } from '../../src/contrato/index.ts';

test('CA-C11: cursor y numeroDeCursor van y vuelven', () => {
  assert.equal(cursor('intake', 7), 'intake:7');
  assert.equal(numeroDeCursor('intake', 'intake:7'), 7);
  for (const origen of ORIGENES) {
    for (const n of [1, 2, 10, 123456, Number.MAX_SAFE_INTEGER]) {
      assert.equal(numeroDeCursor(origen, cursor(origen, n)), n);
    }
  }
});

test('CA-C11: numeroDeCursor rechaza cursores mal formados o de otro origen', () => {
  const malos = [
    '', 'intake', 'intake:', 'intake:0', 'intake:-1', 'intake:1.5', 'intake:07', 'intake: 7', 'intake:7 ', 'intake:1e3',
    'intake:9007199254740992', 'intake:99999999999999999999', 'gestor:3', 'INTAKE:1',
  ];
  for (const c of malos) assert.equal(numeroDeCursor('intake', c), undefined, c);
  assert.equal(numeroDeCursor('gestor', 'gestor:3'), 3);
  assert.equal(numeroDeCursor('permisos', 'gestor:3'), undefined);
});

test('CA-C11: cursor lanza RangeError con n que no es entero ≥ 1', () => {
  for (const n of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => cursor('intake', n), RangeError, String(n));
  }
});
