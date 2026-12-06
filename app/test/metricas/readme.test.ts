import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crearMetricas, PENDIENTES } from '../../src/metricas/index.ts';
import { fuentesFicticias } from '../ayudas/fuente.ts';

const readme = readFileSync(new URL('../../../metricas/README.md', import.meta.url), 'utf8');

// Secciones `## ` del README: encabezado → texto.
function secciones(texto: string): Map<string, string> {
  const salida = new Map<string, string>();
  for (const trozo of texto.split(/^## /m).slice(1)) {
    const corte = trozo.indexOf('\n');
    salida.set(trozo.slice(0, corte).trim(), trozo.slice(corte + 1));
  }
  return salida;
}

// Las 13 líneas de «Capacidad» y «Calidad» del README original, y a qué indicador calculado o pendiente corresponde cada una.
const ORIGINALES: readonly (readonly [string, readonly string[]])[] = [
  ['- Pedidos completados por persona por semana.', ['completadosPorPersonaSemana']],
  ['- Tiempo de ciclo por ruta (mediana y percentil 90) y tiempo en cola.', ['cicloPorRuta', 'colaPorRuta']],
  ['- Porcentaje de pedidos resueltos por plantilla.', ['resueltosPorPlantilla']],
  ['- Porcentaje de pedidos incompletos al ingresar (meta: que baje).', ['incompletosAlIngresar']],
  ['- Duplicados detectados frente a trabajo duplicado real.', ['duplicadosDetectados', 'trabajo_duplicado_real']],
  ['- Consultas «¿en qué quedó?» que todavía llegan a Legales (meta: que baje).', ['consultas_en_que_quedo']],
  ['- Pedidos que llegan por fuera del buzón `legales@`.', ['pedidos_fuera_de_legales']],
  ['- Porcentaje de escalamientos de plantilla a revisión.', ['escalamientos']],
  ['- Retrabajo: versiones devueltas por pedido.', ['retrabajo']],
  ['- Revisión por muestreo de pedidos resueltos con plantilla.', ['revision_por_muestreo']],
  ['- Desvíos de plantillas aprobadas sin revisión.', ['desvios_de_plantillas']],
  ['- Incidentes de acceso indebido (meta: cero).', ['incidentes_de_acceso_indebido']],
  ['- Porcentaje de accesos no autorizados denegados correctamente (tests).', ['accesos_denegados_correctamente']],
];

test('CA-N22: metricas/README.md define cada indicador de Indicadores en «Cómo se calcula» y conserva las listas', () => {
  const s = secciones(readme);
  const como = s.get('Cómo se calcula');
  assert.ok(como !== undefined, 'falta la sección «Cómo se calcula»');
  const claves = Object.keys(crearMetricas(fuentesFicticias()).calcular());
  assert.equal(claves.length, 8);
  for (const clave of claves) assert.ok(como.includes(`| \`${clave}\` |`), `«Cómo se calcula» no define \`${clave}\``);
  for (const palabra of ['Mediana', 'p90', 'null', 'Semana']) assert.ok(como.includes(palabra), palabra);
  const capacidad = s.get('Capacidad (más pedidos con el mismo equipo)');
  const calidad = s.get('Calidad (no bajar la revisión)');
  assert.ok(capacidad !== undefined && calidad !== undefined, 'faltan «Capacidad» o «Calidad»');
  const viñetas = [...capacidad.split('\n'), ...calidad.split('\n')].filter((l) => l.startsWith('- '));
  assert.deepEqual(viñetas, ORIGINALES.map(([linea]) => linea));
  assert.ok(readme.startsWith('# Cómo sabemos si funciona\n'));
});

test('CA-N23: PENDIENTES tiene motivo y está en «Todavía no se calcula», y cada punto del README original queda cubierto', () => {
  const s = secciones(readme);
  const todavia = s.get('Todavía no se calcula');
  assert.ok(todavia !== undefined, 'falta la sección «Todavía no se calcula»');
  const nombres = [
    'consultas_en_que_quedo', 'pedidos_fuera_de_legales', 'trabajo_duplicado_real', 'retrabajo', 'revision_por_muestreo',
    'desvios_de_plantillas', 'incidentes_de_acceso_indebido', 'accesos_denegados_correctamente', 'linea_de_base',
  ];
  assert.deepEqual(PENDIENTES.map((p) => p.indicador), nombres);
  for (const p of PENDIENTES) {
    assert.ok(p.motivo.trim().length > 0, `${p.indicador} no tiene motivo`);
    assert.deepEqual(Object.keys(p).sort(), ['indicador', 'motivo']);
    assert.ok(todavia.includes(`\`${p.indicador}\``), `«Todavía no se calcula» no lista \`${p.indicador}\``);
  }
  assert.ok(Object.isFrozen(PENDIENTES));
  // cada línea del README original queda cubierta por un indicador calculado o por un pendiente
  const calculados = Object.keys(crearMetricas(fuentesFicticias()).calcular());
  assert.equal(ORIGINALES.length, 13);
  for (const [linea, destinos] of ORIGINALES) {
    assert.ok(destinos.length > 0, linea);
    for (const d of destinos) assert.ok(calculados.includes(d) || nombres.includes(d), `${linea} apunta a «${d}», que no existe`);
  }
  const pendiente = s.get('Pendiente');
  assert.ok(pendiente !== undefined, 'falta la sección «Pendiente»');
  assert.doesNotMatch(pendiente, /Definir cómo se calcula/);
  assert.match(pendiente, /línea de base/);
});
