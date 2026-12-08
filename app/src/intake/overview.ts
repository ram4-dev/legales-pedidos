import type { IntakeStatus, Metric, MergeReason, Report, RequestType } from './types.ts';

// Orden de las categorías: el de las uniones de tipos.ts. Van siempre, con 0 si no hay.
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
  return `  ${name}: vp ${m.vp}, fp ${m.fp}, fn ${m.fn}, precisión ${m.precision.toFixed(2)}, recall ${m.recall.toFixed(2)}`;
}

// Solo cantidades, IDs, tipos, estados, motivos, nombres de campos y de archivos de la bandeja, y métricas (05 §5.10, §6).
export function overview(report: Report): string {
  const l: string[] = [];
  l.push(`${report.readMessages} mensajes, ${report.requests.length} pedidos`);

  l.push(`Errores de lectura: ${report.readErrors.length}`);
  for (const e of report.readErrors) l.push(`  ${e.file}: ${e.reason}`);

  l.push(`Pedidos por estado: ${counts(STATUSES, report.requests.map((p) => p.status))}`);
  l.push(`Pedidos por tipo: ${counts(TYPES, report.requests.map((p) => p.type))}`);
  l.push(`Fusiones: ${counts(REASONS, report.merges.map((f) => f.reason))}`);

  l.push(`Posibles duplicados: ${report.possibleDuplicates.length}`);
  for (const d of report.possibleDuplicates) l.push(`  ${d.requestId} con ${d.candidate}`);

  // Los pedidos de datos al solicitante los redacta Notificaciones; acá se cuentan los hechos pedido_incompleto.
  const withRequest = unique(report.events.filter((e) => e.action === 'incomplete_request').map((e) => e.requestId));
  l.push(`Pedidos de datos: ${withRequest.length}${withRequest.length > 0 ? ` (${withRequest.join(', ')})` : ''}`);
  l.push(`Derivaciones a Triage: ${report.referrals.length}`);

  const incomplete = report.requests.filter((p) => p.status === 'incomplete');
  l.push(
    incomplete.length === 0
      ? 'Incompletos al final: 0'
      : `Incompletos al final: ${incomplete.map((p) => `${p.id} [${p.missing.join(', ')}]`).join(', ')}`,
  );

  const ev = report.evaluation;
  if (ev === null) {
    l.push('Sin esperado.json: no se evalúa');
  } else {
    l.push('Evaluación');
    l.push(metric('Duplicados', ev.duplicates));
    const pd = ev.possibleDuplicates;
    l.push(`  Posibles duplicados: esperados ${pd.expected}, marcados ${pd.marked}, coinciden ${pd.match}`);
    l.push(metric('Faltantes al ingresar', ev.missingAtEntry));
    const p = ev.requests;
    l.push(`  Pedidos: esperados ${p.expected}, obtenidos ${p.obtained}, diferencias ${p.differences.length}`);
    for (const d of p.differences) {
      l.push(`    - ${d.source}${d.requestId === undefined ? '' : ` ${d.requestId}`}: ${d.problem}`);
    }
    const e = ev.readErrors;
    l.push(`  Errores de lectura: esperados ${e.expected}, obtenidos ${e.obtained}, coinciden ${e.match}`);
  }
  return l.join('\n');
}
