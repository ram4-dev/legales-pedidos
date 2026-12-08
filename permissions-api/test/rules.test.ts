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

test('CA-C27: WHAT_SEES matches the docs/decisions.md table cell by cell', () => {
  const md = readFileSync(new URL('../../docs/decisions.md', import.meta.url), 'utf8');
  const start = md.indexOf('## What each person sees of a request');
  assert.ok(start >= 0);
  const rest = md.slice(start + 1);
  const end = rest.search(/\n## /);
  const rows = (end < 0 ? rest : rest.slice(0, end)).split(/\r?\n/).filter((l) => l.startsWith('|'));
  assert.equal(rows.length, 6, 'header, separator and 4 rows');
  const cells = (l: string): string[] => l.split('|').slice(1, -1).map((c) => c.trim());
  assert.deepEqual(cells(rows[0] ?? '').slice(1), ['Status', 'Who took it', 'What is missing', 'Content', 'Attachments']);
  const roles: Readonly<Record<string, RoleOnRequest>> = {
    'Requester of P': 'requester',
    'Other employee': 'other_employee',
    'Legal person who took P': 'legal_assignee',
    'Another Legal person (assumption)': 'legal_other',
  };
  const seen = new Set<RoleOnRequest>();
  for (const row of rows.slice(2)) {
    const [label, ...marks] = cells(row);
    const role = roles[label ?? ''];
    assert.ok(role !== undefined, `unknown role «${label}»`);
    seen.add(role);
    assert.equal(marks.length, VISIBLE_FIELDS.length);
    VISIBLE_FIELDS.forEach((field, i) => {
      const mark = marks[i] ?? '';
      assert.ok(mark.startsWith('✔') || mark.startsWith('✘'), `unreadable cell «${mark}»`);
      assert.equal(WHAT_SEES[role].includes(field), mark.startsWith('✔'), `${role} · ${field}`);
    });
  }
  assert.equal(seen.size, 4);
});

test('CA-C28: visibleFields per role: assignee, another Legal person, requester, requester of another request and other employee', () => {
  const summary = SUMMARIES.in_template;   // laura and sofia, assignee carla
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
  // the email is compared in lowercase, and that holds for any role
  const upper: RequestSummary = { ...summary, requesters: ['LAURA.GOMEZ@Empresa.test'] };
  assert.deepEqual(visibleFields(u('laura'), upper), BASIC);
  const withBeto: RequestSummary = { ...summary, requesters: ['beto.sosa@empresa.test'] };
  assert.deepEqual(visibleFields(u('beto'), withBeto), BASIC);
});

test('CA-C28: an undefined user or summary gives [] like another employee', () => {
  const summary = SUMMARIES.in_template;
  const other = visibleFields(u('beto'), summary);
  assert.deepEqual(visibleFields(undefined, summary), other);
  assert.deepEqual(visibleFields(u('carla'), undefined), other);
  assert.deepEqual(visibleFields(undefined, undefined), []);
});

test('CA-C29: with no assignee nobody in Legal sees content; after escalating carla does not see it and tomas, once he takes it, does', () => {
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

test('CA-F5: irene (admin) is other_employee even if her email is among the requesters, and sees no fields', () => {
  const summary: RequestSummary = { ...SUMMARIES.in_template, requesters: ['irene.blanco@empresa.test'] };
  assert.equal(roleOn(u('irene'), summary), 'other_employee');
  assert.deepEqual(visibleFields(u('irene'), summary), []);
  for (const f of Object.values(SUMMARIES)) assert.equal(roleOn(u('irene'), f), 'other_employee');
});

test('CA-U1: canAccess delivery: only the requester with the request completed; not the other statuses, another employee, the admin with her email, the Legal assignee or another Legal person', () => {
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

test('CA-U2: canAccess attachment matches visibleFields including attachments for every summary and user, and denies without a user', () => {
  for (const f of Object.values(SUMMARIES)) {
    for (const user of USERS) {
      const expected = visibleFields(user, f).includes('attachments') ? 'allowed' : 'denied';
      assert.equal(canAccess('attachment', user, f), expected, `${f.status} · ${user.id}`);
    }
    assert.equal(canAccess('attachment', undefined, f), 'denied');
  }
});

test('CA-U3: decideVisible returns id, role and fields of the visible summaries in the order received, without other_employee or empty fields, and [] without a user', () => {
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
