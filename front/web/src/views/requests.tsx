import * as React from 'react';
import { Download, Inbox, MailWarning, Reply, Search, Send } from 'lucide-react';
import { downloadDelivery, sendMessage, request } from '@/api.ts';
import type { PublicUser } from '@/api.ts';
import { ActionButton, Field, Data, Heading, StatusBadge, isObject } from '@/components/common.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty.tsx';
import { Input } from '@/components/ui/input.tsx';
import { showMessage } from '@/message.ts';
import { MISSING, errorText, statusText } from '@/texts.ts';

interface Status { readonly id: string; readonly status?: string; readonly assignee?: string | null; readonly missing?: readonly string[] }

// The last thing Legal asked the requester about a request, and the requester's last message in that thread, to reply to it.
interface Thread { readonly title: string; readonly message: string; readonly replyTo?: { readonly id: string; readonly channel: string } }

// Reply draft: one line per field written as `Label: value`, with the label the Intake reads. The labels stay in Spanish because the Intake parses Spanish.
const RESPONSE_LABEL: Readonly<Record<string, string>> = {
  counterparty: 'Contraparte: ', purpose: 'Propósito: ', service_scope: 'Objeto del servicio: ', term: 'Plazo: ',
};
const draft = (missing: readonly string[]): string => missing.flatMap((f) => (RESPONSE_LABEL[f] === undefined ? [] : [RESPONSE_LABEL[f]])).join('\n');

const missingText = (missing: readonly string[] | undefined): string =>
  missing === undefined || missing.length === 0 ? 'Nothing' : missing.map((f) => MISSING[f] ?? f).join(', ');

// Each request is fetched with GET /requests/{id}/status: the screen shows what the server lets it see.
async function readStatus(id: string): Promise<{ status: number; summary?: Status }> {
  const r = await request('GET', `/requests/${encodeURIComponent(id)}/status`);
  return r.status === 200 && isObject(r.body) ? { status: 200, summary: r.body as unknown as Status } : { status: r.status };
}

function RequestCard({ e, users, testid, thread, onReply, own = false }: { e: Status; users: readonly PublicUser[]; testid?: string; thread?: Thread; onReply?: () => void; own?: boolean }): React.ReactElement {
  const name = e.assignee === undefined || e.assignee === null
    ? 'No assignee'
    : (users.find((u) => u.id === e.assignee)?.name ?? e.assignee);
  const missing = e.missing ?? [];
  const incomplete = e.status === 'incomplete' && missing.length > 0;
  return (
    <Card {...(testid === undefined ? {} : { 'data-testid': testid })} className={incomplete ? 'border-amber/45 gap-4' : 'gap-4'}>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle className="font-mono text-base">{e.id}</CardTitle>
        <StatusBadge status={e.status} />
      </CardHeader>
      <CardContent className="grid gap-4">
        <dl className="grid grid-cols-2 gap-4">
          <Data label="Assignee" field="assignee">{name}</Data>
          <Data label="Missing" field="missing">{missingText(e.missing)}</Data>
        </dl>
        {incomplete ? (
          <div data-testid="request-notice" className="bg-amber-soft text-amber grid gap-3 rounded-lg px-3 py-2.5 text-sm">
            <p className="flex gap-2">
              <MailWarning className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span className="font-medium">{`Legal needs: ${missingText(missing)}`}</span>
            </p>
            {thread !== undefined && onReply !== undefined ? (
              <Button size="sm" className="justify-self-start" data-testid={`reply-${e.id}`} onClick={onReply}>
                <Reply aria-hidden="true" />Reply
              </Button>
            ) : null}
          </div>
        ) : null}
        {own && e.status === 'completed' ? (
          <ActionButton size="sm" variant="outline" className="justify-self-start" data-testid={`download-${e.id}`} onAction={async () => {
            const s = await downloadDelivery(e.id);
            if (s !== 200) showMessage(statusText(s), true);
          }}><Download aria-hidden="true" />Download</ActionButton>
        ) : null}
      </CardContent>
    </Card>
  );
}

