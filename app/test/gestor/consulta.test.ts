import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearConsultaMock } from '../../src/gestor/consulta.ts';
import { crearGestorEnMemoria, crearRepositorioEnMemoria } from '../../src/gestor/memoria.ts';
import type { PedidosDelIntake } from '../../src/gestor/consulta.ts';

type PedidoIntake = ReturnType<PedidosDelIntake['leerResultado']>['pedidos'][number];

const AHORA = '2026-12-02T10:00:00.000Z';
const INCOMPLETO: PedidoIntake = {
  id: 'P-0001', tipo: 'nda', solicitantes: ['laura@empresa.test'], estado: 'incompleto',
  campos: {}, faltantes: ['contraparte', 'proposito'], mensajes: ['chat:1'], adjuntos: [],
};
const DERIVADO: PedidoIntake = {
  id: 'P-0002', tipo: 'nda', solicitantes: ['diego@empresa.test'], estado: 'recibido',
  campos: { contraparte: 'Beta SRL', proposito: 'evaluar distribucion' }, faltantes: [], mensajes: ['m1@empresa.test', 'chat:7'],
  adjuntos: [{ nombre: 'borrador.pdf', tipoMime: 'application/pdf', sha256: 'a'.repeat(64), bytes: 10 }],
};

const armar = async () => {
  const pedidos = [INCOMPLETO, DERIVADO];
  const gestor = crearGestorEnMemoria({ ahora: () => AHORA });
  await gestor.ejecutar({ tipo: 'ingresar', requestId: 'i2', pedidoId: 'P-0002', tipoPedido: 'nda' });
  await gestor.ejecutar({ tipo: 'asignar_ruta', requestId: 'a2', pedidoId: 'P-0002', ruta: 'plantilla' });
  await gestor.ejecutar({ tipo: 'tomar', requestId: 't2', pedidoId: 'P-0002', por: 'carla' });
  const repo = crearRepositorioEnMemoria({ ahora: () => AHORA });
  return crearConsultaMock({ leerResultado: () => ({ pedidos }) }, gestor, repo);
};

test('consulta del Gestor (mock): un pedido incompleto sale con el estado y lo que falta del Intake, sin responsable', async () => {
  const c = await armar();
  assert.deepEqual(await c.pedido('P-0001'), {
    id: 'P-0001', tipo: 'nda', derivado: false, ultimoMensaje: 'chat:1',
    ficha: { id: 'P-0001', estado: 'incompleto', responsable: null, falta: ['contraparte', 'proposito'], solicitantes: ['laura@empresa.test'] },
  });
});

test('consulta del Gestor (mock): un pedido derivado sale con el estado y el responsable del Gestor', async () => {
  const c = await armar();
  const p = await c.pedido('P-0002');
  assert.equal(p?.derivado, true);
  assert.deepEqual(p?.ficha, { id: 'P-0002', estado: 'en_plantilla', responsable: 'carla', falta: [], solicitantes: ['diego@empresa.test'] });
  assert.equal(p?.ultimoMensaje, 'chat:7');
});

test('consulta del Gestor (mock): pedidos() en orden de creación; un ID que no existe da undefined en todo', async () => {
  const c = await armar();
  assert.deepEqual((await c.pedidos()).map((p) => p.id), ['P-0001', 'P-0002']);
  assert.equal(await c.pedido('P-0099'), undefined);
  assert.equal(await c.detalle('P-0099'), undefined);
  assert.equal(await c.adjunto('P-0099', 0), undefined);
});

test('consulta del Gestor (mock): detalle y adjunto por posición, sin el sha256 en el detalle', async () => {
  const c = await armar();
  assert.deepEqual(await c.detalle('P-0002'), {
    contenido: { campos: { contraparte: 'Beta SRL', proposito: 'evaluar distribucion' }, versiones: [] },
    adjuntos: [{ nombre: 'borrador.pdf', tipoMime: 'application/pdf', bytes: 10 }],
  });
  assert.equal((await c.adjunto('P-0002', 0))?.sha256, 'a'.repeat(64));
  assert.equal(await c.adjunto('P-0002', 1), undefined);
});
