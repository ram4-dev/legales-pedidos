import test from 'node:test';
import assert from 'node:assert/strict';
import { launch, request, freePort } from './helpers.ts';

const NOT_FOUND = '{"error":"not found"}';
const NO_SERVICE = `http://127.0.0.1:${await freePort()}`;

test('#33: anything other than /api/*, /requests/*, GET / or /assets gives the front single 404 without calling any service', async () => {
  const s = await launch(NO_SERVICE);
  try {
    for (const p of [
      { path: '/other' }, { path: '/api' }, { path: '/requests' }, { path: '/internal/requests/P-0001/summary' }, { path: '/internal/permissions/events' },
      { method: 'POST', path: '/', body: {} }, { method: 'DELETE', path: '/assets/x.js' }, { path: '/apix/users' },
    ]) {
      const r = await request(s.port, p);
      assert.equal(r.status, 404, JSON.stringify(p));
      assert.equal(r.text, NOT_FOUND);
      assert.equal(r.headers['content-type'], 'application/json; charset=utf-8');
    }
    assert.deepEqual(s.notices, []);
  } finally { await s.close(); }
});

test('CA-F1: GET / serves the built interface with CSP (nonce per response) and nosniff; /assets serves JS and CSS', async () => {
  const s = await launch(NO_SERVICE);
  try {
    const r = await request(s.port, { path: '/' });
    assert.equal(r.status, 200);
    assert.equal(r.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['cache-control'], 'no-store');
    const csp = String(r.headers['content-security-policy']);
    const nonce = /style-src 'self' 'nonce-([A-Za-z0-9+/=]+)'/.exec(csp)?.[1];
    assert.ok(nonce !== undefined, csp);
    assert.equal(
      csp,
      `default-src 'self'; script-src 'self'; style-src 'self' 'nonce-${nonce}'; connect-src 'self'; img-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
    );
    assert.match(r.text, /<html lang="en">/);
    assert.match(r.text, /name="viewport"/);
    assert.ok(r.text.includes(`<meta name="csp-nonce" content="${nonce}">`));
    assert.doesNotMatch(r.text, /<script(?![^>]*\bsrc=)/, 'no inline scripts');
    const other = await request(s.port, { path: '/' });
    assert.notEqual(other.headers['content-security-policy'], csp, 'the nonce changes on every response');
    const js = /<script type="module" crossorigin src="(\/assets\/[^"]+\.js)">/.exec(r.text)?.[1];
    const css = /<link rel="stylesheet" crossorigin href="(\/assets\/[^"]+\.css)">/.exec(r.text)?.[1];
    assert.ok(js !== undefined && css !== undefined, 'not built: npm run build');
    const rjs = await request(s.port, { path: js });
    assert.equal(rjs.status, 200);
    assert.equal(rjs.headers['content-type'], 'text/javascript; charset=utf-8');
    assert.equal(rjs.headers['x-content-type-options'], 'nosniff');
    const rcss = await request(s.port, { path: css });
    assert.equal(rcss.status, 200);
    assert.equal(rcss.headers['content-type'], 'text/css; charset=utf-8');
    assert.match(rcss.text, /#1971c2/);
  } finally { await s.close(); }
});

test('CA-F1: static files reject .., %2e, other extensions, subfolders and src/server with the single 404', async () => {
  const s = await launch(NO_SERVICE);
  try {
    for (const path of [
      '/assets/../server/http.ts', '/assets/%2e%2e/package.json', '/%2e%2e/package.json', '/assets/nonexistent.js',
      '/assets/a/b.js', '/assets/', '/assets/x.ts', '/assets/x.html', '/browser/app.ts', '/styles.css',
      '/server/http.ts', '/src/server/http.ts', '/web/src/main.tsx', '/package.json', '/index.html', '/../package.json',
    ]) {
      const r = await request(s.port, { path });
      assert.equal(r.status, 404, path);
      assert.equal(r.text, NOT_FOUND, path);
    }
  } finally { await s.close(); }
});

test('CA-U31: POST to /internal/permissions/visible, /access and /fields gives the front 404 without calling any service', async () => {
  const s = await launch(NO_SERVICE);
  try {
    for (const path of ['/internal/permissions/visible', '/internal/permissions/access', '/internal/permissions/fields']) {
      for (const p of [{ method: 'POST', path }, { method: 'POST', path, body: { query: 'x' } }]) {
        const r = await request(s.port, p);
        assert.equal(r.status, 404, JSON.stringify(p));
        assert.equal(r.text, NOT_FOUND, JSON.stringify(p));
      }
    }
    assert.deepEqual(s.notices, []);
  } finally { await s.close(); }
});
