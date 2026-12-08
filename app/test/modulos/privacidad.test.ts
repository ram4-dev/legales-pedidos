import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACCIONES_INTAKE, CLAVES_CONTENIDO } from '../../src/contrato/index.ts';
import { USUARIOS } from '../permisos-falso.ts';
import type { Hecho } from '../../src/contrato/index.ts';
import { crearAuditoria } from '../../src/auditoria/index.ts';
import { crearMetricas, PENDIENTES } from '../../src/metricas/index.ts';
import { crearNotificaciones } from '../../src/notificaciones/index.ts';
import { fuentesFicticias } from '../ayudas/fuente.ts';
import type { FuentesFicticias } from '../ayudas/fuente.ts';
import { conTrampa, escenaMixta, escenaTrampa } from '../ayudas/escena.ts';

const ACCIONES_GESTOR = ['ingresado', 'ruta_asignada', 'tomado', 'escalado', 'datos_pedidos', 'version_subida', 'listo', 'completado'];
const ACCIONES_PERMISOS = ['acceso_permitido', 'acceso_denegado'];
const CLAVES_TRAMPA = ['asunto', 'cuerpo', 'campos', 'adjuntos', 'texto', 'idOrigen', 'detalle', 'extra'];
const PROHIBIDAS: readonly string[] = [...CLAVES_CONTENIDO, 'detalle', 'extra'];

function modulos(f: FuentesFicticias) {
  return { n: crearNotificaciones({ intake: f.intake, gestor: f.gestor }), a: crearAuditoria(f), m: crearMetricas(f) };
}

async function salidas() {
  const f = fuentesFicticias(escenaTrampa);
  const { n, a, m } = modulos(f);
  const resultados = { notificaciones: await n.sincronizar(), auditoria: await a.sincronizar(), metricas: await m.sincronizar() };
  const pedidos = [...new Set(escenaTrampa.map((h) => h.pedidoId))];
  return {
    resultados,
    bandeja: n.bandeja(),
    entradas: a.entradas(),
    porPedido: pedidos.map((p) => a.entradas({ pedidoId: p })),
    indicadores: m.calcular(),
  };
}

// Todas las claves de un valor, recursivamente.
function claves(x: unknown): string[] {
  if (Array.isArray(x)) return x.flatMap(claves);
  if (typeof x === 'object' && x !== null) return Object.entries(x).flatMap(([k, v]) => [k, ...claves(v)]);
  return [];
}
const ordenadas = (x: object): string[] => Object.keys(x).sort();

test('CA-N25: las salidas de los tres módulos no contienen TRAMPA ni claves de contenido', async () => {
  // la escena cubre todas las acciones y cada hecho trae las claves de contenido y los valores trampa
  assert.equal(escenaTrampa.length, 27);
  const accionesDe = (origen: Hecho['origen']) => new Set(escenaTrampa.filter((h) => h.origen === origen).map((h) => h.accion));
  assert.deepEqual([...accionesDe('intake')].sort(), [...ACCIONES_INTAKE].sort());
  assert.deepEqual([...accionesDe('gestor')].sort(), [...ACCIONES_GESTOR].sort());
  assert.deepEqual([...accionesDe('permisos')].sort(), [...ACCIONES_PERMISOS].sort());
  for (const h of escenaTrampa) for (const k of CLAVES_TRAMPA) assert.ok(k in h, `${h.id} no trae ${k}`);
  assert.match(JSON.stringify(escenaTrampa), /TRAMPA_ASUNTO.*TRAMPA_CUERPO/s);
  assert.ok(escenaTrampa.some((h) => h.origen === 'gestor' && h.requestId.startsWith('TRAMPA_REQ_')));
  assert.ok(escenaTrampa.some((h) => h.origen === 'intake' && h.accion === 'posible_duplicado' && h.candidato === 'TRAMPA_CANDIDATO'));

  const s = await salidas();
  // las salidas no están vacías: el test no pasa por vacío
  assert.deepEqual([...new Set(s.bandeja.map((x) => x.motivo))].sort(), ['completado', 'faltan_datos', 'tomado']);
  assert.equal(s.entradas.length, 27);
  assert.ok(s.porPedido.every((e) => e.length > 0));
  assert.ok(s.indicadores.duplicadosDetectados > 0);
  assert.ok(s.indicadores.escalamientos.numerador > 0);
  assert.ok(s.indicadores.accesosDenegados.numerador > 0);
  assert.equal(PENDIENTES.length, 9);

  const todas: readonly (readonly [string, unknown])[] = [
    ['bandeja', s.bandeja], ['entradas', s.entradas], ['entradas por pedido', s.porPedido], ['calcular', s.indicadores],
    ['PENDIENTES', PENDIENTES], ['resultados', s.resultados],
  ];
  for (const [nombre, salida] of todas) {
    assert.doesNotMatch(JSON.stringify(salida), /TRAMPA/, nombre);
    for (const k of claves(salida)) assert.ok(!PROHIBIDAS.includes(k), `${nombre} tiene la clave ${k}`);
  }
});

