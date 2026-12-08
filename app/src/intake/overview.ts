import type { IntakeStatus, Metric, MergeReason, Report, RequestType } from './types.ts';

// Category order: the one in the unions of types.ts. They are always listed, with 0 when there are none.
const STATUSES: readonly IntakeStatus[] = ['received', 'incomplete'];
const TYPES: readonly RequestType[] = ['nda', 'supplier', 'document_review', 'unknown'];
const REASONS: readonly MergeReason[] = ['thread', 'id_in_subject', 'duplicate'];

function counts<T extends string>(categories: readonly T[], values: readonly T[]): string {
  return categories.map((c) => `${c} ${values.filter((v) => v === c).length}`).join(', ');
}

function unique(xs: readonly string[]): string[] {
  return [...new Set(xs)];
}

function metric(name: string, m: Metric): string {
  return `  ${name}: tp ${m.vp}, fp ${m.fp}, fn ${m.fn}, precision ${m.precision.toFixed(2)}, recall ${m.recall.toFixed(2)}`;
}

// Only counts, IDs, types, statuses, reasons, field names, inbox file names and metrics (05 §5.10, §6).
export function overview(report: Report): string {
  const l: string[] = [];
  l.push(`${report.readMessages} messages, ${report.requests.length} requests`);

  l.push(`Read errors: ${report.readErrors.length}`);
  for (const e of report.readErrors) l.push(`  ${e.file}: ${e.reason}`);

  l.push(`Requests by status: ${counts(STATUSES, report.requests.map((p) => p.status))}`);
  l.push(`Requests by type: ${counts(TYPES, report.requests.map((p) => p.type))}`);
  l.push(`Merges: ${counts(REASONS, report.merges.map((f) => f.reason))}`);

  l.push(`Possible duplicates: ${report.possibleDuplicates.length}`);
  for (const d of report.possibleDuplicates) l.push(`  ${d.requestId} with ${d.candidate}`);

  // Notifications writes the data requests to the requester; here we count the incomplete_request events.
  const withRequest = unique(report.events.filter((e) => e.action === 'incomplete_request').map((e) => e.requestId));
  l.push(`Data requests: ${withRequest.length}${withRequest.length > 0 ? ` (${withRequest.join(', ')})` : ''}`);
  l.push(`Referrals to Triage: ${report.referrals.length}`);

  const incomplete = report.requests.filter((p) => p.status === 'incomplete');
  l.push(
    incomplete.length === 0
      ? 'Incomplete at end: 0'
      : `Incomplete at end: ${incomplete.map((p) => `${p.id} [${p.missing.join(', ')}]`).join(', ')}`,
  );

  const ev = report.evaluation;
  if (ev === null) {
    l.push('No expected.json: not evaluated');
  } else {
    l.push('Evaluation');
    l.push(metric('Duplicates', ev.duplicates));
    const pd = ev.possibleDuplicates;
    l.push(`  Possible duplicates: expected ${pd.expected}, marked ${pd.marked}, matching ${pd.match}`);
    l.push(metric('Missing at entry', ev.missingAtEntry));
    const p = ev.requests;
    l.push(`  Requests: expected ${p.expected}, got ${p.obtained}, differences ${p.differences.length}`);
    for (const d of p.differences) {
      l.push(`    - ${d.source}${d.requestId === undefined ? '' : ` ${d.requestId}`}: ${d.problem}`);
    }
    const e = ev.readErrors;
    l.push(`  Read errors: expected ${e.expected}, got ${e.obtained}, matching ${e.match}`);
  }
  return l.join('\n');
}
