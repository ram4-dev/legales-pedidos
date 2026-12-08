import test from 'node:test';
import assert from 'node:assert/strict';
import { PEOPLE_PATH, peopleResponse } from '../src/index.ts';

const CARLA = { id: 'carla', email: 'carla@x.test', name: 'Carla', role: 'legal', task: 'template' };
const LAURA = { id: 'laura', email: 'laura@x.test', name: 'Laura', role: 'requester', area: 'purchasing' };
const BETO = { id: 'beto', email: 'beto@x.test', name: 'Beto', role: 'employee', area: 'other' };
const IRENE = { id: 'irene', email: 'irene@x.test', name: 'Irene', role: 'admin' };

test('RUTA_PERSONAS es interna', () => {
  assert.equal(PEOPLE_PATH, '/internal/permissions/people');
});

test('respuestaPersonas acepta los cuatro roles con sus claves exactas y copia clave por clave', () => {
  const v = peopleResponse({ kind: 'ok', people: [CARLA, LAURA, BETO, IRENE] });
  assert.deepEqual(v, { kind: 'ok', people: [CARLA, LAURA, BETO, IRENE] });
  assert.deepEqual(peopleResponse({ kind: 'ok', people: [] }), { kind: 'ok', people: [] });
});

test('respuestaPersonas rechaza claves de más, roles o tareas desconocidos, ids repetidos y formas inválidas', () => {
  const bad: unknown[] = [
    null, [], { kind: 'ok' }, { kind: 'other', people: [] }, { kind: 'ok', people: [], extra: 1 },
    { kind: 'ok', people: [{ ...CARLA, password: 'x' }] }, { kind: 'ok', people: [{ ...CARLA, task: 'cocina' }] },
    { kind: 'ok', people: [{ ...CARLA, role: 'boss' }] }, { kind: 'ok', people: [{ ...LAURA, area: 'other' }] },
    { kind: 'ok', people: [{ ...IRENE, task: 'template' }] }, { kind: 'ok', people: [{ ...CARLA, email: 'no-at' }] },
    { kind: 'ok', people: [{ ...CARLA, id: '' }] }, { kind: 'ok', people: [CARLA, CARLA] }, { kind: 'ok', people: [BETO, { ...BETO, area: 'purchasing' }] },
  ];
  for (const m of bad) assert.equal(peopleResponse(m), undefined, JSON.stringify(m));
});
