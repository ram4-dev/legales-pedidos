import test from 'node:test';
import assert from 'node:assert/strict';
import { RUTA_PERSONAS, respuestaPersonas } from '../src/index.ts';

const CARLA = { id: 'carla', email: 'carla@x.test', nombre: 'Carla', rol: 'legales', tarea: 'plantilla' };
const LAURA = { id: 'laura', email: 'laura@x.test', nombre: 'Laura', rol: 'solicitante', area: 'compras' };
const BETO = { id: 'beto', email: 'beto@x.test', nombre: 'Beto', rol: 'empleado', area: 'otra' };
const IRENE = { id: 'irene', email: 'irene@x.test', nombre: 'Irene', rol: 'admin' };

test('RUTA_PERSONAS es interna', () => {
  assert.equal(RUTA_PERSONAS, '/interno/permisos/personas');
});

test('respuestaPersonas acepta los cuatro roles con sus claves exactas y copia clave por clave', () => {
  const v = respuestaPersonas({ clase: 'ok', personas: [CARLA, LAURA, BETO, IRENE] });
  assert.deepEqual(v, { clase: 'ok', personas: [CARLA, LAURA, BETO, IRENE] });
  assert.deepEqual(respuestaPersonas({ clase: 'ok', personas: [] }), { clase: 'ok', personas: [] });
});

test('respuestaPersonas rechaza claves de más, roles o tareas desconocidos, ids repetidos y formas inválidas', () => {
  const malas: unknown[] = [
    null, [], { clase: 'ok' }, { clase: 'otra', personas: [] }, { clase: 'ok', personas: [], extra: 1 },
    { clase: 'ok', personas: [{ ...CARLA, password: 'x' }] }, { clase: 'ok', personas: [{ ...CARLA, tarea: 'cocina' }] },
    { clase: 'ok', personas: [{ ...CARLA, rol: 'jefe' }] }, { clase: 'ok', personas: [{ ...LAURA, area: 'otra' }] },
    { clase: 'ok', personas: [{ ...IRENE, tarea: 'plantilla' }] }, { clase: 'ok', personas: [{ ...CARLA, email: 'sin-arroba' }] },
    { clase: 'ok', personas: [{ ...CARLA, id: '' }] }, { clase: 'ok', personas: [CARLA, CARLA] }, { clase: 'ok', personas: [BETO, { ...BETO, area: 'compras' }] },
  ];
  for (const m of malas) assert.equal(respuestaPersonas(m), undefined, JSON.stringify(m));
});
