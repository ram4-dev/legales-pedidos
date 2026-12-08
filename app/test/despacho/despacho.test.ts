import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PedidoGestor } from '../../src/contrato/index.ts';
import { comandosDeDespacho } from '../../src/despacho/despacho.ts';
import { USUARIOS } from '../permisos-falso.ts';

const enRuta = (id: string, estado: 'en_plantilla' | 'en_redaccion' | 'en_revision_especializada', responsable: string | null): PedidoGestor =>
  ({ id, tipo: 'nda', falta: [], aplicados: [], estado, responsable });

test('despacho: cada pedido sin responsable va a la persona de su tarea con menos carga, alternando en los empates', () => {
  const c = comandosDeDespacho([enRuta('P-0001', 'en_plantilla', null), enRuta('P-0002', 'en_plantilla', null), enRuta('P-0003', 'en_plantilla', null)], USUARIOS);
  assert.deepEqual(c.map((x) => [x.pedidoId, 'por' in x ? x.por : '']), [['P-0001', 'carla'], ['P-0002', 'pablo'], ['P-0003', 'carla']]);
  assert.deepEqual(c.map((x) => x.requestId), ['despacho:P-0001:en_plantilla', 'despacho:P-0002:en_plantilla', 'despacho:P-0003:en_plantilla']);
});

test('despacho: cuenta lo que cada persona ya tiene y usa la tarea de cada ruta', () => {
  const c = comandosDeDespacho([
    enRuta('P-0001', 'en_plantilla', 'carla'),
    { id: 'P-0002', tipo: 'nda', falta: [], aplicados: [], estado: 'listo_para_entrega', ruta: 'plantilla', responsable: 'carla' },
    { id: 'P-0003', tipo: 'nda', falta: [], aplicados: [], estado: 'completado', ruta: 'plantilla', responsable: 'pablo' },
    enRuta('P-0004', 'en_plantilla', null),
    enRuta('P-0005', 'en_redaccion', null),
    enRuta('P-0006', 'en_revision_especializada', null),
  ], USUARIOS);
  assert.deepEqual(c.map((x) => [x.pedidoId, 'por' in x ? x.por : '']), [['P-0004', 'pablo'], ['P-0005', 'julia'], ['P-0006', 'tomas']]);
});

test('despacho: sin pedidos pendientes o sin nadie con esa tarea no hay comandos', () => {
  assert.deepEqual(comandosDeDespacho([enRuta('P-0001', 'en_plantilla', 'carla'), { id: 'P-0002', tipo: 'nda', falta: [], aplicados: [], estado: 'en_triage' }], USUARIOS), []);
  assert.deepEqual(comandosDeDespacho([enRuta('P-0001', 'en_redaccion', null)], []), []);
});
