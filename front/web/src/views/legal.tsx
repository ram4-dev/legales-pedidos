import * as React from 'react';
import { ArrowUpRight, CheckCheck, Download, Eye, FileUp, FolderOpen, PackageCheck, UserRound } from 'lucide-react';
import { downloadAttachment, request } from '@/api.ts';
import type { PublicUser } from '@/api.ts';
import { ActionButton, Data, Heading, StatusBadge, DateTime, withUnit, isObject } from '@/components/common.tsx';
import { Badge } from '@/components/ui/badge.tsx';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Separator } from '@/components/ui/separator.tsx';
import { cn } from '@/lib/utils.ts';
import { showMessage } from '@/message.ts';
import { MISSING, TYPES, errorText, statusText } from '@/texts.ts';

interface Row { readonly id: string; readonly type: string; readonly status?: string; readonly assignee?: string | null; readonly missing?: readonly string[] }
interface Board { readonly incomplete: readonly Row[]; readonly mine: readonly Row[] }
interface Version { readonly version: number; readonly bytes: number; readonly uploadedBy: string; readonly at: string }
interface Attachment { readonly name: string; readonly mimeType: string; readonly bytes: number }
interface Detail {
  readonly id: string; readonly status?: string; readonly assignee?: string | null; readonly missing?: readonly string[];
  readonly content?: { readonly fields: Readonly<Record<string, string>>; readonly versions: readonly Version[] };
  readonly attachments?: readonly Attachment[];
}
type Open = { readonly id: string; readonly detail?: Detail; readonly error?: string };

const IN_TRACK = ['in_template', 'in_drafting', 'in_specialized_review'];
const FIELDS: Readonly<Record<string, string>> = { counterparty: 'Contraparte', purpose: 'Propósito', service_scope: 'Objeto del servicio', term: 'Plazo' };
const missingText = (missing: readonly string[] | undefined): string => (missing ?? []).map((x) => MISSING[x] ?? x).join(', ');

function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function Empty({ testid, text = 'No hay pedidos' }: { testid: string; text?: string }): React.ReactElement {
  return <p data-testid={testid} className="text-muted-foreground rounded-xl border border-dashed px-3 py-6 text-center text-sm">{text}</p>;
}

// Encabezado de sección con su conteo: el número acompaña al título en lugar de una tarjeta de métricas aparte.
function SectionTitle({ title, count, description, children }: { title: string; count: number; description?: string; children?: React.ReactNode }): React.ReactElement {
  return (
    <header className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          {title}
          <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-medium tabular-nums">{count}</span>
        </h3>
        {description === undefined ? null : <p className="text-muted-foreground mt-1 text-sm">{description}</p>}
      </div>
      {children}
    </header>
  );
}

interface Ops {
  readonly nameOf: (id: string | null | undefined) => string;
  readonly see: (id: string) => Promise<void>;
  readonly action: (type: string, id: string) => Promise<void>;
  readonly upload: (id: string, entry: HTMLInputElement | null) => Promise<void>;
}