test('CA-N25: las claves de cada objeto de salida son exactamente las del tipo', async () => {
  const s = await salidas();
  for (const x of s.bandeja) {
    assert.deepEqual(ordenadas(x), x.motivo === 'faltan_datos'
      ? ['en', 'estado', 'faltan', 'hechoId', 'motivo', 'para', 'pedidoId']
      : ['en', 'estado', 'hechoId', 'motivo', 'para', 'pedidoId']);
  }
  const quienes = new Set<string>();
  for (const e of s.entradas) {
    assert.deepEqual(ordenadas(e), e.origen === 'gestor'
      ? ['a', 'accion', 'de', 'en', 'id', 'origen', 'pedidoId', 'quien']
      : ['accion', 'en', 'id', 'origen', 'pedidoId', 'quien']);
    quienes.add(e.quien.clase);
    assert.deepEqual(ordenadas(e.quien), e.quien.clase === 'usuario' ? ['clase', 'id'] : e.quien.clase === 'modulo' ? ['clase', 'modulo'] : ['clase']);
  }
  assert.deepEqual([...quienes].sort(), ['modulo', 'sin_identificar', 'usuario']);
  const i = s.indicadores;
  assert.deepEqual(ordenadas(i), [
    'accesosDenegados', 'cicloPorRuta', 'colaPorRuta', 'completadosPorPersonaSemana', 'duplicadosDetectados',
    'escalamientos', 'incompletosAlIngresar', 'resueltosPorPlantilla',
  ]);
  for (const r of [i.cicloPorRuta, i.colaPorRuta]) {
    assert.deepEqual(ordenadas(r), ['plantilla', 'redaccion', 'revision_especializada']);
    for (const x of Object.values(r)) assert.deepEqual(ordenadas(x), ['medianaMs', 'n', 'p90Ms']);
  }
  for (const p of [i.resueltosPorPlantilla, i.incompletosAlIngresar, i.escalamientos, i.accesosDenegados]) {
    assert.deepEqual(ordenadas(p), ['denominador', 'numerador', 'porcentaje']);
  }
  for (const fila of i.completadosPorPersonaSemana) assert.deepEqual(ordenadas(fila), ['completados', 'semana', 'usuario']);
  for (const p of PENDIENTES) assert.deepEqual(ordenadas(p), ['indicador', 'motivo']);
  assert.deepEqual(ordenadas(s.resultados.notificaciones), ['clase', 'nuevos', 'sinDestinatario']);
  assert.deepEqual(ordenadas(s.resultados.auditoria), ['clase', 'nuevos']);
  assert.deepEqual(ordenadas(s.resultados.metricas), ['clase', 'nuevos']);
});

test('CA-N25: los emails solo salen como para de la bandeja', async () => {
  const s = await salidas();
  const emails = new Set(USUARIOS.map((u) => u.email));
  assert.ok(s.bandeja.length > 0);
  for (const x of s.bandeja) assert.ok(emails.has(x.para), x.para);
  assert.doesNotMatch(JSON.stringify(s.bandeja.map(({ para: _para, ...resto }) => resto)), /@/);
  for (const [nombre, salida] of [
    ['entradas', s.entradas], ['entradas por pedido', s.porPedido], ['calcular', s.indicadores], ['PENDIENTES', PENDIENTES], ['resultados', s.resultados],
  ] as const) {
    assert.doesNotMatch(JSON.stringify(salida), /@/, nombre);
  }
  // y la escena con emails reales de prueba sí los trae: el test no pasa por vacío
  assert.match(JSON.stringify(escenaMixta), /@empresa\.test/);
});

test('CA-N25: un hecho inválido con valores trampa no aparece en el resultado', async () => {
  const base = (origen: Hecho['origen']): Hecho => {
    const h = escenaTrampa.find((x) => x.origen === origen);
    assert.ok(h !== undefined);
    return h;
  };
  const rotos: readonly (readonly [Hecho['origen'], Hecho])[] = [
    ['intake', { ...conTrampa(base('intake')), accion: 'TRAMPA_ACCION' } as unknown as Hecho],
    ['gestor', { ...conTrampa(base('gestor')), en: 'TRAMPA_FECHA' } as unknown as Hecho],
    ['permisos', { ...conTrampa(base('permisos')), id: 'TRAMPA_ID' } as unknown as Hecho],
  ];
  for (const [origen, roto] of rotos) {
    const f = fuentesFicticias(escenaTrampa);
    const { n, a, m } = modulos(f);
    const lectores = origen === 'permisos' ? [a, m] : [n, a, m];
    if (origen === 'intake') f.intake.agregar(roto as never);
    else if (origen === 'gestor') f.gestor.agregar(roto as never);
    else f.permisos.agregar(roto as never);
    for (const modulo of lectores) {
      const r = await modulo.sincronizar();
      assert.deepEqual(r, { clase: 'hecho_invalido', origen });
      assert.deepEqual(ordenadas(r), ['clase', 'origen']);
      assert.doesNotMatch(JSON.stringify(r), /TRAMPA/);
    }
    // no confirmó nada: las salidas siguen vacías
    assert.deepEqual(a.entradas(), []);
    assert.deepEqual(m.calcular().completadosPorPersonaSemana, []);
    assert.deepEqual(n.bandeja(), []);
  }
  // el notificador no lee permisos: un hecho inválido de permisos no lo afecta
  const g = fuentesFicticias(escenaTrampa);
  g.permisos.agregar({ ...conTrampa(base('permisos')), id: 'TRAMPA_ID' } as never);
  assert.equal((await crearNotificaciones({ intake: g.intake, gestor: g.gestor }).sincronizar()).clase, 'ok');
});
