import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('#33: app/README.md documenta el servicio app: la consulta de un pedido, variables, líneas fijas y dónde corre recibir', () => {
  const md = leer('../../README.md');
  for (const s of [
    '## Servicio app (`src/servidor/`)', 'enSerie', '### Consulta de un pedido', '`GET /pedidos/{id}/estado`', '/interno/permisos/campos', 'A · autorizada', 'B · no autorizada', 'GET /pedidos/P-9999/estado',
    'fuenteHechosHttp', 'FuenteHechos<HechoPermisos>', 'PUERTO', '8023', 'URL_PERMISOS', 'http://127.0.0.1:8022', 'SECRETO_SERVICIOS',
    'app: PUERTO inválido', 'app: URL_PERMISOS inválida', 'app: falta SECRETO_SERVICIOS', 'app: SECRETO_SERVICIOS inválido', 'app: error inesperado',
    'app escuchando en http://127.0.0.1:<puerto>', '127.0.0.1', 'camposVisibles', 'rolSobre', 'npm run recibir', 'un solo escritor',
  ]) assert.ok(md.includes(s), `falta «${s}»`);
  assert.ok(!md.includes('/interno/pedidos/'), 'app ya no atiende rutas internas');
});

test('#33: el README del Intake y decisiones.md dicen que recibir y app nunca escriben la misma base', () => {
  const intake = leer('../../src/intake/README.md');
  for (const s of ['app/src/servidor/', ':memory:', '--base', 'único escritor']) assert.ok(intake.includes(s), `Intake: falta «${s}»`);
  const decisiones = leer('../../../docs/decisiones.md');
  for (const s of ['**Un solo escritor por base del Intake.**', '**El front es solo interfaz y proxy.**', '**La consulta de un pedido entra por app.**', 'Ya no va embebida en el front', 'app/src/servidor/']) {
    assert.ok(decisiones.includes(s), `decisiones: falta «${s}»`);
  }
});

test('#33: las D3 y D7 de #24 quedan marcadas como reemplazadas', () => {
  const md = leer('../../../.humanlayer/tasks/issue-24-front-servidor-local/03-design-discussion-front-servidor-local.md');
  for (const d of ['D3', 'D7']) {
    const linea = md.split('\n').find((l) => l.startsWith(`- **${d} ·`));
    assert.ok(linea?.includes('*Reemplazada por #33'), `${d} no está marcada`);
  }
});

test('CA-U32: docs/decisiones.md dice quién decide qué, la consulta por lote, por qué app manda las fichas y la tabla de controles al día', () => {
  const md = leer('../../../docs/decisiones.md');
  for (const s of [
    '**La API de permisos decide qué ve cada uno de cada pedido.**', 'consulta por lote', '/interno/permisos/visibles', '/interno/permisos/acceso',
    '**B3**', '**B2**', '**B1**', 'puedeAcceder',
  ]) assert.ok(md.includes(s), `falta «${s}»`);
  const filas = [
    '| Autorización por pedido en la API | Hecho en la API de permisos |',
    '| 404 indistinguible para no autorizados | Hecho en la API de permisos y en app |',
    '| Ver estado ≠ ver contenido | Hecho en la API de permisos |',
  ];
  const lineas = md.split(/\r?\n/);
  for (const f of filas) assert.ok(lineas.includes(f), `falta la fila «${f}»`);
  for (const f of filas) assert.ok(!f.endsWith('| A construir |'));
  assert.ok(!lineas.some((l) => /^\| (Autorización por pedido en la API|404 indistinguible para no autorizados|Ver estado ≠ ver contenido) \|.*A construir/.test(l)));
});

test('CA-U32: app/README.md documenta el decisor de permisos y ya no dice que app decide las cuatro pantallas', () => {
  const md = leer('../../README.md');
  for (const s of ['DecisorPermisos', 'decisorHttp', '/interno/permisos/visibles', '/interno/permisos/acceso', 'app: permisos no decidió, se niega']) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
  assert.ok(!md.includes('Hasta la autorización por lote'));
  assert.ok(!md.includes('el resto de `/api/*` no depende de ella'));
});
