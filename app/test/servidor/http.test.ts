import test from 'node:test';
import assert from 'node:assert/strict';
import { USUARIOS } from '../../src/contrato/index.ts';
import { levantar, pedir } from './ayudas.ts';

const NO_ENCONTRADO = '{"error":"no encontrado"}';

test('CA-F4: GET /api/usuarios lista las 11 identidades con claves exactas y sin email', async () => {
  const s = await levantar();
  try {
    const r = await pedir(s.puerto, { ruta: '/api/usuarios' });
    assert.equal(r.status, 200);
    assert.match(String(r.cabeceras['content-type']), /^application\/json; charset=utf-8$/);
    assert.equal(r.cabeceras['cache-control'], 'no-store');
    const lista = JSON.parse(r.texto) as Record<string, unknown>[];
    assert.equal(lista.length, 11);
    assert.deepEqual(lista.map((u) => u['id']), USUARIOS.map((u) => u.id));
    for (const u of lista) {
      const esperadas = u['rol'] === 'legales' ? ['id', 'nombre', 'rol', 'tarea'] : ['id', 'nombre', 'rol'];
      assert.deepEqual(Object.keys(u).sort(), esperadas.sort(), String(u['id']));
    }
    assert.doesNotMatch(r.texto, /@|email/);
    assert.deepEqual(lista.find((u) => u['id'] === 'carla'), { id: 'carla', nombre: 'Carla Ríos', rol: 'legales', tarea: 'plantilla' });
    assert.equal(lista.find((u) => u['id'] === 'irene')?.['rol'], 'admin');
  } finally { await s.cerrar(); }
});

test('CA-F4: una ruta /api/* con X-User ausente, repetido, en mayúsculas o desconocido da el mismo 404 único', async () => {
  const s = await levantar();
  try {
    const rutas = ['/api/mis-pedidos', '/api/legales/tablero', '/api/auditoria', '/api/inexistente'];
    const casos: (string | readonly string[] | undefined)[] = [undefined, ['laura', 'laura'], 'Ana', 'ANA', 'desconocido', ''];
    for (const ruta of rutas) {
      for (const xUser of casos) {
        const r = await pedir(s.puerto, xUser === undefined ? { ruta } : { ruta, xUser });
        assert.equal(r.status, 404, `${ruta} ${JSON.stringify(xUser)}`);
        assert.equal(r.texto, NO_ENCONTRADO);
        assert.equal(r.cabeceras['content-type'], 'application/json; charset=utf-8');
      }
    }
  } finally { await s.cerrar(); }
});

test('CA-F4: otro método u otra ruta dan el 404 único, incluso con identidad válida', async () => {
  const s = await levantar();
  try {
    for (const p of [
      { metodo: 'POST', ruta: '/api/usuarios' },
      { metodo: 'DELETE', ruta: '/api/usuarios' },
      { ruta: '/api/usuarios/x' },
      { ruta: '/otra' },
      { ruta: '/api/cosa', xUser: 'laura' },
      { metodo: 'POST', ruta: '/', cuerpo: {} },
    ]) {
      const r = await pedir(s.puerto, p);
      assert.equal(r.status, 404, JSON.stringify(p));
      assert.equal(r.texto, NO_ENCONTRADO);
    }
  } finally { await s.cerrar(); }
});

test('app no sirve la interfaz ni la API de permisos: /, /assets y /pedidos/* dan el 404 único', async () => {
  const s = await levantar();
  try {
    for (const ruta of ['/', '/assets/index.js', '/pedidos/P-0001/estado', '/pedidos/P-0001', '/index.html']) {
      const r = await pedir(s.puerto, { ruta, xUser: 'laura' });
      assert.equal(r.status, 404, ruta);
      assert.equal(r.texto, NO_ENCONTRADO, ruta);
    }
  } finally { await s.cerrar(); }
});
