import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP, SRC_INTAKE } from './rutas-de-prueba.ts';

const leer = (ruta: string) => readFileSync(ruta, 'utf8');

test('CA-S5: el .gitignore raíz ignora *.sqlite, *.sqlite-*, *.db y *.db-*', () => {
  const lineas = leer(join(APP, '..', '.gitignore')).split(/\r?\n/).map((l) => l.trim());
  for (const patron of ['*.sqlite', '*.sqlite-*', '*.db', '*.db-*']) {
    assert.ok(lineas.includes(patron), `falta ${patron}`);
  }
});

test('CA-S19: el README documenta INTAKE_BASE, la API, la regla de fuera de orden, que la base tiene contenido y que va en infraestructura aprobada', () => {
  const readme = leer(join(SRC_INTAKE, 'README.md'));
  for (const s of ['INTAKE_BASE', 'abrirStore', 'procesarNuevos', 'leerCursor', 'infraestructura aprobada', '0600', 'contenido', 'fuera de orden']) {
    assert.ok(readme.includes(s), `falta «${s}»`);
  }
  assert.ok(!readme.includes('todo el estado vive en memoria'));
});

test('CA-G32: el README explica la app interna, qué pedirle a IT, cómo autorizar, las variables y cómo correr recibir', () => {
  const readme = leer(join(SRC_INTAKE, 'README.md'));
  const cadenas = [
    'Recepción desde Gmail', 'npm run autorizar-gmail', 'npm run recibir', '--una-vez', '--intervalo', '--importar',
    '--credenciales', 'GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN', 'GMAIL_CREDENCIALES',
    'gmail.readonly', 'Internal', 'Desktop app', 'IT', 'chmod 600', 'Recibidos', '500', 'refresh_invalido',
    'delegación de dominio',
  ];
  for (const s of cadenas) assert.ok(readme.includes(s), `falta «${s}»`);
  assert.ok(readme.toLowerCase().includes('revocar'), 'falta «revocar»');
  assert.ok(!readme.includes('la lectura de Gmail (#14)'));
  const pendiente = readme.slice(readme.indexOf('## Pendiente'));
  const linea14 = pendiente.split(/\r?\n/).find((l) => l.includes('[#14]'));
  assert.ok(linea14 !== undefined, 'falta la línea de [#14] en «Pendiente»');
  assert.ok(linea14.includes('hecho'), 'la línea de [#14] en «Pendiente» no dice «hecho»');
});

test('CA-P23: el README marca #15 como hecho solo como ciclo simulado, y no promete variables ni comandos de una conexión que no existe', () => {
  const readme = leer(join(SRC_INTAKE, 'README.md'));
  const pendiente = readme.slice(readme.indexOf('## Pendiente'));
  const linea15 = pendiente.split(/\r?\n/).find((l) => l.includes('[#15]'));
  assert.ok(linea15 !== undefined, 'falta la línea de [#15] en «Pendiente»');
  for (const s of ['hecho', 'simulado', 'gmail-avisos.ts', 'sin conexión', 'recibir', 'fuera de alcance']) {
    assert.ok(linea15.includes(s), `la línea de [#15] en «Pendiente» no dice «${s}»`);
  }
  const prohibidas = [
    'GMAIL_' + 'PUBSUB', 'gcloud ' + 'pubsub', '--con' + '-avisos', 'scope' + '_faltante', 'sin_refresh' + '_token',
    'todavía no están ' + 'conectados', 'Avisos por ' + 'Pub/Sub',
    'GOCSPX' + '-', 'ya29' + '.', 'google' + 'usercontent', 'PRIVATE' + ' KEY',
  ];
  for (const prohibida of prohibidas) assert.ok(!readme.includes(prohibida), `el README no debe contener «${prohibida}»`);
});

test('CA-C3: el README del Intake documenta leerDesde, cursor_invalido y que los hechos no llevan contenido', () => {
  const readme = leer(join(SRC_INTAKE, 'README.md'));
  const inicio = readme.indexOf('## Estado persistente (para conectores)');
  assert.ok(inicio >= 0, 'falta la sección «Estado persistente (para conectores)»');
  const resto = readme.slice(inicio + 1);
  const fin = resto.search(/\n## /);
  const seccion = fin < 0 ? resto : resto.slice(0, fin);
  for (const s of ['leerDesde(cursor)', 'cursor_invalido', 'FuenteHechos<HechoIntake>', 'asunto', 'cuerpo', 'valores de campos', 'adjuntos', 'idOrigen']) {
    assert.ok(seccion.includes(s), `falta «${s}» en «Estado persistente (para conectores)»`);
  }
});
