import test from 'node:test';
import assert from 'node:assert/strict';
import { USUARIOS } from '../../app/src/contrato/index.ts';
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

test('CA-F1: GET / sirve la interfaz con CSP y nosniff; /estilos.css sirve CSS', async () => {
  const s = await levantar();
  try {
    const r = await pedir(s.puerto, { ruta: '/' });
    assert.equal(r.status, 200);
    assert.equal(r.cabeceras['content-type'], 'text/html; charset=utf-8');
    assert.equal(r.cabeceras['x-content-type-options'], 'nosniff');
    assert.equal(r.cabeceras['cache-control'], 'no-store');
    assert.equal(
      r.cabeceras['content-security-policy'],
      "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    assert.match(r.texto, /<html lang="es">/);
    assert.match(r.texto, /name="viewport"/);
    assert.match(r.texto, /data-testid="mensaje-global"[^>]*aria-live="polite"|aria-live="polite"[^>]*data-testid="mensaje-global"/);
    assert.match(r.texto, /<script type="module" src="\/navegador\/app\.ts">/);
    const css = await pedir(s.puerto, { ruta: '/estilos.css' });
    assert.equal(css.status, 200);
    assert.equal(css.cabeceras['content-type'], 'text/css; charset=utf-8');
    assert.equal(css.cabeceras['x-content-type-options'], 'nosniff');
    assert.match(css.texto, /#1971c2/);
  } finally { await s.cerrar(); }
});

test('CA-F4: /navegador/<nombre>.ts se sirve como JavaScript sin tipos', async () => {
  const s = await levantar();
  try {
    for (const nombre of ['app', 'api', 'dom', 'textos', 'simulador', 'pedidos', 'legales', 'transversales']) {
      const r = await pedir(s.puerto, { ruta: `/navegador/${nombre}.ts` });
      assert.equal(r.status, 200, nombre);
      assert.equal(r.cabeceras['content-type'], 'text/javascript; charset=utf-8');
      assert.equal(r.cabeceras['x-content-type-options'], 'nosniff');
      assert.doesNotMatch(r.texto, /\bimport type\b|:\s*(string|number|boolean)\b|\binterface\b/, nombre);
    }
    const app = await pedir(s.puerto, { ruta: '/navegador/app.ts' });
    assert.match(app.texto, /from '\.\/api\.ts'/);
  } finally { await s.cerrar(); }
});

test('CA-F1: los estáticos rechazan .., %2e, .js, subcarpetas y src/servidor con el 404 único', async () => {
  const s = await levantar();
  try {
    for (const ruta of [
      '/navegador/../servidor/http.ts', '/navegador/%2e%2e/servidor/http.ts', '/%2e%2e/package.json', '/navegador/%61pp.ts',
      '/navegador/x.js', '/navegador/app.js', '/navegador/App.ts', '/navegador/inexistente.ts', '/navegador/a/b.ts', '/navegador/',
      '/servidor/http.ts', '/src/servidor/http.ts', '/src/navegador/app.ts', '/package.json', '/index.html', '/../package.json',
    ]) {
      const r = await pedir(s.puerto, { ruta });
      assert.equal(r.status, 404, ruta);
      assert.equal(r.texto, NO_ENCONTRADO, ruta);
    }
  } finally { await s.cerrar(); }
});
