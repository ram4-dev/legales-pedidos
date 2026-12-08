import type {
  Difference, ReadError, Expected, Evaluation, Metric, Request, IntakeResult,
} from './types.ts';

type ExpectedRequest = Expected['requests'][number];

function key(...parts: string[]): string {
  return parts.join('\u0000');
}

function sourceOf(request: Request): string {
  return request.messages[0] ?? request.id;
}

function expectedSource(p: ExpectedRequest): string {
  const m = p.messages.find((x) => x.reason === 'source') ?? p.messages[0];
  return m?.sourceId ?? '';
}

function count(obtained: Set<string>, expected: Set<string>): { vp: number; fp: number; fn: number } {
  let vp = 0;
  for (const k of obtained) if (expected.has(k)) vp += 1;
  return { vp, fp: obtained.size - vp, fn: expected.size - vp };
}

export function metric(vp: number, fp: number, fn: number): Metric {
  return {
    vp, fp, fn,
    precision: vp + fp === 0 ? 1 : vp / (vp + fp),
    recall: vp + fn === 0 ? 1 : vp / (vp + fn),
  };
}

function list(xs: readonly string[]): string {
  return `[${xs.join(', ')}]`;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((x) => sb.has(x));
}

function differencesOf(source: string, obtained: Request, expected: ExpectedRequest): Difference[] {
  const base = { source, requestId: obtained.id };
  const out: Difference[] = [];
  if (obtained.type !== expected.type) {
    out.push({ ...base, problem: `type: expected ${expected.type}, got ${obtained.type}` });
  }
  if (obtained.status !== expected.status) {
    out.push({ ...base, problem: `status: expected ${expected.status}, got ${obtained.status}` });
  }
  const sa = expected.requesters;
  const sb = obtained.requesters;
  if (sa.length !== sb.length || sa.some((x, i) => x !== sb[i])) {
    out.push({ ...base, problem: `requesters: expected ${list(sa)}, got ${list(sb)}` });
  }
  if (!sameSet(expected.missing, obtained.missing)) {
    out.push({ ...base, problem: `missing: expected ${list(expected.missing)}, got ${list(obtained.missing)}` });
  }
  return out;
}

export function evaluate(r: IntakeResult, errors: readonly ReadError[], e: Expected): Evaluation {
  const byId = new Map<string, Request>();
  const bySource = new Map<string, Request>();
  for (const p of r.requests) {
    byId.set(p.id, p);
    const o = sourceOf(p);
    if (!bySource.has(o)) bySource.set(o, p);
  }

  // Duplicados
  const obtainedDup = new Set<string>();
  for (const f of r.merges) {
    if (f.reason !== 'duplicate') continue;
    const destination = byId.get(f.requestId);
    obtainedDup.add(key(f.sourceId, destination ? sourceOf(destination) : f.requestId));
  }
  const expectedDup = new Set<string>();
  for (const p of e.requests) {
    const o = expectedSource(p);
    for (const m of p.messages) if (m.reason === 'duplicate') expectedDup.add(key(m.sourceId, o));
  }
  const c = count(obtainedDup, expectedDup);

  // Posibles duplicados
  const obtainedPos = new Set(
    r.possibleDuplicates.map((d) => key(d.sourceId, byId.get(d.candidate)?.messages[0] ?? d.candidate)),
  );
  const expectedPos = new Set(e.possibleDuplicates.map((d) => key(d.sourceId, d.sourceCandidate)));

  // Faltantes al ingresar
  const obtainedMissing = new Set<string>();
  for (const p of r.requests) {
    const ev = r.events.find((x) => x.action === 'incomplete_request' && x.requestId === p.id);
    for (const field of ev?.detail.fields ?? []) obtainedMissing.add(key(sourceOf(p), field));
  }
  const expectedMissing = new Set<string>();
  for (const p of e.requests) {
    const o = expectedSource(p);
    for (const field of p.missingAtEntry) expectedMissing.add(key(o, field));
  }
  const f = count(obtainedMissing, expectedMissing);

  // Pedidos y diferencias
  const differences: Difference[] = [];
  const paired = new Set<Request>();
  for (const p of e.requests) {
    const source = expectedSource(p);
    const obtained = bySource.get(source);
    if (!obtained || paired.has(obtained)) {
      differences.push({ source, problem: 'falta pedido' });
      continue;
    }
    paired.add(obtained);
    differences.push(...differencesOf(source, obtained, p));
  }
  for (const p of r.requests) {
    if (!paired.has(p)) differences.push({ source: sourceOf(p), requestId: p.id, problem: 'pedido sobrante' });
  }

  // Errores de lectura
  const obtainedErr = new Set(errors.map((x) => key(x.file, x.reason)));
  const expectedErr = new Set(e.readErrors.map((x) => key(x.file, x.reason)));

  return {
    duplicates: metric(c.vp, c.fp, c.fn),
    possibleDuplicates: {
      expected: e.possibleDuplicates.length,
      marked: r.possibleDuplicates.length,
      match: count(obtainedPos, expectedPos).vp,
    },
    missingAtEntry: metric(f.vp, f.fp, f.fn),
    requests: { expected: e.requests.length, obtained: r.requests.length, differences },
    readErrors: {
      expected: e.readErrors.length,
      obtained: errors.length,
      match: count(obtainedErr, expectedErr).vp,
    },
  };
}
