import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('CA-S5: el .gitignore raíz ignora *.sqlite, *.sqlite-*, *.db y *.db-*', () => {
  const lineas = leer('../../.gitignore').split(/\r?\n/).map((l) => l.trim());
  for (const patron of ['*.sqlite', '*.sqlite-*', '*.db', '*.db-*']) {
    assert.ok(lineas.includes(patron), `falta ${patron}`);
  }
});

test('CA-S19: el README documenta INTAKE_BASE, la API, la regla de fuera de orden, que la base tiene contenido y que va en infraestructura aprobada', () => {
  const readme = leer('../README.md');
  for (const s of ['INTAKE_BASE', 'abrirStore', 'procesarNuevos', 'leerCursor', 'infraestructura aprobada', '0600', 'contenido', 'fuera de orden']) {
    assert.ok(readme.includes(s), `falta «${s}»`);
  }
  assert.ok(!readme.includes('todo el estado vive en memoria'));
});

test('CA-G32: el README explica la app interna, qué pedirle a IT, cómo autorizar, las variables y cómo correr recibir', () => {
  const readme = leer('../README.md');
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

test('CA-P23: el README explica topic, suscripción, permisos, variables y el modo continuo con avisos', () => {
  const readme = leer('../README.md');
  const cadenas = [
    'Avisos por Pub/Sub', 'GMAIL_PUBSUB_PROYECTO', 'GMAIL_PUBSUB_TOPIC', 'GMAIL_PUBSUB_SUSCRIPCION',
    'gmail-api-push@system.gserviceaccount.com', 'roles/pubsub.publisher', 'roles/pubsub.subscriber', 'add-iam-policy-binding',
    '--con-avisos', 'https://www.googleapis.com/auth/pubsub', 'scope_faltante', 'sin_refresh_token',
    'gcloud pubsub topics create', 'gcloud pubsub subscriptions create', '--ack-deadline=60', '--expiration-period=never',
    'pubsub.googleapis.com', 'users.watch', 'sin endpoint público', 'respaldo', 'chmod 600', 'delegación de dominio',
    'watch: vigente hasta', 'avisos:', 'Pub/Sub:',
  ];
  for (const s of cadenas) assert.ok(readme.includes(s), `falta «${s}»`);
  const pendiente = readme.slice(readme.indexOf('## Pendiente'));
  const linea15 = pendiente.split(/\r?\n/).find((l) => l.includes('[#15]'));
  assert.ok(linea15 !== undefined, 'falta la línea de [#15] en «Pendiente»');
  assert.ok(linea15.includes('hecho'), 'la línea de [#15] en «Pendiente» no dice «hecho»');
  const persistente = readme.slice(readme.indexOf('## Estado persistente'), readme.indexOf('## Recepción desde Gmail'));
  assert.ok(persistente.length > 0 && !persistente.includes('Pub/Sub (#15)'), '«Estado persistente» sigue diciendo «Pub/Sub (#15)»');
  for (const prohibida of ['GOCSPX' + '-', 'ya29' + '.', 'google' + 'usercontent', 'PRIVATE' + ' KEY', 'GMAIL_PUBSUB_' + 'CREDENCIALES', 'gcloud iam ' + 'service-accounts']) {
    assert.ok(!readme.includes(prohibida), `el README no debe contener «${prohibida}»`);
  }
});
