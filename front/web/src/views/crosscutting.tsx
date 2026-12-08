import * as React from 'react';
import { Bell, CheckCircle2, Copy, Download, Filter, Hand, MailWarning, Paperclip } from 'lucide-react';
import { downloadDelivery, request } from '@/api.ts';
import type { PublicUser } from '@/api.ts';
import { ActionButton, Field, Heading, StatusBadge, DateTime, isObject, text } from '@/components/common.tsx';
import { Card, CardContent } from '@/components/ui/card.tsx';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table.tsx';
import { showMessage } from '@/message.ts';
import { CHANNELS, MISSING, statusText } from '@/texts.ts';

const REASONS: Readonly<Record<string, string>> = { missing_data: 'Faltan datos', taken: 'Tomado', completed: 'Completado', duplicate: 'Ya existía' };
const REASON_ICON: Readonly<Record<string, React.ComponentType<{ className?: string }>>> = { missing_data: MailWarning, taken: Hand, completed: CheckCircle2, duplicate: Copy };

// Lo que dice el servidor: la pantalla no filtra avisos ni decide quién ve la bandeja completa.
export function NoticeView(): React.ReactElement {
  const [notices, setNotices] = React.useState<readonly Record<string, unknown>[] | null>(null);
  React.useEffect(() => {
    void (async () => {
      const r = await request('GET', '/api/notifications');
      if (r.status !== 200 || !Array.isArray(r.body)) { showMessage(statusText(r.status), true); return; }
      setNotices((r.body as unknown[]).filter(isObject).reverse());   // el más nuevo primero
    })();
  }, []);

  return (
    <section data-testid="view-notices" className="grid gap-6">
      <Heading title="Avisos" />
      <div data-testid="notices">
        {notices === null ? null : notices.length === 0 ? (
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Bell aria-hidden="true" /></EmptyMedia>
              <EmptyTitle data-testid="notices-empty">Sin avisos</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="grid gap-3">
            {notices.map((n, i) => {
              const reason = text(n['reason']);
              const Icon = REASON_ICON[reason] ?? Bell;
              const replied = n['replied'] === true;
              const missing = Array.isArray(n['missing']) ? (n['missing'] as string[]).map((f) => MISSING[f] ?? f).join(', ') : '';
              return (
                <li key={i} data-testid="notice" data-replied={replied ? '' : undefined} className="bg-card border-border/70 flex gap-3 rounded-2xl border p-4 shadow-[0_1px_2px_0_oklch(0.2_0.02_262/0.05)]">
                  <span className={reason === 'missing_data' && !replied ? 'bg-amber-soft text-amber grid size-10 shrink-0 place-items-center rounded-xl' : 'bg-muted text-muted-foreground grid size-10 shrink-0 place-items-center rounded-xl'}>
                    <Icon className="size-5" />
                  </span>
                  <div className="grid min-w-0 flex-1 gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong data-field="reason" className="text-sm">{REASONS[reason] ?? reason}</strong>
                      <span className="text-muted-foreground font-mono text-xs" data-field="request">{text(n['requestId'])}</span>
                      {replied
                        ? <span data-field="replied" className="bg-muted text-muted-foreground ml-auto inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-medium"><CheckCircle2 className="size-3.5" aria-hidden="true" />Respondido</span>
                        : typeof n['status'] === 'string' ? <StatusBadge status={n['status']} className="ml-auto" /> : null}
                    </div>
                    {missing === '' ? null : <p className={replied ? 'text-muted-foreground text-sm' : 'text-sm'}>{replied ? 'Pedía: ' : 'Falta: '}<span data-field="missing" className="font-medium">{missing}</span></p>}
                    {typeof n['to'] === 'string' ? (
                      <p className="text-muted-foreground truncate text-xs">
                        {typeof n['channel'] === 'string' ? <><span data-field="channel">{CHANNELS[n['channel']] ?? n['channel']}</span>{' · '}</> : null}
                        <span data-field="to">{n['to']}</span>
                      </p>
                    ) : null}
                    {isObject(n['attachment']) ? (
                      <div data-field="attachment" className="flex flex-wrap items-center gap-2">
                        <span className="bg-muted inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 font-mono text-xs"><Paperclip className="size-3.5" aria-hidden="true" />{text(n['attachment']['name'])}</span>
                        <ActionButton size="sm" variant="outline" data-testid={`download-notice-${text(n['requestId'])}`} onAction={async () => {
                          const s = await downloadDelivery(text(n['requestId']));
                          if (s !== 200) showMessage(statusText(s), true);
                        }}><Download aria-hidden="true" />Descargar</ActionButton>
                      </div>
                    ) : null}
                    {typeof n['message'] === 'string' ? (
                      <details className="group mt-1">
                        <summary className="text-primary flex min-h-11 cursor-pointer items-center text-sm font-medium">Ver mensaje</summary>
                        <div data-field="message" className="bg-muted/60 grid gap-2 rounded-xl p-3 text-sm">
                          <p className="font-medium">{text(n['title'])}</p>
                          <p className="whitespace-pre-line">{n['message']}</p>
                        </div>
                      </details>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

export function AuditView({ users }: { users: readonly PublicUser[] }): React.ReactElement {
  const [filter, setFilter] = React.useState('');
  const [entries, setEntries] = React.useState<readonly Record<string, unknown>[] | null>(null);
  const whoOf = (q: unknown): string => {
    if (!isObject(q)) return '';
    if (q['kind'] === 'user') return users.find((u) => u.id === q['id'])?.name ?? text(q['id']);
    if (q['kind'] === 'module') return text(q['module']);
    return 'Sin identificar';
  };

  const load = React.useCallback(async (id: string): Promise<void> => {
    showMessage('');
    const r = await request('GET', id === '' ? '/api/audit' : `/api/audit?requestId=${encodeURIComponent(id)}`);
    if (r.status !== 200 || !Array.isArray(r.body)) { showMessage(statusText(r.status), true); return; }
    setEntries((r.body as unknown[]).filter(isObject));
  }, []);
  React.useEffect(() => { void load(''); }, [load]);

  return (
    <section data-testid="view-audit" className="grid gap-6">
      <Heading title="Auditoría" />
      <Card className="gap-4">
        <CardContent>
          <form className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={(ev) => { ev.preventDefault(); }}>
            <Field id="audit-filter" label="ID del pedido">
              <Input id="audit-filter" data-testid="audit-filter" placeholder="P-0007…" autoComplete="off" spellCheck={false} value={filter} onChange={(ev) => { setFilter(ev.target.value); }} />
            </Field>
            <ActionButton type="submit" variant="secondary" data-testid="audit-apply" onAction={() => load(filter.trim())}><Filter aria-hidden="true" />Filtrar</ActionButton>
          </form>
        </CardContent>
        <CardContent data-testid="audit">
          {entries === null ? null : entries.length === 0 ? <p className="text-muted-foreground text-sm">Sin entradas</p> : (
            <Table className="max-md:block">
              <TableHeader className="max-md:hidden">
                <TableRow>
                  <TableHead>Cuándo</TableHead>
                  <TableHead>Pedido</TableHead>
                  <TableHead>Acción</TableHead>
                  <TableHead>Quién</TableHead>
                  <TableHead>Origen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="max-md:grid max-md:gap-2">
                {entries.map((e, i) => (
                  <TableRow key={i} data-testid="entry" className="max-md:grid max-md:gap-1.5 max-md:rounded-xl max-md:border max-md:p-3 max-md:hover:bg-transparent">
                    <TableCell data-label="Cuándo" className="text-muted-foreground text-xs max-md:flex max-md:gap-3 max-md:p-0 max-md:whitespace-normal max-md:before:text-muted-foreground max-md:before:w-20 max-md:before:shrink-0 max-md:before:text-xs max-md:before:leading-5 max-md:before:content-[attr(data-label)]" data-field="at"><DateTime iso={text(e['at'])} /></TableCell>
                    <TableCell data-label="Pedido" className="font-mono text-xs max-md:flex max-md:gap-3 max-md:p-0 max-md:whitespace-normal max-md:before:text-muted-foreground max-md:before:w-20 max-md:before:shrink-0 max-md:before:text-xs max-md:before:leading-5 max-md:before:content-[attr(data-label)]" data-field="request">{text(e['requestId'])}</TableCell>
                    <TableCell data-label="Acción" data-field="action" className="font-medium max-md:flex max-md:gap-3 max-md:p-0 max-md:whitespace-normal max-md:before:text-muted-foreground max-md:before:w-20 max-md:before:shrink-0 max-md:before:text-xs max-md:before:leading-5 max-md:before:content-[attr(data-label)]">{text(e['action'])}</TableCell>
                    <TableCell data-label="Quién" data-field="who" className="max-md:flex max-md:gap-3 max-md:p-0 max-md:whitespace-normal max-md:before:text-muted-foreground max-md:before:w-20 max-md:before:shrink-0 max-md:before:text-xs max-md:before:leading-5 max-md:before:content-[attr(data-label)]">{whoOf(e['who'])}</TableCell>
                    <TableCell data-label="Origen" className="text-muted-foreground max-md:flex max-md:gap-3 max-md:p-0 max-md:whitespace-normal max-md:before:text-muted-foreground max-md:before:w-20 max-md:before:shrink-0 max-md:before:text-xs max-md:before:leading-5 max-md:before:content-[attr(data-label)]" data-field="source">{text(e['source'])}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

const ratio = (p: unknown): string => {
  if (!isObject(p)) return '';
  return `${String(p['numerator'])} de ${String(p['denominator'])}${typeof p['percentage'] === 'number' ? ` (${Math.round(p['percentage'])} %)` : ''}`;
};
const minutes = (ms: unknown): string => (typeof ms === 'number' ? `${Math.round(ms / 60000)} min` : 'sin datos');
const overview = (r: unknown): string => (isObject(r) ? `${String(r['n'])} pedidos · mediana ${minutes(r['medianMs'])} · p90 ${minutes(r['p90Ms'])}` : '');
type Value = string | readonly (readonly [string, string])[];
const TRACKS: Readonly<Record<string, string>> = { template: 'Plantilla', drafting: 'Redacción', specialized_review: 'Revisión especializada' };

const INDICATORS: readonly (readonly [string, string])[] = [
  ['completedByPersonWeek', 'Completados por persona y semana'],
  ['resolvedByTemplate', 'Resueltos por plantilla'],
  ['incompleteAtEntry', 'Incompletos al ingresar'],
  ['escalations', 'Escalamientos'],
  ['deniedAccesses', 'Accesos denegados'],
  ['detectedDuplicates', 'Duplicados'],
  ['cycleByTrack', 'Ciclo por ruta'],
  ['queueByTrack', 'Espera hasta asignar'],
];

export function MetricsView({ users }: { users: readonly PublicUser[] }): React.ReactElement {
  const [values, setValues] = React.useState<Readonly<Record<string, Value>> | null>(null);
  React.useEffect(() => {
    void (async () => {
      const r = await request('GET', '/api/metrics');
      if (r.status !== 200 || !isObject(r.body)) { showMessage(statusText(r.status), true); return; }
      const m = r.body;
      const v: Record<string, Value> = {};
      const byPerson = Array.isArray(m['completedByPersonWeek']) ? (m['completedByPersonWeek'] as unknown[]).filter(isObject) : [];
      v['completedByPersonWeek'] = byPerson.length === 0 ? 'Sin datos'
        : byPerson.map((x) => [`${users.find((u) => u.id === x['user'])?.name ?? text(x['user'])} · ${text(x['week'])}`, String(x['completed'])] as const);
      for (const key of ['cycleByTrack', 'queueByTrack']) {
        const byTrack = isObject(m[key]) ? m[key] : {};
        const rows = Object.entries(byTrack).map(([track, x]) => [TRACKS[track] ?? track, overview(x)] as const);
        v[key] = rows.length === 0 ? 'Sin datos' : rows;
      }
      for (const key of ['resolvedByTemplate', 'incompleteAtEntry', 'escalations', 'deniedAccesses']) v[key] = ratio(m[key]);
      v['detectedDuplicates'] = String(m['detectedDuplicates']);
      setValues(v);
    })();
  }, [users]);

  return (
    <section data-testid="view-metrics" className="grid gap-6">
      <Heading title="Métricas" />
      <div data-testid="metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {values === null ? null : INDICATORS.map(([key, title]) => {
          const value = values[key] ?? '';
          const list = typeof value !== 'string';
          return (
            <Card key={key} data-indicator={key} className={list ? 'gap-3 py-5 sm:col-span-2 lg:col-span-3' : 'gap-1 py-5'}>
              <CardContent className="grid gap-1">
                <h3 className="text-muted-foreground text-sm font-medium">{title}</h3>
                {list ? (
                  <ul className="divide-border/70 mt-1 grid divide-y">
                    {value.map(([name, data]) => (
                      <li key={name} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-sm">
                        <span className="font-medium">{name}</span>
                        <span className="text-muted-foreground tabular-nums">{data}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-2xl leading-tight font-semibold tracking-tight tabular-nums">{value}</p>}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
