import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VISIBLE_FIELDS } from '../../contract/src/index.ts';
import type { VisibleField, VisibleDecision, RequestSummary, RoleOnRequest, User } from '../../contract/src/index.ts';
import { WHAT_SEES, visibleFields, decideVisible, canAccess, roleOn } from '../src/rules.ts';
import { PEOPLE as USERS, personById as userById } from '../src/people.ts';
import { SUMMARIES } from './helpers.ts';

const u = (id: string): User => {
  const x = userById(id);
  assert.ok(x !== undefined, id);
  return x;
};
const ALL: readonly VisibleField[] = ['status', 'assignee', 'missing', 'content', 'attachments'];
const BASIC: readonly VisibleField[] = ['status', 'assignee', 'missing'];

test('CA-C27: QUE_VE coincide celda por celda con la tabla de docs/decisiones.md', () => {
  const md = readFileSync(new URL('../../docs/decisions.md', import.meta.url), 'utf8');
  const start = md.indexOf('## Qué ve cada uno de un pedido');
  assert.ok(start >= 0);
  const rest = md.slice(start + 1);
  const end = rest.search(/\n## /);
  const rows = (end < 0 ? rest : rest.slice(0, end)).split(/\r?\n/).filter((l) => l.startsWith('|'));
  assert.equal(rows.length, 6, 'encabezado, separador y 4 filas');
  const cells = (l: string): string[] => l.split('|').slice(1, -1).map((c) => c.trim());
  assert.deepEqual(cells(rows[0] ?? '').slice(1), ['Estado', 'Quién lo tomó', 'Qué falta', 'Contenido', 'Adjuntos']);
  const roles: Readonly<Record<string, RoleOnRequest>> = {
    'Solicitante de P': 'requester',
    'Otro empleado': 'other_employee',
    'Persona de Legales que tomó P': 'legal_assignee',
    'Otra persona de Legales (supuesto)': 'legal_other',
  };
  const seen = new Set<RoleOnRequest>();
  for (const row of rows.slice(2)) {
    const [label, ...marks] = cells(row);
    const role = roles[label ?? ''];
    assert.ok(role !== undefined, `rol desconocido «${label}»`);
    seen.add(role);
    assert.equal(marks.length, VISIBLE_FIELDS.length);
    VISIBLE_FIELDS.forEach((field, i) => {
      const mark = marks[i] ?? '';
      assert.ok(mark.startsWith('✔') || mark.startsWith('✘'), `celda ilegible «${mark}»`);
      assert.equal(WHAT_SEES[role].includes(field), mark.startsWith('✔'), `${role} · ${field}`);
    });
  }
  assert.equal(seen.size, 4);
});

test('CA-C28: camposVisibles por rol: responsable, otra de Legales, solicitante, solicitante de otro pedido y otro empleado', () => {
  const summary = SUMMARIES.in_template;   // laura y sofia, responsable carla
  assert.deepEqual(visibleFields(u('carla'), summary), ALL);
  assert.deepEqual(visibleFields(u('pablo'), summary), BASIC);
  assert.deepEqual(visibleFields(u('laura'), summary), BASIC);
  assert.deepEqual(visibleFields(u('sofia'), summary), BASIC);
  assert.deepEqual(visibleFields(u('martin'), summary), []);
  assert.deepEqual(visibleFields(u('beto'), summary), []);
  assert.equal(roleOn(u('carla'), summary), 'legal_assignee');
  assert.equal(roleOn(u('pablo'), summary), 'legal_other');
  assert.equal(roleOn(u('laura'), summary), 'requester');
  assert.equal(roleOn(u('beto'), summary), 'other_employee');
  // el email se compara en minúsculas, y vale para cualquier rol
  const upper: RequestSummary = { ...summary, requesters: ['LAURA.GOMEZ@Empresa.test'] };
  assert.deepEqual(visibleFields(u('laura'), upper), BASIC);
  const withBeto: RequestSummary = { ...summary, requesters: ['beto.sosa@empresa.test'] };
  assert.deepEqual(visibleFields(u('beto'), withBeto), BASIC);
});

test('CA-C28: usuario o ficha undefined dan [] igual que otro empleado', () => {
  const summary = SUMMARIES.in_template;
  const other = visibleFields(u('beto'), summary);
  assert.deepEqual(visibleFields(undefined, summary), other);
  assert.deepEqual(visibleFields(u('carla'), undefined), other);
  assert.deepEqual(visibleFields(undefined, undefined), []);
});

test('CA-C29: sin responsable nadie de Legales ve contenido; después de escalar carla no lo ve y tomas, al tomarlo, sí', () => {
  const noAssignee: readonly RequestSummary[] = [SUMMARIES.received, SUMMARIES.incomplete, SUMMARIES.in_triage, SUMMARIES.in_specialized_review];
  for (const summary of noAssignee) {
    for (const id of ['carla', 'pablo', 'julia', 'tomas']) {
      assert.equal(roleOn(u(id), summary), 'legal_other', `${summary.status} · ${id}`);
      const fields = visibleFields(u(id), summary);
      assert.equal(fields.includes('content'), false);
      assert.equal(fields.includes('attachments'), false);
    }
  }
  const taken: RequestSummary = { ...SUMMARIES.in_template, assignee: 'carla' };
  assert.ok(visibleFields(u('carla'), taken).includes('content'));
  const escalated: RequestSummary = { ...taken, status: 'in_specialized_review', assignee: null };
  assert.equal(visibleFields(u('carla'), escalated).includes('content'), false);
  const takenByTomas: RequestSummary = { ...escalated, assignee: 'tomas' };
  assert.deepEqual(visibleFields(u('tomas'), takenByTomas), ALL);
  assert.equal(visibleFields(u('carla'), takenByTomas).includes('content'), false);
});

test('CA-F5: irene (admin) es otro_empleado aunque su email esté entre los solicitantes y no ve campos', () => {
  const summary: RequestSummary = { ...SUMMARIES.in_template, requesters: ['irene.blanco@empresa.test'] };
  assert.equal(roleOn(u('irene'), summary), 'other_employee');
  assert.deepEqual(visibleFields(u('irene'), summary), []);
  for (const f of Object.values(SUMMARIES)) assert.equal(roleOn(u('irene'), f), 'other_employee');
});

test('CA-U1: puedeAcceder entrega: solo el solicitante con el pedido completado; los otros estados, otro empleado, admin con su email, Legales responsable y otra de Legales no', () => {
  const statuses = Object.keys(SUMMARIES) as (keyof typeof SUMMARIES)[];
  assert.equal(statuses.length, 8);
  for (const status of statuses) {
    const f: RequestSummary = { ...SUMMARIES.completed, status };
    assert.equal(canAccess('delivery', u('ana'), f), status === 'completed' ? 'allowed' : 'denied', status);
  }
  const completed = SUMMARIES.completed;
  assert.equal(canAccess('delivery', u('beto'), completed), 'denied');
  const withAdmin: RequestSummary = { ...completed, requesters: ['irene.blanco@empresa.test'] };
  assert.equal(canAccess('delivery', u('irene'), withAdmin), 'denied');
  assert.equal(canAccess('delivery', u('pablo'), completed), 'denied');
  assert.equal(canAccess('delivery', u('carla'), completed), 'denied');
  assert.equal(canAccess('delivery', undefined, completed), 'denied');
});

test('CA-U2: puedeAcceder adjunto coincide con camposVisibles incluye adjuntos para cada ficha y usuario, y niega sin usuario', () => {
  for (const f of Object.values(SUMMARIES)) {
    for (const user of USERS) {
      const expected = visibleFields(user, f).includes('attachments') ? 'allowed' : 'denied';
      assert.equal(canAccess('attachment', user, f), expected, `${f.status} · ${user.id}`);
    }
    assert.equal(canAccess('attachment', undefined, f), 'denied');
  }
});

test('CA-U3: decidirVisibles devuelve id, rol y campos de las fichas visibles en el orden recibido, sin otro_empleado ni campos vacíos, y [] sin usuario', () => {
  const summaries = Object.values(SUMMARIES);
  for (const user of USERS) {
    const expected: VisibleDecision[] = [];
    for (const f of summaries) {
      const fields = visibleFields(user, f);
      if (fields.length > 0) expected.push({ id: f.id, role: roleOn(user, f), fields });
    }
    const given = decideVisible(user, summaries);
    assert.deepEqual(given, expected, user.id);
    for (const d of given) {
      assert.notEqual(d.role, 'other_employee');
      assert.ok(d.fields.length > 0);
    }
  }
  const inverted = [...summaries].reverse();
  assert.deepEqual(decideVisible(u('carla'), inverted).map((d) => d.id), inverted.filter((f) => visibleFields(u('carla'), f).length > 0).map((f) => f.id));
  assert.deepEqual(decideVisible(undefined, summaries), []);
  assert.deepEqual(decideVisible(u('carla'), []), []);
  assert.deepEqual(decideVisible(u('irene'), summaries), []);
  assert.deepEqual(decideVisible(u('beto'), summaries), []);
});
