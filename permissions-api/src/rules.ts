import type { VisibleField, VisibleDecision, RequestSummary, Access, AccessResult, RoleOnRequest, User } from '../../contract/src/index.ts';

// The permission rules. They live only here: app does not have this code, it asks this API.
export const WHAT_SEES: Readonly<Record<RoleOnRequest, readonly VisibleField[]>> = {
  requester: ['status', 'assignee', 'missing'],
  other_employee: [],
  legal_assignee: ['status', 'assignee', 'missing', 'content', 'attachments'],
  legal_other: ['status', 'assignee', 'missing'],
};

// 0) admin -> other_employee, for every request (even if their email is among the requesters)
// 1) legal and f.assignee === u.id -> legal_assignee (only the current assignee)
// 2) legal -> legal_other
// 3) f.requesters includes u.email (compared in lowercase), whatever the role -> requester
// 4) otherwise -> other_employee
export function roleOn(u: User, f: RequestSummary): RoleOnRequest {
  if (u.role === 'admin') return 'other_employee';
  if (u.role === 'legal') return f.assignee === u.id ? 'legal_assignee' : 'legal_other';
  const email = u.email.toLowerCase();
  if (f.requesters.some((s) => s.toLowerCase() === email)) return 'requester';
  return 'other_employee';
}

// u or f undefined -> [] (indistinguishable 404, deny by default). Otherwise WHAT_SEES[roleOn(u, f)].
export function visibleFields(u: User | undefined, f: RequestSummary | undefined): readonly VisibleField[] {
  if (u === undefined || f === undefined) return [];
  return WHAT_SEES[roleOn(u, f)];
}

// One decision per summary with visible fields, in the order received. u undefined -> [].
export function decideVisible(u: User | undefined, summaries: readonly RequestSummary[]): readonly VisibleDecision[] {
  if (u === undefined) return [];
  const r: VisibleDecision[] = [];
  for (const f of summaries) {
    const role = roleOn(u, f);
    const fields = WHAT_SEES[role];
    if (fields.length > 0) r.push({ id: f.id, role, fields: [...fields] });
  }
  return r;
}

// attachment: visibleFields(u, f) includes 'attachments' (only the current assignee).
// delivery: u is a requester of f and f.status === 'completed'. The admin is already other_employee in roleOn.
// u undefined -> 'denied'.
export function canAccess(a: Access, u: User | undefined, f: RequestSummary): AccessResult {
  if (u === undefined) return 'denied';
  const ok = a === 'attachment' ? visibleFields(u, f).includes('attachments') : roleOn(u, f) === 'requester' && f.status === 'completed';
  return ok ? 'allowed' : 'denied';
}
