import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AREAS, ESTADOS_EN_RUTA, ESTADOS_GESTOR, ESTADOS_INTAKE, ESTADOS_PEDIDO, ESTADO_DE, NOMBRES_CAMPO, ROLES, RUTAS, RUTA_DE,
  esDeLegales, esEstadoEnRuta, normalizarFaltantes,
} from '../../src/contrato/index.ts';
import type {
  Area, EstadoGestor, EstadoPedido, Faltante, HechoGestor, HechoIntake, HechoPermisos, LecturaHechos, Origen, PersonaLegales, Rol, Ruta, Usuario,
} from '../../src/contrato/index.ts';

const sinRepetidos = (xs: readonly string[]): boolean => new Set(xs).size === xs.length;

test('CA-C6: estados, rutas, roles, áreas, orígenes y faltantes rechazan valores fuera del conjunto (typecheck)', () => {
  // @ts-expect-error ruta fuera del conjunto
  const ruta: Ruta = 'otra';
  // @ts-expect-error estado de Gestor fuera del conjunto
  const gestor: EstadoGestor = 'recibido';
  // @ts-expect-error estado de pedido fuera del conjunto
  const pedido: EstadoPedido = 'cerrado';
  // @ts-expect-error área fuera del conjunto
  const area: Area = 'legales';
  // @ts-expect-error rol fuera del conjunto
  const rol: Rol = 'admin';
  // @ts-expect-error faltante fuera del conjunto
  const faltante: Faltante = 'telefono';
  // @ts-expect-error origen fuera del conjunto
  const origen: Origen = 'front';
  // @ts-expect-error la clase de LecturaHechos es cerrada
  const lectura: LecturaHechos<string> = { clase: 'error' };
  assert.ok(ruta && gestor && pedido && area && rol && faltante && origen && lectura);
});

test('CA-C6: PedidoGestor y Usuario rechazan combinaciones inválidas (typecheck)', () => {
  // @ts-expect-error una persona de Legales exige tarea
  const sinTarea: PersonaLegales = { id: 'x', email: 'x@empresa.test', nombre: 'X', rol: 'legales' };
  const solicitanteOtra: Usuario = {
    id: 'y', email: 'y@empresa.test', nombre: 'Y', rol: 'solicitante',
    // @ts-expect-error un solicitante no puede tener área otra
    area: 'otra',
  };
  assert.ok(sinTarea && solicitanteOtra);
});

test('CA-C7: las listas no tienen repetidos, ESTADOS_PEDIDO son 2 + 6 y RUTA_DE y ESTADO_DE son inversas', () => {
  for (const lista of [RUTAS, ESTADOS_EN_RUTA, ESTADOS_GESTOR, ESTADOS_PEDIDO, NOMBRES_CAMPO, AREAS, ROLES]) {
    assert.ok(sinRepetidos(lista));
  }
  assert.equal(ESTADOS_INTAKE.length, 2);
  assert.equal(ESTADOS_GESTOR.length, 6);
  assert.equal(ESTADOS_PEDIDO.length, 8);
  assert.deepEqual(ESTADOS_PEDIDO, [...ESTADOS_INTAKE, ...ESTADOS_GESTOR]);
  assert.equal(RUTAS.length, 3);
  for (const ruta of RUTAS) assert.equal(RUTA_DE[ESTADO_DE[ruta]], ruta);
  for (const estado of ESTADOS_EN_RUTA) assert.equal(ESTADO_DE[RUTA_DE[estado]], estado);
  assert.deepEqual(ESTADOS_GESTOR.filter(esEstadoEnRuta), [...ESTADOS_EN_RUTA]);
});

test('normalizarFaltantes quita repetidos, ordena como NOMBRES_CAMPO y devuelve un array nuevo', () => {
  const entrada: readonly Faltante[] = ['plazo', 'contraparte', 'plazo'];
  const r = normalizarFaltantes(entrada);
  assert.deepEqual(r, ['contraparte', 'plazo']);
  assert.notEqual(r, entrada);
  assert.deepEqual(entrada, ['plazo', 'contraparte', 'plazo']);
  assert.deepEqual(normalizarFaltantes([]), []);
});

test('esDeLegales distingue a Legales por rol', () => {
  const legales: Usuario = { id: 'carla', email: 'carla.rios@empresa.test', nombre: 'Carla', rol: 'legales', tarea: 'plantilla' };
  const empleado: Usuario = { id: 'beto', email: 'beto.sosa@empresa.test', nombre: 'Beto', rol: 'empleado', area: 'otra' };
  assert.equal(esDeLegales(legales), true);
  assert.equal(esDeLegales(empleado), false);
});

test('CA-C6: los hechos de los tres orígenes rechazan claves de contenido (typecheck)', () => {
  const baseIntake = { id: 'intake:1', origen: 'intake', en: '2026-12-01T09:00:00.000Z', pedidoId: 'P-0001' } as const;
  const intake: HechoIntake = { ...baseIntake, accion: 'derivado_a_triage', tipo: 'nda' };
  // @ts-expect-error el hecho del Intake no lleva cuerpo
  const conCuerpo: HechoIntake = { ...intake, cuerpo: 'x' };
  // @ts-expect-error ni asunto
  const conAsunto: HechoIntake = { ...intake, asunto: 'x' };
  // @ts-expect-error ni campos
  const conCampos: HechoIntake = { ...intake, campos: {} };
  // @ts-expect-error ni adjuntos
  const conAdjuntos: HechoIntake = { ...intake, adjuntos: [] };
  // @ts-expect-error ni texto
  const conTexto: HechoIntake = { ...intake, texto: 'x' };
  // @ts-expect-error ni idOrigen
  const conIdOrigen: HechoIntake = { ...intake, idOrigen: 'x' };

  const gestor: HechoGestor = {
    id: 'gestor:1', origen: 'gestor', en: '2026-12-01T09:00:00.000Z', pedidoId: 'P-0001', requestId: 'r1',
    actor: { clase: 'modulo', modulo: 'gestor' }, de: null, a: 'en_triage', accion: 'ingresado', tipo: 'nda',
  };
  // @ts-expect-error el hecho del Gestor no lleva cuerpo
  const gestorConCuerpo: HechoGestor = { ...gestor, cuerpo: 'x' };
  // @ts-expect-error ni adjuntos
  const gestorConAdjuntos: HechoGestor = { ...gestor, adjuntos: [] };

  const permisos: HechoPermisos = {
    id: 'permisos:1', origen: 'permisos', en: '2026-12-01T09:00:00.000Z', pedidoId: 'P-0001', usuario: 'laura', accion: 'acceso_permitido',
  };
  // @ts-expect-error el hecho de permisos no lleva texto
  const permisosConTexto: HechoPermisos = { ...permisos, texto: 'x' };
  // @ts-expect-error ni asunto
  const permisosConAsunto: HechoPermisos = { ...permisos, asunto: 'x' };

  assert.ok(conCuerpo && conAsunto && conCampos && conAdjuntos && conTexto && conIdOrigen);
  assert.ok(gestorConCuerpo && gestorConAdjuntos && permisosConTexto && permisosConAsunto);
});
