import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLAVES_CONTENIDO, CLAVES_HECHO_INTAKE, ESTADOS_PEDIDO, FICHAS, HECHOS_EJEMPLO, ORIGENES, numeroDeCursor } from '../../src/contrato/index.ts';
import { USUARIOS, usuarioPorId } from '../permisos-falso.ts';
import type { Hecho, HechoGestor } from '../../src/contrato/index.ts';

test('CA-C9: USUARIOS tiene 5 solicitantes, 4 de Legales con su tarea y 1 empleado y 1 admin, con ids y emails únicos de empresa.test', () => {
  assert.equal(USUARIOS.length, 11);
  assert.equal(new Set(USUARIOS.map((x) => x.id)).size, 11);
  assert.equal(new Set(USUARIOS.map((x) => x.email)).size, 11);
  for (const x of USUARIOS) assert.match(x.email, /^[a-z.]+@empresa\.test$/);
  const solicitantes = USUARIOS.flatMap((x) => (x.rol === 'solicitante' ? [x] : []));
  assert.equal(solicitantes.filter((x) => x.area === 'compras').length, 3);
  assert.equal(solicitantes.filter((x) => x.area === 'comercial').length, 2);
  const legales = USUARIOS.flatMap((x) => (x.rol === 'legales' ? [x] : []));
  assert.equal(legales.length, 4);
  assert.deepEqual(legales.map((x) => x.tarea).sort(), ['plantilla', 'plantilla', 'redaccion', 'revision_especializada']);
  const empleados = USUARIOS.flatMap((x) => (x.rol === 'empleado' ? [x] : []));
  assert.equal(empleados.length, 1);
  assert.equal(empleados[0]?.area, 'otra');
  const admins = USUARIOS.flatMap((x) => (x.rol === 'admin' ? [x] : []));
  assert.deepEqual(admins.map((x) => [x.id, x.email]), [['irene', 'irene.blanco@empresa.test']]);
});

test('CA-C9: usuarioPorId encuentra a carla y devuelve undefined para un id desconocido', () => {
  const carla = usuarioPorId('carla');
  assert.equal(carla?.id, 'carla');
  assert.equal(carla?.rol, 'legales');
  assert.equal(usuarioPorId('nadie'), undefined);
});

test('CA-C10: FICHAS tiene una ficha coherente por estado de pedido', () => {
  assert.deepEqual(Object.keys(FICHAS).sort(), [...ESTADOS_PEDIDO].sort());
  const ids = ESTADOS_PEDIDO.map((e) => FICHAS[e].id);
  assert.deepEqual([...ids].sort(), ['P-0001', 'P-0002', 'P-0003', 'P-0004', 'P-0005', 'P-0006', 'P-0007', 'P-0008']);
  const emailsSolicitantes = new Set(USUARIOS.flatMap((x) => (x.rol === 'solicitante' ? [x.email] : [])));
  for (const estado of ESTADOS_PEDIDO) {
    const f = FICHAS[estado];
    assert.equal(f.estado, estado);
    assert.ok(f.solicitantes.length > 0);
    for (const s of f.solicitantes) assert.ok(emailsSolicitantes.has(s), s);
    assert.equal(f.falta.length > 0, estado === 'incompleto');
  }
  for (const e of ['recibido', 'incompleto', 'en_triage', 'en_revision_especializada'] as const) assert.equal(FICHAS[e].responsable, null, e);
  for (const e of ['listo_para_entrega', 'completado'] as const) {
    const quien = usuarioPorId(FICHAS[e].responsable ?? '');
    assert.equal(quien?.rol, 'legales', e);
  }
});

test('CA-C10: HECHOS_EJEMPLO tiene cursores contiguos por origen, sin claves de contenido y con de/a encadenados', () => {
  for (const origen of ORIGENES) {
    const hechos = HECHOS_EJEMPLO.filter((h) => h.origen === origen);
    assert.ok(hechos.length > 0, `sin hechos de ${origen}`);
    hechos.forEach((h, i) => {
      assert.equal(numeroDeCursor(origen, h.id), i + 1, h.id);
      if (i > 0) assert.ok((hechos[i - 1]?.en ?? '') < h.en, `${h.id} no crece en el tiempo`);
    });
  }
  for (const h of HECHOS_EJEMPLO) {
    for (const clave of CLAVES_CONTENIDO) assert.equal(clave in h, false, `${h.id} tiene ${clave}`);
    if (h.origen === 'intake') assert.deepEqual(Object.keys(h).sort(), [...CLAVES_HECHO_INTAKE[h.accion]].sort(), h.id);
  }
  const gestor = HECHOS_EJEMPLO.filter((h: Hecho): h is HechoGestor => h.origen === 'gestor');
  gestor.forEach((h, i) => assert.equal(h.de, i === 0 ? null : gestor[i - 1]?.a, h.id));
});
