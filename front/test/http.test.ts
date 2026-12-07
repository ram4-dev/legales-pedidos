import test from 'node:test';
import assert from 'node:assert/strict';
import { levantar, pedir, puertoLibre } from './ayudas.ts';

const NO_ENCONTRADO = '{"error":"no encontrado"}';
const SIN_SERVICIO = `http://127.0.0.1:${await puertoLibre()}`;

test('#33: lo que no es /api/*, /pedidos/*, GET / ni /assets da el 404 único del front sin llamar a ningún servicio', async () => {
  const s = await levantar(SIN_SERVICIO, SIN_SERVICIO);
  try {
    for (const p of [
      { ruta: '/otra' }, { ruta: '/api' }, { ruta: '/pedidos' }, { ruta: '/interno/pedidos/P-0001/ficha' }, { ruta: '/interno/permisos/hechos' },
      { metodo: 'POST', ruta: '/', cuerpo: {} }, { metodo: 'DELETE', ruta: '/assets/x.js' }, { ruta: '/apix/usuarios' },
    ]) {
      const r = await pedir(s.puerto, p);
      assert.equal(r.status, 404, JSON.stringify(p));
      assert.equal(r.texto, NO_ENCONTRADO);
      assert.equal(r.cabeceras['content-type'], 'application/json; charset=utf-8');
    }
    assert.deepEqual(s.avisos, []);
  } finally { await s.cerrar(); }
});

test('CA-F1: GET / sirve la interfaz compilada con CSP (nonce por respuesta) y nosniff; /assets sirve JS y CSS', async () => {
  const s = await levantar(SIN_SERVICIO, SIN_SERVICIO);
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
  const s = await levantar(SIN_SERVICIO, SIN_SERVICIO);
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

test('CA-U31: POST a /interno/permisos/visibles y /interno/permisos/acceso da el 404 del front sin llamar a ningún servicio', async () => {
  const s = await levantar(SIN_SERVICIO, SIN_SERVICIO);
  try {
    for (const ruta of ['/interno/permisos/visibles', '/interno/permisos/acceso']) {
      for (const p of [{ metodo: 'POST', ruta }, { metodo: 'POST', ruta, cuerpo: { consulta: 'x' } }]) {
        const r = await pedir(s.puerto, p);
        assert.equal(r.status, 404, JSON.stringify(p));
        assert.equal(r.texto, NO_ENCONTRADO, JSON.stringify(p));
      }
    }
    assert.deepEqual(s.avisos, []);
  } finally { await s.cerrar(); }
});
