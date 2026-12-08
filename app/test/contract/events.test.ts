import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cursor, cursorNumber, SOURCES } from '../../src/contract/index.ts';

test('CA-C11: cursor and cursorNumber round-trip', () => {
  assert.equal(cursor('intake', 7), 'intake:7');
  assert.equal(cursorNumber('intake', 'intake:7'), 7);
  for (const source of SOURCES) {
    for (const n of [1, 2, 10, 123456, Number.MAX_SAFE_INTEGER]) {
      assert.equal(cursorNumber(source, cursor(source, n)), n);
    }
  }
});

test('CA-C11: cursorNumber rejects malformed cursors or cursors from another source', () => {
  const bad = [
    '', 'intake', 'intake:', 'intake:0', 'intake:-1', 'intake:1.5', 'intake:07', 'intake: 7', 'intake:7 ', 'intake:1e3',
    'intake:9007199254740992', 'intake:99999999999999999999', 'manager:3', 'INTAKE:1',
  ];
  for (const c of bad) assert.equal(cursorNumber('intake', c), undefined, c);
  assert.equal(cursorNumber('manager', 'manager:3'), 3);
  assert.equal(cursorNumber('permissions', 'manager:3'), undefined);
});

test('CA-C11: cursor throws RangeError when n is not an integer ≥ 1', () => {
  for (const n of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => cursor('intake', n), RangeError, String(n));
  }
});