// Replying is sending one more message in the same thread, like answering an email: the Intake reads it like every other message.
function ReplyDialog({ request, thread, onClose, onFinish }: { request: Status | null; thread: Thread | undefined; onClose: () => void; onFinish: () => Promise<void> }): React.ReactElement {
  const [text, setText] = React.useState('');
  const [error, setError] = React.useState('');
  React.useEffect(() => { setText(draft(request?.missing ?? [])); setError(''); }, [request?.id, request?.missing]);

  async function send(): Promise<void> {
    if (request === null || thread?.replyTo === undefined) return;
    setError('');
    const r = await sendMessage({ channel: thread.replyTo.channel, body: text, repliesTo: thread.replyTo.id });
    if (r.status === 200) {
      onClose();
      await onFinish();
      showMessage(`Reply sent: ${request.id}`);
      return;
    }
    const key = isObject(r.body) ? r.body['error'] : undefined;
    setError(r.status === 400 && typeof key === 'string' ? errorText(key) : statusText(r.status));
  }

  return (
    <Dialog open={request !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent data-testid="reply-dialog" className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{thread?.title ?? `Reply to ${request?.id ?? ''}`}</DialogTitle>
          <DialogDescription className="sr-only">{`Reply in the thread of ${request?.id ?? 'your request'}`}</DialogDescription>
        </DialogHeader>
        {thread === undefined ? null : (
          <blockquote data-testid="reply-message-legal" className="bg-muted/60 border-border rounded-xl border-l-4 p-3 text-sm whitespace-pre-line">{thread.message}</blockquote>
        )}
        <Field id="reply-text" label="Your reply">
          <Textarea
            id="reply-text" data-testid="reply-text" rows={5} value={text}
            onChange={(ev) => { setText(ev.target.value); }}
            onKeyDown={(ev) => { if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); document.querySelector<HTMLButtonElement>('[data-testid="reply-send"]')?.click(); } }}
          />
        </Field>
        {error === '' ? null : <p data-testid="reply-error" role="alert" className="text-destructive text-sm font-medium">{error}</p>}
        <DialogFooter>
          <Button variant="outline" type="button" onClick={onClose}>Cancel</Button>
          <ActionButton data-testid="reply-send" onAction={send}><Send aria-hidden="true" />Send</ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MyRequestsView({ users }: { users: readonly PublicUser[] }): React.ReactElement {
  const [requests, setRequests] = React.useState<readonly Status[] | null>(null);
  const [searched, setSearched] = React.useState('');
  const [result, setResult] = React.useState<Status | string | null>(null);
  const [threads, setThreads] = React.useState<ReadonlyMap<string, Thread>>(new Map());
  const [replying, setReplying] = React.useState<Status | null>(null);

  const load = React.useCallback(async (): Promise<void> => {
    const r = await request('GET', '/api/my-requests');
    if (r.status !== 200 || !Array.isArray(r.body)) { showMessage(statusText(r.status), true); return; }
    const list: Status[] = [];
    for (const id of r.body as string[]) {
      const e = await readStatus(id);
      if (e.summary !== undefined) list.push(e.summary);
    }
    setRequests(list);
    // The last pending data request for each request, and the requester's last message in that thread.
    const [notices, sent] = await Promise.all([request('GET', '/api/notifications'), request('GET', '/api/simulator/sent')]);
    const fresh = new Map<string, Thread>();
    const own = Array.isArray(sent.body) ? (sent.body as unknown[]).filter(isObject) : [];
    for (const n of Array.isArray(notices.body) ? (notices.body as unknown[]).filter(isObject) : []) {
      if (n['reason'] !== 'missing_data' || n['replied'] === true || typeof n['requestId'] !== 'string') continue;
      const last = own.filter((m) => m['requestId'] === n['requestId']).at(-1);
      fresh.set(n['requestId'], {
        title: String(n['title']), message: String(n['message']),
        ...(typeof last?.['message'] === 'string' ? { replyTo: { id: last['message'], channel: String(last['channel']) } } : {}),
      });
    }
    setThreads(fresh);
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  async function search(): Promise<void> {
    showMessage('');
    const e = await readStatus(searched.trim());
    if (e.summary !== undefined) setResult(e.summary);
    else {
      setResult(statusText(e.status));
      if (e.status === 0) showMessage(statusText(0), true);
    }
  }

  const incomplete = requests?.filter((p) => p.status === 'incomplete').length ?? 0;

  return (
    <section data-testid="view-my-requests" className="grid gap-6">
      <Heading
        title="My requests"
        {...(incomplete === 0 ? {} : { description: `${incomplete} ${incomplete === 1 ? 'request awaits' : 'requests await'} your reply` })}
      />
      <div data-testid="my-requests">
        {requests === null ? null : requests.length === 0 ? (
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Inbox aria-hidden="true" /></EmptyMedia>
              <EmptyTitle data-testid="my-requests-empty">No requests</EmptyTitle>
              <EmptyDescription><a href="#simulator" className="text-primary font-medium underline underline-offset-4">Send one</a></EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {requests.map((p) => {
              const thread = threads.get(p.id);
              return thread?.replyTo === undefined
                ? <RequestCard key={p.id} e={p} users={users} testid={`request-${p.id}`} own />
                : <RequestCard key={p.id} e={p} users={users} testid={`request-${p.id}`} thread={thread} onReply={() => { setReplying(p); }} own />;
            })}
          </div>
        )}
      </div>

      <section className="grid gap-4 border-t pt-6">
        <header>
          <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight"><Search className="text-muted-foreground size-4" aria-hidden="true" />Search by ID</h3>
        </header>
        <form className="grid items-end gap-3 sm:max-w-xl sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={(ev) => { ev.preventDefault(); }}>
          <Field id="search-id" label="Request ID">
            <Input id="search-id" data-testid="search-id" placeholder="P-0007…" autoComplete="off" spellCheck={false} value={searched} onChange={(ev) => { setSearched(ev.target.value); }} />
          </Field>
          <ActionButton type="submit" data-testid="search-send" variant="secondary" onAction={search}>Search</ActionButton>
        </form>
        <div data-testid="search-result" className="sm:max-w-xl">
          {result === null ? null : typeof result === 'string'
            ? <p className="text-muted-foreground text-sm">{result}</p>
            : <RequestCard e={result} users={users} />}
        </div>
      </section>


      <ReplyDialog request={replying} thread={replying === null ? undefined : threads.get(replying.id)} onClose={() => { setReplying(null); }} onFinish={load} />
    </section>
  );
}
