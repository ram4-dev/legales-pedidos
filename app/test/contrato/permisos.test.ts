import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CAMPOS_VISIBLES, FICHAS, QUE_VE, camposVisibles, rolSobre, usuarioPorId } from '../../src/contrato/index.ts';
import type { CampoVisible, FichaEstado, RolSobrePedido, Usuario } from '../../src/contrato/index.ts';

const u = (id: string): Usuario => {
  const x = usuarioPorId(id);
  assert.ok(x !== undefined, id);
  return x;
};
const TODOS: readonly CampoVisible[] = ['estado', 'responsable', 'falta', 'contenido', 'adjuntos'];
const BASICOS: readonly CampoVisible[] = ['estado', 'responsable', 'falta'];

test('CA-C27: QUE_VE coincide celda por celda con la tabla de docs/decisiones.md', () => {
  const md = readFileSync(new URL('../../../docs/decisiones.md', import.meta.url), 'utf8');
  const inicio = md.indexOf('## Qué ve cada uno de un pedido');
  assert.ok(inicio >= 0);
  const resto = md.slice(inicio + 1);
  const fin = resto.search(/\n## /);
  const filas = (fin < 0 ? resto : resto.slice(0, fin)).split(/\r?\n/).filter((l) => l.startsWith('|'));
  assert.equal(filas.length, 6, 'encabezado, separador y 4 filas');
  const celdas = (l: string): string[] => l.split('|').slice(1, -1).map((c) => c.trim());
  assert.deepEqual(celdas(filas[0] ?? '').slice(1), ['Estado', 'Quién lo tomó', 'Qué falta', 'Contenido', 'Adjuntos']);
  const roles: Readonly<Record<string, RolSobrePedido>> = {
    'Solicitante de P': 'solicitante',
    'Otro empleado': 'otro_empleado',
    'Persona de Legales que tomó P': 'legales_responsable',
    'Otra persona de Legales (supuesto)': 'legales_otro',
  };
  const vistos = new Set<RolSobrePedido>();
  for (const fila of filas.slice(2)) {
    const [etiqueta, ...marcas] = celdas(fila);
    const rol = roles[etiqueta ?? ''];
    assert.ok(rol !== undefined, `rol desconocido «${etiqueta}»`);
    vistos.add(rol);
    assert.equal(marcas.length, CAMPOS_VISIBLES.length);
    CAMPOS_VISIBLES.forEach((campo, i) => {
      const marca = marcas[i] ?? '';
      assert.ok(marca.startsWith('✔') || marca.startsWith('✘'), `celda ilegible «${marca}»`);
      assert.equal(QUE_VE[rol].includes(campo), marca.startsWith('✔'), `${rol} · ${campo}`);
    });
  }
  assert.equal(vistos.size, 4);
});

test('CA-C28: camposVisibles por rol: responsable, otra de Legales, solicitante, solicitante de otro pedido y otro empleado', () => {
  const ficha = FICHAS.en_plantilla;   // laura y sofia, responsable carla
  assert.deepEqual(camposVisibles(u('carla'), ficha), TODOS);
  assert.deepEqual(camposVisibles(u('pablo'), ficha), BASICOS);
  assert.deepEqual(camposVisibles(u('laura'), ficha), BASICOS);
  assert.deepEqual(camposVisibles(u('sofia'), ficha), BASICOS);
  assert.deepEqual(camposVisibles(u('martin'), ficha), []);
  assert.deepEqual(camposVisibles(u('beto'), ficha), []);
  assert.equal(rolSobre(u('carla'), ficha), 'legales_responsable');
  assert.equal(rolSobre(u('pablo'), ficha), 'legales_otro');
  assert.equal(rolSobre(u('laura'), ficha), 'solicitante');
  assert.equal(rolSobre(u('beto'), ficha), 'otro_empleado');
  // el email se compara en minúsculas, y vale para cualquier rol
  const mayus: FichaEstado = { ...ficha, solicitantes: ['LAURA.GOMEZ@Empresa.test'] };
  assert.deepEqual(camposVisibles(u('laura'), mayus), BASICOS);
  const conBeto: FichaEstado = { ...ficha, solicitantes: ['beto.sosa@empresa.test'] };
  assert.deepEqual(camposVisibles(u('beto'), conBeto), BASICOS);
});

test('CA-C28: usuario o ficha undefined dan [] igual que otro empleado', () => {
  const ficha = FICHAS.en_plantilla;
  const otro = camposVisibles(u('beto'), ficha);
  assert.deepEqual(camposVisibles(undefined, ficha), otro);
  assert.deepEqual(camposVisibles(u('carla'), undefined), otro);
  assert.deepEqual(camposVisibles(undefined, undefined), []);
});

test('CA-C29: sin responsable nadie de Legales ve contenido; después de escalar carla no lo ve y tomas, al tomarlo, sí', () => {
  const sinResponsable: readonly FichaEstado[] = [FICHAS.recibido, FICHAS.incompleto, FICHAS.en_triage, FICHAS.en_revision_especializada];
  for (const ficha of sinResponsable) {
    for (const id of ['carla', 'pablo', 'julia', 'tomas']) {
      assert.equal(rolSobre(u(id), ficha), 'legales_otro', `${ficha.estado} · ${id}`);
      const campos = camposVisibles(u(id), ficha);
      assert.equal(campos.includes('contenido'), false);
      assert.equal(campos.includes('adjuntos'), false);
    }
  }
  const tomada: FichaEstado = { ...FICHAS.en_plantilla, responsable: 'carla' };
  assert.ok(camposVisibles(u('carla'), tomada).includes('contenido'));
  const escalada: FichaEstado = { ...tomada, estado: 'en_revision_especializada', responsable: null };
  assert.equal(camposVisibles(u('carla'), escalada).includes('contenido'), false);
  const tomadaPorTomas: FichaEstado = { ...escalada, responsable: 'tomas' };
  assert.deepEqual(camposVisibles(u('tomas'), tomadaPorTomas), TODOS);
  assert.equal(camposVisibles(u('carla'), tomadaPorTomas).includes('contenido'), false);
});

test('CA-F5: irene (admin) es otro_empleado aunque su email esté entre los solicitantes y no ve campos', () => {
  const ficha: FichaEstado = { ...FICHAS.en_plantilla, solicitantes: ['irene.blanco@empresa.test'] };
  assert.equal(rolSobre(u('irene'), ficha), 'otro_empleado');
  assert.deepEqual(camposVisibles(u('irene'), ficha), []);
  for (const f of Object.values(FICHAS)) assert.equal(rolSobre(u('irene'), f), 'otro_empleado');
});
