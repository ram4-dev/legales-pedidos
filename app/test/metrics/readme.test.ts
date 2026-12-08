import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMetrics, PENDING } from '../../src/metrics/index.ts';
import { fictitiousSources } from '../helpers/source.ts';

const readme = readFileSync(new URL('../../../metrics/README.md', import.meta.url), 'utf8');

// Secciones `## ` del README: encabezado → texto.
function sections(text: string): Map<string, string> {
  const output = new Map<string, string>();
  for (const chunk of text.split(/^## /m).slice(1)) {
    const cut = chunk.indexOf('\n');
    output.set(chunk.slice(0, cut).trim(), chunk.slice(cut + 1));
  }
  return output;
}

// Las 13 líneas de «Capacidad» y «Calidad» del README original, y a qué indicador calculado o pendiente corresponde cada una.
const ORIGINAL: readonly (readonly [string, readonly string[]])[] = [
  ['- Pedidos completados por persona por semana.', ['completedByPersonWeek']],
  ['- Tiempo de ciclo por ruta (mediana y percentil 90) y tiempo en cola.', ['cycleByTrack', 'queueByTrack']],
  ['- Porcentaje de pedidos resueltos por plantilla.', ['resolvedByTemplate']],
  ['- Porcentaje de pedidos incompletos al ingresar (meta: que baje).', ['incompleteAtEntry']],
  ['- Duplicados detectados frente a trabajo duplicado real.', ['detectedDuplicates', 'real_duplicate_work']],
  ['- Consultas «¿en qué quedó?» que todavía llegan a Legales (meta: que baje).', ['status_inquiries']],
  ['- Pedidos que llegan por fuera del buzón `legales@`.', ['requests_outside_legal']],
  ['- Porcentaje de escalamientos de plantilla a revisión.', ['escalations']],
  ['- Retrabajo: versiones devueltas por pedido.', ['rework']],
  ['- Revisión por muestreo de pedidos resueltos con plantilla.', ['review_by_sampling']],
  ['- Desvíos de plantillas aprobadas sin revisión.', ['template_deviations']],
  ['- Incidentes de acceso indebido (meta: cero).', ['improper_access_incidents']],
  ['- Porcentaje de accesos no autorizados denegados correctamente (tests).', ['correctly_denied_accesses']],
];

test('CA-N22: metrics/README.md define cada indicador de Indicadores en «Cómo se calcula» y conserva las listas', () => {
  const s = sections(readme);
  const how = s.get('Cómo se calcula');
  assert.ok(how !== undefined, 'falta la sección «Cómo se calcula»');
  const keys = Object.keys(createMetrics(fictitiousSources()).compute());
  assert.equal(keys.length, 8);
  for (const key of keys) assert.ok(how.includes(`| \`${key}\` |`), `«Cómo se calcula» no define \`${key}\``);
  for (const word of ['Mediana', 'p90', 'null', 'Semana']) assert.ok(how.includes(word), word);
  const capacity = s.get('Capacidad (más pedidos con el mismo equipo)');
  const quality = s.get('Calidad (no bajar la revisión)');
  assert.ok(capacity !== undefined && quality !== undefined, 'faltan «Capacidad» o «Calidad»');
  const bullets = [...capacity.split('\n'), ...quality.split('\n')].filter((l) => l.startsWith('- '));
  assert.deepEqual(bullets, ORIGINAL.map(([line]) => line));
  assert.ok(readme.startsWith('# Cómo sabemos si funciona\n'));
});

test('CA-N23: PENDIENTES tiene motivo y está en «Todavía no se calcula», y cada punto del README original queda cubierto', () => {
  const s = sections(readme);
  const still = s.get('Todavía no se calcula');
  assert.ok(still !== undefined, 'falta la sección «Todavía no se calcula»');
  const names = [
    'status_inquiries', 'requests_outside_legal', 'real_duplicate_work', 'rework', 'review_by_sampling',
    'template_deviations', 'improper_access_incidents', 'correctly_denied_accesses', 'baseline',
  ];
  assert.deepEqual(PENDING.map((p) => p.indicator), names);
  for (const p of PENDING) {
    assert.ok(p.reason.trim().length > 0, `${p.indicator} no tiene motivo`);
    assert.deepEqual(Object.keys(p).sort(), ['indicator', 'reason']);
    assert.ok(still.includes(`\`${p.indicator}\``), `«Todavía no se calcula» no lista \`${p.indicator}\``);
  }
  assert.ok(Object.isFrozen(PENDING));
  // cada línea del README original queda cubierta por un indicador calculado o por un pendiente
  const computed = Object.keys(createMetrics(fictitiousSources()).compute());
  assert.equal(ORIGINAL.length, 13);
  for (const [line, destinations] of ORIGINAL) {
    assert.ok(destinations.length > 0, line);
    for (const d of destinations) assert.ok(computed.includes(d) || names.includes(d), `${line} apunta a «${d}», que no existe`);
  }
  const pending = s.get('Pendiente');
  assert.ok(pending !== undefined, 'falta la sección «Pendiente»');
  assert.doesNotMatch(pending, /Definir cómo se calcula/);
  assert.match(pending, /línea de base/);
});
