import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HECHOS_EJEMPLO } from '../../src/contrato/index.ts';
import { crearAuditoria } from '../../src/auditoria/index.ts';
import { crearMetricas } from '../../src/metricas/index.ts';
import { crearNotificaciones } from '../../src/notificaciones/index.ts';
import { fuentesFicticias } from '../ayudas/fuente.ts';

// Punta a punta: los tres módulos leen los hechos de ejemplo de P-0004 por la fuente ficticia, cada uno con su cursor.
// Los resultados esperados están calculados a mano a partir de HECHOS_EJEMPLO (11 hechos: intake:1-5, gestor:1-4, permisos:1-2).
test('E2E: los tres módulos sobre HECHOS_EJEMPLO dan bandeja sin contenido, auditoría filtrable y métricas calculadas a mano', async () => {
  const f = fuentesFicticias(HECHOS_EJEMPLO);
  const notificaciones = crearNotificaciones({ intake: f.intake, gestor: f.gestor });
  const auditoria = crearAuditoria(f);
  const metricas = crearMetricas(f);

  assert.deepEqual(await notificaciones.sincronizar(), { clase: 'ok', nuevos: 9 });   // 5 del Intake y 4 del Gestor, todos con destinatario
  assert.deepEqual(await auditoria.sincronizar(), { clase: 'ok', nuevos: 11 });
  assert.deepEqual(await metricas.sincronizar(), { clase: 'ok', nuevos: 11 });

  // Bandeja: el único pedido_incompleto (intake:2) avisa a laura, la única solicitante hasta ahí; el tomado (gestor:3) avisa a laura y sofia.
  const bandeja = notificaciones.bandeja();
  assert.deepEqual(bandeja, [
    { hechoId: 'intake:2', pedidoId: 'P-0004', para: 'laura.gomez@empresa.test', en: '2026-12-01T09:01:00.000Z', motivo: 'faltan_datos', estado: 'incompleto', faltan: ['contraparte'] },
    { hechoId: 'gestor:3', pedidoId: 'P-0004', para: 'laura.gomez@empresa.test', en: '2026-12-01T09:07:00.000Z', motivo: 'tomado', estado: 'en_plantilla' },
    { hechoId: 'gestor:3', pedidoId: 'P-0004', para: 'sofia.paz@empresa.test', en: '2026-12-01T09:07:00.000Z', motivo: 'tomado', estado: 'en_plantilla' },
  ]);
  const textoBandeja = JSON.stringify(bandeja);
  for (const prohibido of ['asunto', 'cuerpo', 'campos', 'adjuntos', 'requestId', 'candidato', 'confianza', 'carla']) {
    assert.ok(!textoBandeja.includes(prohibido), `la bandeja no debe contener «${prohibido}»`);
  }

  // Auditoría: los 11 hechos en el orden de la vida de P-0004, y el filtro por P-0004 los devuelve todos.
  const entradas = auditoria.entradas();
  assert.deepEqual(entradas.map((e) => e.id), HECHOS_EJEMPLO.map((h) => h.id));
  assert.deepEqual(auditoria.entradas({ pedidoId: 'P-0004' }), entradas);
  assert.deepEqual(auditoria.entradas({ pedidoId: 'P-0999' }), []);
  assert.deepEqual(entradas.map((e) => e.quien), [
    { clase: 'modulo', modulo: 'intake' }, { clase: 'modulo', modulo: 'intake' }, { clase: 'modulo', modulo: 'intake' },
    { clase: 'modulo', modulo: 'intake' }, { clase: 'modulo', modulo: 'intake' },
    { clase: 'modulo', modulo: 'gestor' }, { clase: 'modulo', modulo: 'triage' },
    { clase: 'usuario', id: 'carla' }, { clase: 'usuario', id: 'carla' },
    { clase: 'usuario', id: 'laura' }, { clase: 'usuario', id: 'beto' },
  ]);
  assert.deepEqual(entradas[5], {
    id: 'gestor:1', origen: 'gestor', en: '2026-12-01T09:05:00.000Z', pedidoId: 'P-0004', quien: { clase: 'modulo', modulo: 'gestor' },
    accion: 'ingresado', de: null, a: 'en_triage',
  });
  const textoEntradas = JSON.stringify(entradas);
  for (const prohibido of ['@', 'empresa.test', 'faltan', 'contraparte', 'requestId', 'triage-0004', 'candidato', 'confianza']) {
    // 'triage' aparece solo como módulo, nunca el requestId 'triage-0004'
    assert.ok(!textoEntradas.includes(prohibido), `la auditoría no debe contener «${prohibido}»`);
  }

  // Métricas: la cola de plantilla va de ruta_asignada (09:06) al primer tomado (09:07) = 60 000 ms; nadie completó nada;
  // P-0004 se creó e incompleto = 1 de 1; pasó por plantilla y no se escaló = 0 de 1; un acceso permitido y uno denegado = 1 de 2.
  const vacio = { n: 0, medianaMs: null, p90Ms: null };
  assert.deepEqual(metricas.calcular(), {
    completadosPorPersonaSemana: [],
    cicloPorRuta: { plantilla: vacio, redaccion: vacio, revision_especializada: vacio },
    colaPorRuta: { plantilla: { n: 1, medianaMs: 60_000, p90Ms: 60_000 }, redaccion: vacio, revision_especializada: vacio },
    resueltosPorPlantilla: { numerador: 0, denominador: 0, porcentaje: null },
    incompletosAlIngresar: { numerador: 1, denominador: 1, porcentaje: 100 },
    duplicadosDetectados: 0,
    escalamientos: { numerador: 0, denominador: 1, porcentaje: 0 },
    accesosDenegados: { numerador: 1, denominador: 2, porcentaje: 50 },
  });

  // Releer no cambia nada: ni nuevos, ni bandeja, ni entradas, ni indicadores.
  const antes = { b: bandeja, e: entradas, i: metricas.calcular() };
  assert.deepEqual(await notificaciones.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual(await auditoria.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual(await metricas.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual({ b: notificaciones.bandeja(), e: auditoria.entradas(), i: metricas.calcular() }, antes);
});
