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

test('CA-P3: el README de api-permisos documenta comandos, PUERTO, las pruebas A y B con P-0003 y P-9999, la auditoría y que escucha solo en 127.0.0.1', () => {
  const md = leer('../README.md');
  for (const s of [
    '`npm ci`', '`npm run typecheck`', '`npm test`', '`npm start`', 'PUERTO', '8022', 'P-0003', 'P-9999', '`ana`', '`beto`', 'X-User',
    'FuenteHechos<HechoPermisos>', 'leerDesde', 'cursor_invalido', '127.0.0.1',
    'Se niega por defecto', 'solo en memoria', '`GET /pedidos/{id}/estado` nunca sirve contenido ni adjuntos',
    'Solo el responsable recibe `contenido` y `adjuntos`, por `GET /pedidos/{id}`', 'Nunca se sirven los bytes del documento',
    "curl -i -H 'X-User: carla' http://127.0.0.1:8022/pedidos/P-0004",
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
  for (const [u, p, rol] of [['ana', 'P-0003', 'solicitante'], ['beto', 'P-0003', 'otro_empleado'], ['carla', 'P-0004', 'legales_responsable'], ['julia', 'P-0004', 'legales_otro']]) {
    assert.ok(md.includes(`| \`${u}\` | \`${p}\` | ${rol} |`), `falta la fila de ${u} en la tabla de claves por rol`);
  }
  assert.ok(md.includes('| `carla` | `P-0004` | legales_responsable | 200 | `adjuntos, contenido, estado, falta, id, responsable` |'));
  assert.ok(!md.includes('No se sirven contenido ni adjuntos, ni siquiera al responsable'));
  assert.ok(!/P-001\b/.test(md), 'no debe quedar P-001');
  assert.ok(!md.includes('## Pendiente'), 'no debe quedar la sección Pendiente');
});

test('CA-H23: el README de api-permisos explica cómo levantarla con app, la firma, las rutas internas y los avisos', () => {
  const md = leer('../README.md');
  for (const s of [
    '## Levantarla con app',
    'URL_APP=http://127.0.0.1:8023 SECRETO_SERVICIOS=<secreto> npm start',
    'x-firma-servicio',
    't=<unix s>,f=<hex>',
    'HMAC-SHA-256',
    'v1\\n<MÉTODO>\\n<ruta con query>\\n<t>',
    '60 s',
    'nunca viaja',
    '/interno/pedidos/{id}/ficha',
    '/interno/pedidos/{id}/detalle',
    '/interno/permisos/hechos?desde=<cursor>',
    '{"clase":"no_existe"}',
    'fuenteHechosHttp',
    '2 s',
    '[::1]',
    'https://',
    'api-permisos: falta URL_APP',
    'api-permisos: URL_APP inválida',
    'api-permisos: falta SECRETO_SERVICIOS',
    'api-permisos: SECRETO_SERVICIOS inválido',
    'api-permisos: app no responde',
    'api-permisos: app tardó de más',
    'api-permisos: app rechazó la consulta',
    'api-permisos: respuesta de app fuera de contrato',
  ]) {
    assert.ok(md.includes(s), `falta «${s}»`);
  }
  assert.ok(!md.includes('usa los usuarios y las fichas ficticios del contrato'));
  assert.ok(!md.includes('endpoint de auditoría'));
  assert.ok(!md.includes('x-secreto-servicio'));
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
