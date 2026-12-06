import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cursor } from '../../src/contrato/index.ts';
import type { HechoIntake, PedidoGestor } from '../../src/contrato/index.ts';
import { armarFicha, conHechoIntake } from '../../src/gestor/ficha.ts';
import type { DatosIntake } from '../../src/gestor/ficha.ts';

type Datos = HechoIntake extends infer H ? (H extends HechoIntake ? Omit<H, 'id' | 'origen' | 'en' | 'pedidoId'> : never) : never;
let n = 0;
const hecho = (d: Datos): HechoIntake => {
  n += 1;
  return { id: cursor('intake', n), origen: 'intake', en: '2026-12-01T09:00:00.000Z', pedidoId: 'P-0001', ...d } as HechoIntake;
};
const creado = (solicitante = 'laura.gomez@empresa.test'): HechoIntake =>
  hecho({ accion: 'pedido_creado', canal: 'correo', tipo: 'nda', solicitante });

test('CA-T21: conHechoIntake proyecta recibido, incompleto y datos completados', () => {
  assert.equal(conHechoIntake(undefined, hecho({ accion: 'mensaje_asociado', canal: 'correo', motivo: 'hilo', confianza: 1 })), undefined);
  assert.equal(conHechoIntake(undefined, hecho({ accion: 'posible_duplicado', candidato: 'P-0002', confianza: 0.4 })), undefined);

  const a = conHechoIntake(undefined, creado());
  assert.deepEqual(a, { estado: 'recibido', falta: [], solicitantes: ['laura.gomez@empresa.test'] });

  const b = conHechoIntake(a, hecho({ accion: 'pedido_incompleto', faltan: ['plazo', 'contraparte', 'plazo'] }));
  assert.deepEqual(b, { estado: 'incompleto', falta: ['contraparte', 'plazo'], solicitantes: ['laura.gomez@empresa.test'] });
  assert.deepEqual(a, { estado: 'recibido', falta: [], solicitantes: ['laura.gomez@empresa.test'] }, 'no muta previo');

  const c = conHechoIntake(b, hecho({ accion: 'datos_completados', motivo: 'hilo', completados: ['contraparte'] }));
  assert.deepEqual(c?.falta, ['plazo']);
  assert.equal(c?.estado, 'incompleto');
  const d = conHechoIntake(c, hecho({ accion: 'datos_completados', motivo: 'hilo', completados: ['plazo'] }));
  assert.deepEqual(d, { estado: 'recibido', falta: [], solicitantes: ['laura.gomez@empresa.test'] });

  const e = conHechoIntake(d, hecho({ accion: 'solicitante_agregado', solicitante: 'LAURA.GOMEZ@empresa.test', motivo: 'hilo', confianza: 1 }));
  assert.deepEqual(e?.solicitantes, ['laura.gomez@empresa.test']);
  const f = conHechoIntake(e, hecho({ accion: 'solicitante_agregado', solicitante: 'pablo.medina@empresa.test', motivo: 'hilo', confianza: 1 }));
  assert.deepEqual(f?.solicitantes, ['laura.gomez@empresa.test', 'pablo.medina@empresa.test']);

  const derivado = conHechoIntake(f, hecho({ accion: 'derivado_a_triage', tipo: 'nda' }));
  assert.equal(derivado?.estado, 'derivado');
  assert.equal(conHechoIntake(derivado, hecho({ accion: 'pedido_incompleto', faltan: ['plazo'] })), derivado);
  assert.equal(conHechoIntake(derivado, hecho({ accion: 'datos_completados', motivo: 'hilo', completados: ['plazo'] })), derivado);
  const g = conHechoIntake(derivado, hecho({ accion: 'solicitante_agregado', solicitante: 'diego.alvarez@empresa.test', motivo: 'hilo', confianza: 1 }));
  assert.equal(g?.estado, 'derivado');
  assert.deepEqual(g?.solicitantes, ['laura.gomez@empresa.test', 'pablo.medina@empresa.test', 'diego.alvarez@empresa.test']);
});

test('CA-T22: armarFicha usa el estado del Gestor y los solicitantes del Intake sin repetir', () => {
  const intake: DatosIntake = { estado: 'derivado', falta: ['plazo'], solicitantes: ['laura.gomez@empresa.test'] };
  const enRuta: PedidoGestor = { id: 'P-0001', tipo: 'nda', falta: ['contraparte'], aplicados: [], estado: 'en_plantilla', responsable: 'carla' };
  const enTriage: PedidoGestor = { id: 'P-0001', tipo: 'nda', falta: [], aplicados: [], estado: 'en_triage' };

  assert.equal(armarFicha('P-0001', undefined, undefined), undefined);

  const f = armarFicha('P-0001', enRuta, intake);
  assert.deepEqual(f, { id: 'P-0001', estado: 'en_plantilla', responsable: 'carla', falta: ['contraparte'], solicitantes: ['laura.gomez@empresa.test'] });

  assert.deepEqual(armarFicha('P-0001', enTriage, intake), {
    id: 'P-0001', estado: 'en_triage', responsable: null, falta: [], solicitantes: ['laura.gomez@empresa.test'],
  });
  assert.deepEqual(armarFicha('P-0001', enRuta, undefined)?.solicitantes, []);
  assert.deepEqual(armarFicha('P-0001', undefined, intake), {
    id: 'P-0001', estado: 'en_triage', responsable: null, falta: ['plazo'], solicitantes: ['laura.gomez@empresa.test'],
  });
  assert.equal(armarFicha('P-0001', undefined, { estado: 'incompleto', falta: ['plazo'], solicitantes: [] })?.estado, 'incompleto');
  assert.equal(armarFicha('P-0001', undefined, { estado: 'recibido', falta: [], solicitantes: [] })?.estado, 'recibido');

  const otra = armarFicha('P-0001', enRuta, intake);
  assert.notEqual(f, otra);
  assert.notEqual(f?.falta, otra?.falta);
  assert.notEqual(f?.solicitantes, intake.solicitantes);
  assert.notEqual(f?.falta, enRuta.falta);
});
