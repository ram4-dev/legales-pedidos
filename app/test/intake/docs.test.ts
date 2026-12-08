import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP, SRC_INTAKE } from './test-paths.ts';

const read = (path: string) => readFileSync(path, 'utf8');

test('CA-S5: el .gitignore raíz ignora *.sqlite, *.sqlite-*, *.db y *.db-*', () => {
  const lines = read(join(APP, '..', '.gitignore')).split(/\r?\n/).map((l) => l.trim());
  for (const pattern of ['*.sqlite', '*.sqlite-*', '*.db', '*.db-*']) {
    assert.ok(lines.includes(pattern), `falta ${pattern}`);
  }
});

test('CA-S19: el README documenta INTAKE_BASE, la API, la regla de fuera de orden, que la base tiene contenido y que va en infraestructura aprobada', () => {
  const readme = read(join(SRC_INTAKE, 'README.md'));
  for (const s of ['INTAKE_BASE', 'openStore', 'processNew', 'readCursor', 'infraestructura aprobada', '0600', 'contenido', 'fuera de orden']) {
    assert.ok(readme.includes(s), `falta «${s}»`);
  }
  assert.ok(!readme.includes('todo el estado vive en memoria'));
});

test('CA-G32: el README explica la app interna, qué pedirle a IT, cómo autorizar, las variables y cómo correr recibir', () => {
  const readme = read(join(SRC_INTAKE, 'README.md'));
  const strings = [
    'Recepción desde Gmail', 'npm run authorize-gmail', 'npm run receive', '--once', '--interval', '--import',
    '--credentials', 'GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN', 'GMAIL_CREDENTIALS',
    'gmail.readonly', 'Internal', 'Desktop app', 'IT', 'chmod 600', 'Recibidos', '500', 'invalid_refresh',
    'delegación de dominio',
  ];
  for (const s of strings) assert.ok(readme.includes(s), `falta «${s}»`);
  assert.ok(readme.toLowerCase().includes('revocar'), 'falta «revocar»');
  assert.ok(!readme.includes('la lectura de Gmail (#14)'));
  const pending = readme.slice(readme.indexOf('## Pendiente'));
  const line14 = pending.split(/\r?\n/).find((l) => l.includes('[#14]'));
  assert.ok(line14 !== undefined, 'falta la línea de [#14] en «Pendiente»');
  assert.ok(line14.includes('hecho'), 'la línea de [#14] en «Pendiente» no dice «hecho»');
});

test('CA-P23: el README marca #15 como hecho solo como ciclo simulado, y no promete variables ni comandos de una conexión que no existe', () => {
  const readme = read(join(SRC_INTAKE, 'README.md'));
  const pending = readme.slice(readme.indexOf('## Pendiente'));
  const line15 = pending.split(/\r?\n/).find((l) => l.includes('[#15]'));
  assert.ok(line15 !== undefined, 'falta la línea de [#15] en «Pendiente»');
  for (const s of ['hecho', 'simulado', 'gmail-notices.ts', 'sin conexión', 'receive', 'fuera de alcance']) {
    assert.ok(line15.includes(s), `la línea de [#15] en «Pendiente» no dice «${s}»`);
  }
  const forbidden = [
    'GMAIL_' + 'PUBSUB', 'gcloud ' + 'pubsub', '--con' + '-avisos', 'scope' + '_faltante', 'sin_refresh' + '_token',
    'todavía no están ' + 'conectados', 'Avisos por ' + 'Pub/Sub',
    'GOCSPX' + '-', 'ya29' + '.', 'google' + 'usercontent', 'PRIVATE' + ' KEY',
  ];
  for (const word of forbidden) assert.ok(!readme.includes(word), `el README no debe contener «${word}»`);
});

test('CA-C3: el README del Intake documenta readSince, invalid_cursor y que los hechos no llevan contenido', () => {
  const readme = read(join(SRC_INTAKE, 'README.md'));
  const start = readme.indexOf('## Estado persistente (para conectores)');
  assert.ok(start >= 0, 'falta la sección «Estado persistente (para conectores)»');
  const rest = readme.slice(start + 1);
  const end = rest.search(/\n## /);
  const section = end < 0 ? rest : rest.slice(0, end);
  for (const s of ['readSince(cursor)', 'invalid_cursor', 'EventSource<IntakeEvent>', 'asunto', 'cuerpo', 'valores de campos', 'adjuntos', 'sourceId']) {
    assert.ok(section.includes(s), `falta «${s}» en «Estado persistente (para conectores)»`);
  }
});
