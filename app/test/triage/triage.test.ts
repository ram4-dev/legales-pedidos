import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TIPOS_PEDIDO, cursor } from '../../src/contrato/index.ts';
import type { HechoIntake, Ruta, TipoConocido } from '../../src/contrato/index.ts';
import { CRITERIOS_POR_TIPO, comandosDeTriage, rutaPara } from '../../src/triage/triage.ts';
import type { SiNo } from '../../src/triage/triage.ts';

const SI_NO: readonly SiNo[] = ['si', 'no'];

test('CA-T1: rutaPara da la ruta esperada en las 8 combinaciones de criterios', () => {
  let vistas = 0;
  for (const plantillaAprobada of SI_NO) for (const cambiosContraparte of SI_NO) for (const revisionEspecializada of SI_NO) {
    const esperada: Ruta = revisionEspecializada === 'si'
      ? 'revision_especializada'
      : plantillaAprobada === 'si' && cambiosContraparte === 'no' ? 'plantilla' : 'redaccion';
    assert.equal(rutaPara({ plantillaAprobada, cambiosContraparte, revisionEspecializada }), esperada,
      `${plantillaAprobada}/${cambiosContraparte}/${revisionEspecializada}`);
    vistas += 1;
  }
  assert.equal(vistas, 8);
});

test('CA-T2: CRITERIOS_POR_TIPO manda nda a plantilla, proveedor a redaccion y revision_documento a revision_especializada', () => {
  assert.equal(rutaPara(CRITERIOS_POR_TIPO.nda), 'plantilla');
  assert.equal(rutaPara(CRITERIOS_POR_TIPO.proveedor), 'redaccion');
  assert.equal(rutaPara(CRITERIOS_POR_TIPO.revision_documento), 'revision_especializada');
});

test('CA-T2: la tabla cubre todos los tipos conocidos y dice que es un supuesto a validar con Legales', () => {
  const conocidos = TIPOS_PEDIDO.filter((t) => t !== 'desconocido').sort();
  assert.deepEqual(Object.keys(CRITERIOS_POR_TIPO).sort(), conocidos);
  const fuente = readFileSync(new URL('../../src/triage/triage.ts', import.meta.url), 'utf8');
  assert.match(fuente, /validar con Legales/);
});

const derivadoDe = (tipo: TipoConocido): HechoIntake => ({
  id: cursor('intake', 7), origen: 'intake', en: '2026-12-01T09:00:00.000Z', pedidoId: 'P-0001', accion: 'derivado_a_triage', tipo,
});

test('CA-T3: derivado_a_triage da ingresar y asignar_ruta con requestIds deterministas', () => {
  const h = derivadoDe('nda');
  assert.deepEqual(comandosDeTriage(h), [
    { tipo: 'ingresar', requestId: 'intake:7', pedidoId: 'P-0001', tipoPedido: 'nda' },
    { tipo: 'asignar_ruta', requestId: 'triage:intake:7', pedidoId: 'P-0001', ruta: 'plantilla' },
  ]);
  assert.deepEqual(comandosDeTriage(h), comandosDeTriage(derivadoDe('nda')));
  assert.equal(comandosDeTriage(derivadoDe('revision_documento'))[1]?.tipo, 'asignar_ruta');
  assert.deepEqual(comandosDeTriage(derivadoDe('proveedor')).map((c) => c.tipo === 'asignar_ruta' ? c.ruta : null), [null, 'redaccion']);
});

test('CA-T3: las demás acciones del Intake no dan comandos y el hecho no se modifica', () => {
  const base = { id: cursor('intake', 1), origen: 'intake', en: '2026-12-01T09:00:00.000Z', pedidoId: 'P-0001' } as const;
  const hechos: readonly HechoIntake[] = [
    { ...base, accion: 'pedido_creado', canal: 'correo', tipo: 'nda', solicitante: 'laura.gomez@empresa.test' },
    { ...base, accion: 'mensaje_asociado', canal: 'correo', solicitante: 'laura.gomez@empresa.test', motivo: 'hilo', confianza: 1 },
    { ...base, accion: 'solicitante_agregado', solicitante: 'pablo.medina@empresa.test', motivo: 'hilo', confianza: 1 },
    { ...base, accion: 'pedido_incompleto', faltan: ['plazo'] },
    { ...base, accion: 'datos_completados', motivo: 'hilo', completados: ['plazo'] },
    { ...base, accion: 'posible_duplicado', candidato: 'P-0002', confianza: 0.5 },
  ];
  for (const h of hechos) {
    const antes = structuredClone(h);
    assert.deepEqual(comandosDeTriage(h), [], h.accion);
    assert.deepEqual(h, antes);
  }
  const d = derivadoDe('nda');
  const antes = structuredClone(d);
  comandosDeTriage(d);
  assert.deepEqual(d, antes);
});
