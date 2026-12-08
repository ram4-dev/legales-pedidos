import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');

const fila = (md: string, clave: string): string => {
  const f = md.split(/\r?\n/).find((l) => l.startsWith(`| ${clave} |`));
  assert.ok(f, `falta la fila «${clave}»`);
  return f;
};

test('CA-P2: el perfil suma api-permisos a preparar, verificar y probar la PR sin cambiar los comandos de app', () => {
  const md = leer('../../docs/issue-workflow.md');
  const esperado: [string, string[]][] = [
    ['preparar', ['`cd app && npm ci`', '`cd api-permisos && npm ci`']],
    [
      'verificar',
      [
        '`cd app && npm run typecheck && npm test`',
        '`cd api-permisos && npm run typecheck && npm test`',
      ],
    ],
    [
      'probar la PR',
      [
        '`gh pr checkout <PR> && (cd app && npm ci && npm test && npm run demo-intake)`',
        '`(cd api-permisos && npm ci && npm test)`',
      ],
    ],
  ];
  for (const [clave, bloques] of esperado) {
    const f = fila(md, clave);
    for (const b of bloques) assert.ok(f.includes(b), `falta ${b} en la fila ${clave}`);
    assert.equal(f.split('|').length, 4, `la fila ${clave} debe tener dos columnas`);
  }
});

test('CA-P3: el README de api-permisos documenta comandos, PUERTO, las reglas por rol, la auditoría y que escucha solo en 127.0.0.1', () => {
  const md = leer('../README.md');
  for (const s of [
    '`npm ci`', '`npm run typecheck`', '`npm test`', '`npm start`', 'PUERTO', '8022', 'X-User', 'camposVisibles',
    'FuenteHechos<HechoPermisos>', 'leerDesde', 'cursor_invalido', '127.0.0.1', 'Se niega por defecto', 'solo en memoria',
    'No tiene rutas públicas', '../app/README.md#consulta-de-un-pedido',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
  for (const [rol, ejemplo] of [['solicitante', '`ana` en `P-0003`'], ['legales_responsable', '`carla` en `P-0004`'], ['legales_otro', '`julia` en `P-0004`']]) {
    assert.ok(md.includes(`| ${rol} | ${ejemplo} |`), `falta la fila de ${rol} en la tabla de campos por rol`);
  }
  assert.ok(md.includes('| otro_empleado (también el admin) | `beto` en `P-0003` | ninguno |'));
  for (const viejo of ['http://127.0.0.1:8022/pedidos/', 'URL_APP', '/interno/pedidos/', '## Pendiente']) assert.ok(!md.includes(viejo), `sobra «${viejo}»`);
});

test('CA-H23: el README de api-permisos explica cómo levantarla, la firma, las rutas internas y los avisos', () => {
  const md = leer('../README.md');
  for (const s of [
    '## Levantarla',
    'SECRETO_SERVICIOS=<secreto> npm start',
    'x-firma-servicio',
    't=<unix s>,f=<hex>',
    'HMAC-SHA-256',
    'v1\\n<MÉTODO>\\n<ruta con query>\\n<t>',
    '60 s',
    'nunca viaja',
    '/interno/permisos/hechos?desde=<cursor>',
    '/interno/permisos/campos',
    '"ficha":null',
    'fuenteHechosHttp',
    'decisorHttp',
    'api-permisos: PUERTO inválido',
    'api-permisos: falta SECRETO_SERVICIOS',
    'api-permisos: SECRETO_SERVICIOS inválido',
    'no necesita la dirección de app',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
  assert.ok(!md.includes('usa los usuarios y las fichas ficticios del contrato'));
  assert.ok(!md.includes('endpoint de auditoría'));
  assert.ok(!md.includes('x-secreto-servicio'));
  assert.ok(!md.includes('api-permisos: app no responde'));
});

test('CA-P3: el README raíz marca la API de permisos como hecha con su comando', () => {
  const md = leer('../../README.md');
  const f = fila(md, 'API de permisos');
  assert.ok(f.includes('cd api-permisos && npm start'));
  assert.ok(!f.includes('pendiente'));
});

test('CA-U32: el README de api-permisos documenta las consultas internas con ejemplos, el tope, la firma v2 y el hecho listado', () => {
  const md = leer('../README.md');
  for (const s of [
    '## Consultas internas de app', 'POST /interno/permisos/visibles', 'POST /interno/permisos/acceso',
    '{"clase":"ok","visibles":[', '{"clase":"permitido"}', '{"clase":"denegado"}', '1 MiB',
    'v2\\n<MÉTODO>\\n<ruta>\\n<t>\\n<sha256 del cuerpo>', '`listado`', 'api-permisos: consulta interna fuera de contrato',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
  const fuera = md.split('## Fuera de la v1')[1] ?? '';
  assert.ok(fuera.length > 0 && !fuera.includes('consultas por lote'));
});
