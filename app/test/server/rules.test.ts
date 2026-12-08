import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const SERVER = new URL('../../src/server/', import.meta.url);
const APP_SRC = new URL('../../src/', import.meta.url);
const files = (dir: URL): { name: string; text: string }[] => readdirSync(dir, { recursive: true, encoding: 'utf8' })
  .filter((n) => n.endsWith('.ts')).sort().map((name) => ({ name, text: readFileSync(new URL(name, dir), 'utf8') }));

test('#33: un solo .listen( en src/servidor, en http.ts, con 127.0.0.1', () => {
  const withIt = files(SERVER).filter(({ text }) => text.includes('.listen('));
  assert.deepEqual(withIt.map((f) => f.name), ['http.ts']);
  assert.match(withIt[0]?.text ?? '', /\.listen\([^)]*'127\.0\.0\.1'/);
});

// consulta.ts es la consulta de un pedido: lee el detalle del Gestor solo después de que permisos dejó ver contenido o adjuntos.
test('CA-F33: en src/servidor solo consulta.ts lee .campos, y solo ficha.ts (los de un mensaje) y consulta.ts leen .adjuntos', () => {
  assert.deepEqual(files(SERVER).filter(({ text }) => /\.fields\b/.test(text)).map((f) => f.name), ['query.ts']);
  assert.deepEqual(files(SERVER).filter(({ text }) => /\.attachments\b/.test(text)).map((f) => f.name), ['query.ts', 'summary.ts']);
  const query = readFileSync(new URL('query.ts', SERVER), 'utf8');
  assert.match(query, /const a = await authorize\(id, user, d\);\n  if \(a === undefined\) return undefined;[\s\S]*await d\.content\.detail\(id\)/);
});

test('Los pedidos se consultan al Gestor: src/servidor no lee el resultado del Intake', () => {
  for (const { name, text } of files(SERVER)) assert.doesNotMatch(text, /readResult/, name);
});

test('CA-F32: src/servidor no usa console. ni any, TODO, enum, namespace', () => {
  assert.ok(files(SERVER).length >= 7);
  for (const { name, text } of files(SERVER)) {
    for (const re of [/\bconsole\./, /\bany\b/, /TODO/, /\benum\b/, /\bnamespace\b/]) assert.doesNotMatch(text, re, `${name}: ${String(re)}`);
  }
});

test('#33: nada de app/src importa de api-permisos/ ni de front/', () => {
  for (const { name, text } of files(APP_SRC)) {
    for (const m of text.matchAll(/\bfrom\s+'([^']+)'|\bimport\s*\(\s*'([^']+)'/g)) {
      assert.doesNotMatch(m[1] ?? m[2] ?? '', /(^|\/)(permissions-api|front)\//, name);
    }
  }
});

// Lo que va entre los paréntesis de cada enSerie( en circuito.ts, contando paréntesis.
function insideInSeries(text: string): string[] {
  const segments: string[] = [];
  for (const m of text.matchAll(/\binSeries\(/g)) {
    let open = 0;
    for (let i = m.index + 'inSeries'.length; i < text.length; i++) {
      if (text[i] === '(') open++;
      else if (text[i] === ')' && --open === 0) { segments.push(text.slice(m.index, i + 1)); break; }
    }
  }
  return segments;
}

test('#33: en circuito.ts nada dentro de enSerie( llama a otro servicio (espejo, fetch, permisos)', () => {
  const segments = insideInSeries(readFileSync(new URL('circuit.ts', SERVER), 'utf8'));
  assert.ok(segments.length >= 15, `encontró ${segments.length} tramos`);
  for (const t of segments) {
    assert.match(t, /\)$/);
    for (const re of [/\bupdate\((?!p\.content\))/, /\bfetch\(/, /\bcallInternal\(/, /\bo\.permissions\b/, /\bmirror\b/, /\bdecider\b/]) assert.doesNotMatch(t, re, t.slice(0, 80));
  }
});

test('CA-U28: app/src fuera de contrato/ no menciona camposVisibles, rolSobre, QUE_VE, decidirVisibles ni puedeAcceder', () => {
  const outside = files(APP_SRC).filter(({ name }) => !name.replaceAll('\\', '/').startsWith('contract/'));
  assert.ok(outside.length >= 20, `encontró ${outside.length} archivos`);
  for (const { name, text } of outside) {
    for (const word of ['visibleFields', 'roleOn', 'WHAT_SEES', 'decideVisible', 'canAccess']) {
      assert.doesNotMatch(text, new RegExp(`\\b${word}\\b`), `${name}: ${word}`);
    }
  }
});

test('CA-U29: main.ts arma el decisor con decisorHttp sobre el mismo destino que fuenteHechosHttp', () => {
  const main = readFileSync(new URL('main.ts', SERVER), 'utf8');
  assert.match(main, /httpEventSource\(e\.permissions\)/);
  assert.match(main, /decider:\s*httpDecider\(e\.permissions\b/);
});
