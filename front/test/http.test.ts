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

test('CA-F1: GET / sirve la interfaz compilada con CSP (nonce por respuesta) y nosniff; /assets sirve JS y CSS', async () => {
  const s = await levantar();
  try {
    const r = await pedir(s.puerto, { ruta: '/' });
    assert.equal(r.status, 200);
    assert.equal(r.cabeceras['content-type'], 'text/html; charset=utf-8');
    assert.equal(r.cabeceras['x-content-type-options'], 'nosniff');
    assert.equal(r.cabeceras['cache-control'], 'no-store');
    const csp = String(r.cabeceras['content-security-policy']);
    const nonce = /style-src 'self' 'nonce-([A-Za-z0-9+/=]+)'/.exec(csp)?.[1];
    assert.ok(nonce !== undefined, csp);
    assert.equal(
      csp,
      `default-src 'self'; script-src 'self'; style-src 'self' 'nonce-${nonce}'; connect-src 'self'; img-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
    );
    assert.match(r.texto, /<html lang="es">/);
    assert.match(r.texto, /name="viewport"/);
    assert.ok(r.texto.includes(`<meta name="csp-nonce" content="${nonce}">`));
    assert.doesNotMatch(r.texto, /<script(?![^>]*\bsrc=)/, 'sin scripts en línea');
    const otra = await pedir(s.puerto, { ruta: '/' });
    assert.notEqual(otra.cabeceras['content-security-policy'], csp, 'el nonce cambia en cada respuesta');
    const js = /<script type="module" crossorigin src="(\/assets\/[^"]+\.js)">/.exec(r.texto)?.[1];
    const css = /<link rel="stylesheet" crossorigin href="(\/assets\/[^"]+\.css)">/.exec(r.texto)?.[1];
    assert.ok(js !== undefined && css !== undefined, 'falta compilar: npm run build');
    const rjs = await pedir(s.puerto, { ruta: js });
    assert.equal(rjs.status, 200);
    assert.equal(rjs.cabeceras['content-type'], 'text/javascript; charset=utf-8');
    assert.equal(rjs.cabeceras['x-content-type-options'], 'nosniff');
    const rcss = await pedir(s.puerto, { ruta: css });
    assert.equal(rcss.status, 200);
    assert.equal(rcss.cabeceras['content-type'], 'text/css; charset=utf-8');
    assert.match(rcss.texto, /#1971c2/);
  } finally { await s.cerrar(); }
});

test('CA-F1: los estáticos rechazan .., %2e, otras extensiones, subcarpetas y src/servidor con el 404 único', async () => {
  const s = await levantar();
  try {
    for (const ruta of [
      '/assets/../servidor/http.ts', '/assets/%2e%2e/package.json', '/%2e%2e/package.json', '/assets/inexistente.js',
      '/assets/a/b.js', '/assets/', '/assets/x.ts', '/assets/x.html', '/navegador/app.ts', '/estilos.css',
      '/servidor/http.ts', '/src/servidor/http.ts', '/web/src/main.tsx', '/package.json', '/index.html', '/../package.json',
    ]) {
      const r = await pedir(s.puerto, { ruta });
      assert.equal(r.status, 404, ruta);
      assert.equal(r.texto, NO_ENCONTRADO, ruta);
    }
  } finally { await s.cerrar(); }
});