function RequestRow({ f, ops, children, highlighted }: { f: Row; ops: Ops; children?: React.ReactNode; highlighted?: boolean }): React.ReactElement {
  const missing = missingText(f.missing);
  return (
    <li data-testid={`row-${f.id}`} className={cn('bg-card grid gap-3 rounded-xl border border-border/70 p-3 shadow-[0_1px_2px_0_oklch(0.2_0.02_262/0.05)]', highlighted === true && 'border-primary/35')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-semibold">{f.id}</span>
        <Badge variant="secondary" className="px-2 py-0.5">{TYPES[f.type] ?? f.type}</Badge>
        <StatusBadge status={f.status} className="ml-auto" />
      </div>
      <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {f.assignee === undefined ? null : (
          <span className="flex items-center gap-1"><UserRound className="size-3.5" aria-hidden="true" /><span data-field="assignee">{ops.nameOf(f.assignee)}</span></span>
        )}
        {missing === '' ? null : <span className="text-amber font-medium">Falta: <span data-field="missing">{missing}</span></span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <ActionButton size="sm" variant="outline" data-action="see" onAction={() => ops.see(f.id)}><Eye aria-hidden="true" />Ver</ActionButton>
        {children}
      </div>
    </li>
  );
}

// Tarjeta del kanban: solo ID, tipo y las acciones que valen en su columna. El responsable es quien mira.
function MyCard({ f, ops }: { f: Row; ops: Ops }): React.ReactElement {
  const file = React.useRef<HTMLInputElement>(null);
  const inTrack = f.status !== undefined && IN_TRACK.includes(f.status);
  return (
    <li data-testid={`row-${f.id}`} className="bg-card border-border/70 grid gap-3 rounded-xl border p-3 shadow-[0_1px_2px_0_oklch(0.2_0.02_262/0.05)]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-semibold">{f.id}</span>
        <Badge variant="secondary" className="px-2 py-0.5">{TYPES[f.type] ?? f.type}</Badge>
      </div>
      <div className="flex flex-wrap gap-2">
        <ActionButton size="sm" variant="outline" data-action="see" onAction={() => ops.see(f.id)}><Eye aria-hidden="true" />Ver</ActionButton>
        {inTrack ? (
          <>
            <input
              ref={file} type="file" hidden data-testid={`file-${f.id}`} aria-label={`Versión de ${f.id}`}
              onChange={() => { void ops.upload(f.id, file.current); }}
            />
            <ActionButton size="sm" variant="outline" data-action="upload" onAction={async () => { file.current?.click(); }}><FileUp aria-hidden="true" />Versión</ActionButton>
          </>
        ) : null}
        {f.status === 'in_template' ? <ActionButton size="sm" variant="secondary" data-action="escalate" onAction={() => ops.action('escalate', f.id)}><ArrowUpRight aria-hidden="true" />Escalar</ActionButton> : null}
        {inTrack ? <ActionButton size="sm" variant="secondary" data-action="mark_ready" onAction={() => ops.action('mark_ready', f.id)}><PackageCheck aria-hidden="true" />Listo</ActionButton> : null}
        {f.status === 'ready_for_delivery' ? <ActionButton size="sm" data-action="complete" onAction={() => ops.action('complete', f.id)}><CheckCheck aria-hidden="true" />Entregar</ActionButton> : null}
      </div>
    </li>
  );
}

const COLUMNS: readonly (readonly [string, string, (status: string | undefined) => boolean])[] = [
  ['in_progress', 'En curso', (e) => e !== undefined && IN_TRACK.includes(e)],
  ['ready_for_delivery', 'Listo para entrega', (e) => e === 'ready_for_delivery'],
  ['completed', 'Completado', (e) => e === 'completed'],
];

export function LegalView({ users, me }: { users: readonly PublicUser[]; me: PublicUser }): React.ReactElement {
  const [board, setBoard] = React.useState<Board | null>(null);
  const [open, setOpen] = React.useState<Open | null>(null);
  const [openId, setOpenId] = React.useState('');
  const nameOf = (id: string | null | undefined): string =>
    id === null || id === undefined ? 'Sin responsable' : (users.find((u) => u.id === id)?.name ?? id);

  const errorMessage = (body: unknown, status: number): string => {
    if (isObject(body) && typeof body['error'] === 'string') {
      const who = typeof body['assignee'] === 'string' ? nameOf(body['assignee']) : undefined;
      return errorText(body['error'], who);
    }
    return statusText(status);
  };

  const load = React.useCallback(async (): Promise<void> => {
    const r = await request('GET', '/api/legal/board');
    if (r.status !== 200 || !isObject(r.body)) { showMessage(statusText(r.status), true); return; }
    setBoard(r.body as unknown as Board);
  }, []);
  React.useEffect(() => { void load(); }, [load]);

  async function action(type: string, id: string): Promise<void> {
    const r = await request('POST', '/api/legal/actions', { commandId: crypto.randomUUID(), type, requestId: id });
    if (r.status === 200) showMessage('');
    else showMessage(errorMessage(r.body, r.status), true);
    await load();
  }

  async function upload(id: string, entry: HTMLInputElement | null): Promise<void> {
    const file = entry?.files?.[0];
    if (entry === null || file === undefined) { showMessage('Elegí un archivo', true); return; }
    const contentBase64 = base64Of(new Uint8Array(await file.arrayBuffer()));
    const r = await request('POST', '/api/legal/versions', { commandId: crypto.randomUUID(), requestId: id, contentBase64 });
    if (r.status === 200 && isObject(r.body)) showMessage(typeof r.body['version'] === 'number' ? `Versión ${r.body['version']}` : 'Sin cambio');
    else showMessage(errorMessage(r.body, r.status), true);
    entry.value = '';
    await load();
  }

  // El detalle es lo que devuelve GET /pedidos/{id}: solo las secciones que traen contenido o adjuntos.
  async function openDetail(id: string): Promise<void> {
    showMessage('');
    const r = await request('GET', `/requests/${encodeURIComponent(id)}`);
    if (r.status === 200 && isObject(r.body)) { setOpen({ id, detail: r.body as unknown as Detail }); return; }
    setOpen({ id, error: statusText(r.status) });
    if (r.status === 0) showMessage(statusText(0), true);
  }

  const ops: Ops = { nameOf, see: openDetail, action, upload };
  const d = open?.detail;

  return (
    <section data-testid="view-legal" className="grid gap-6">
      <Heading title="Legales">
        <form className="flex w-full items-end gap-2 sm:w-auto" onSubmit={(ev) => { ev.preventDefault(); }}>
          <div className="grid min-w-0 flex-1 gap-1.5">
            <label htmlFor="legal-open-id" className="text-muted-foreground text-xs font-medium">Abrir por ID</label>
            <Input id="legal-open-id" data-testid="legal-open-id" placeholder="P-0007…" autoComplete="off" spellCheck={false} value={openId} onChange={(ev) => { setOpenId(ev.target.value); }} className="sm:w-36" />
          </div>
          <ActionButton type="submit" variant="secondary" data-testid="legal-open" onAction={() => openDetail(openId.trim())}><FolderOpen aria-hidden="true" />Abrir</ActionButton>
        </form>
      </Heading>

      {board === null ? null : (
        <>
          <section data-testid="legal-mine" className="grid gap-3">
            <SectionTitle title="Asignados a mí" count={board.mine.length} />
            {board.mine.length === 0 ? <Empty testid="empty-mine" text="Sin pedidos asignados" /> : (
              <div className="grid gap-3 md:grid-cols-3">
                {COLUMNS.map(([key, title, goes]) => {
                  const rows = board.mine.filter((f) => goes(f.status));
                  return (
                    <section key={key} data-testid={`column-${key}`} className="bg-muted/50 grid content-start gap-2 rounded-2xl p-2">
                      <h4 className="flex items-center justify-between px-2 pt-1 text-sm font-semibold">
                        {title}
                        <span className="text-muted-foreground text-xs font-medium tabular-nums">{rows.length}</span>
                      </h4>
                      {rows.length === 0 ? <p className="text-muted-foreground px-2 pb-2 text-sm">—</p> : (
                        <ul className="grid gap-2">{rows.map((f) => <MyCard key={f.id} f={f} ops={ops} />)}</ul>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </section>

          <section data-testid="legal-incomplete" className="grid gap-3">
            <SectionTitle title="Esperan datos" count={board.incomplete.length} />
            {board.incomplete.length === 0 ? <Empty testid="empty-incomplete" /> : (
              <ul className="grid gap-3 md:grid-cols-2">{board.incomplete.map((f) => <RequestRow key={f.id} f={f} ops={ops} />)}</ul>
            )}
          </section>
        </>
      )}

      <Dialog open={open !== null} onOpenChange={(a) => { if (!a) setOpen(null); }}>
        <DialogContent data-testid="detail" className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-3 pr-10 font-mono">
              {d?.id ?? open?.id ?? ''}
              {d === undefined ? null : <StatusBadge status={d.status} className="font-sans" />}
            </DialogTitle>
            <DialogDescription className="sr-only">Detalle del pedido</DialogDescription>
          </DialogHeader>
          {d === undefined ? <p className="text-sm">{open?.error ?? ''}</p> : (
            <div className="grid gap-5">
              <dl className="grid grid-cols-2 gap-4">
                <Data label="Responsable" field="assignee">{nameOf(d.assignee)}</Data>
                <Data label="Falta" field="missing">{d.missing === undefined || d.missing.length === 0 ? 'Nada' : missingText(d.missing)}</Data>
              </dl>
              {d.content === undefined ? null : (
                <>
                  <Separator />
                  <div data-field="content" className="grid gap-2">
                    <h4 className="text-sm font-semibold">Campos</h4>
                    {Object.keys(d.content.fields).length === 0 ? <p data-testid="empty-content" className="text-muted-foreground text-sm">Sin campos</p> : (
                      <dl className="grid gap-3 sm:grid-cols-2">
                        {Object.entries(d.content.fields).map(([k, v]) => <Data key={k} label={FIELDS[k] ?? k}>{v}</Data>)}
                      </dl>
                    )}
                  </div>
                  <div data-field="versions" className="grid gap-2">
                    <h4 className="text-sm font-semibold">Versiones</h4>
                    {d.content.versions.length === 0 ? <p data-testid="empty-versions" className="text-muted-foreground text-sm">Sin versiones</p> : (
                      <ol className="grid gap-2">
                        {d.content.versions.map((v) => (
                          <li key={v.version} className="bg-muted/50 flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm">
                            <span className="font-medium">{`Versión ${v.version}`}</span>
                            <span className="text-muted-foreground text-xs">{`${withUnit(v.bytes, 'bytes')} · ${nameOf(v.uploadedBy)} · `}<DateTime iso={v.at} /></span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </>
              )}
              {d.attachments === undefined ? null : (
                <div data-field="attachments" className="grid gap-2">
                  <h4 className="text-sm font-semibold">Adjuntos</h4>
                  {d.attachments.length === 0 ? <p data-testid="empty-attachments" className="text-muted-foreground text-sm">Sin adjuntos</p> : (
                    <ul className="grid gap-2">
                      {d.attachments.map((a, i) => (
                        <li key={`${a.name}-${i}`} data-testid="attachment" className="bg-muted/50 flex flex-wrap items-center justify-between gap-2 rounded-lg py-1 pr-1 pl-3 text-sm">
                          <span className="min-w-0 break-all">{`${a.name} · ${a.mimeType} · ${withUnit(a.bytes, 'bytes')}`}</span>
                          <ActionButton size="sm" variant="outline" data-testid={`attachment-download-${i}`} onAction={async () => {
                            const s = await downloadAttachment(open?.id ?? '', i, a.name);
                            if (s !== 200) showMessage(statusText(s), true);
                          }}><Download aria-hidden="true" />Descargar</ActionButton>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
