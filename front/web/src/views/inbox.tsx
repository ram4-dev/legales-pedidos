import * as React from 'react';
import { Download, Mail, MessageCircle, Paperclip, Reply, Send, X } from 'lucide-react';
import { downloadDelivery, sendMessage, request, sentText } from '@/api.ts';
import type { ChosenFile, SentText } from '@/api.ts';
import { Attachments } from '@/components/attachments.tsx';
import { ActionButton, DateTime, isObject, text } from '@/components/common.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import { cn } from '@/lib/utils.ts';
import { showMessage } from '@/message.ts';
import { errorText, statusText } from '@/texts.ts';

// Lo que el solicitante ve en su correo y en su chat: lo que mandó y lo que Legales le respondió en ese mismo canal.
// Las respuestas son los avisos de Notificaciones (`titulo`, `mensaje`, `adjunto`): la plataforma no es su bandeja.
interface Sent {
  readonly type: 'sent'; readonly message: string; readonly channel: string; readonly requestId: string; readonly at: string;
  readonly text?: SentText;   // lo que escribió, desde su buzón simulado
}
interface Response {
  readonly type: 'response'; readonly key: string; readonly channel: string; readonly requestId: string; readonly at: string;
  readonly title: string; readonly message: string; readonly attachment?: string; readonly pending: boolean;
}
type Item = Sent | Response;

const LEGAL = 'Legales';
const NO_TEXT = 'Sin texto';

// Por fecha; si coinciden, primero lo propio: la respuesta llega después del mensaje que la causó.
const chronological = (a: Item, b: Item): number => a.at.localeCompare(b.at) || (a.type === b.type ? 0 : a.type === 'sent' ? -1 : 1);

async function readInbox(): Promise<readonly Item[] | number> {
  const [e, n] = await Promise.all([request('GET', '/api/simulator/sent'), request('GET', '/api/notifications')]);
  if (e.status !== 200 || !Array.isArray(e.body)) return e.status;
  if (n.status !== 200 || !Array.isArray(n.body)) return n.status;
  const sent = await Promise.all((e.body as unknown[]).filter(isObject).map(async (x): Promise<Sent> => {
    const t = await sentText(text(x['message']));
    return {
      type: 'sent', message: text(x['message']), channel: text(x['channel']), requestId: text(x['requestId']), at: text(x['at']),
      ...(t === undefined ? {} : { text: t }),
    };
  }));
  const responses = (n.body as unknown[]).filter(isObject).map((x): Response => {
    const attachment = isObject(x['attachment']) ? text(x['attachment']['name']) : '';
    return {
      type: 'response', key: `${text(x['eventId'])}>${text(x['to'])}`, channel: text(x['channel']), requestId: text(x['requestId']), at: text(x['at']),
      title: text(x['title']), message: text(x['message']), pending: x['reason'] === 'missing_data' && x['replied'] !== true,
      ...(attachment === '' ? {} : { attachment }),
    };
  });
  return [...sent, ...responses].sort(chronological);
}

// Responder siempre cita un mensaje propio del pedido: así el Intake lo asocia al mismo hilo.
const lastOwn = (items: readonly Item[], requestId: string): string | undefined =>
  [...items].reverse().find((i): i is Sent => i.type === 'sent' && i.requestId === requestId)?.message;

function Attachment({ requestId, name }: { requestId: string; name: string }): React.ReactElement {
  return (
    <div data-field="attachment" className="flex flex-wrap items-center gap-2">
      <span className="bg-background/70 border-border/70 inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 font-mono text-xs"><Paperclip className="size-3.5" aria-hidden="true" />{name}</span>
      <ActionButton size="sm" variant="outline" data-testid={`download-${requestId}`} onAction={async () => {
        const s = await downloadDelivery(requestId);
        if (s !== 200) showMessage(statusText(s), true);
      }}><Download aria-hidden="true" />Descargar</ActionButton>
    </div>
  );
}

// Lo que mandó: su texto y los nombres de lo que adjuntó.
function OwnText({ t, clear }: { t: SentText | undefined; clear?: boolean }): React.ReactElement {
  return (
    <>
      <p className="whitespace-pre-line">{t === undefined || t.body === '' ? <span className="italic opacity-80">{NO_TEXT}</span> : t.body}</p>
      {t === undefined || t.attachments.length === 0 ? null : (
        <ul data-field="attachments-sent" className="flex flex-wrap gap-1.5">
          {t.attachments.map((n, i) => (
            <li key={`${n}-${i}`} className={cn('inline-flex h-7 items-center gap-1 rounded-md px-2 font-mono text-xs', clear === true ? 'bg-primary-foreground/15' : 'bg-background/70 border-border/70 border')}>
              <Paperclip className="size-3.5" aria-hidden="true" />{n}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Drafter({ id, placeholder, label, onSend }: { id: string; placeholder: string; label: string; onSend: (body: string, attachments: readonly ChosenFile[]) => Promise<boolean> }): React.ReactElement {
  const [body, setBody] = React.useState('');
  const [attachments, setAttachments] = React.useState<readonly ChosenFile[]>([]);
  const send = async (): Promise<void> => { if (await onSend(body, attachments)) { setBody(''); setAttachments([]); } };
  return (
    <div className="grid gap-2">
    <Attachments id={`${id}-attachments`} files={attachments} onChange={setAttachments} />
    <div className="flex items-end gap-2">
      <label htmlFor={id} className="sr-only">{label}</label>
      <Textarea id={id} data-testid={id} rows={2} placeholder={placeholder} value={body} className="min-h-11 flex-1"
        onChange={(e) => { setBody(e.target.value); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send(); } }} />
      <ActionButton data-testid={`${id}-send`} onAction={send}><Send aria-hidden="true" />{label}</ActionButton>
    </div>
    </div>
  );
}

async function send(channel: string, body: string, attachments: readonly ChosenFile[], repliesTo: string | undefined, onFinish: () => Promise<void>): Promise<boolean> {
  showMessage('');
  const r = await sendMessage(repliesTo === undefined ? { channel, body, attachments } : { channel, body, attachments, repliesTo });
  if (r.status === 200) { await onFinish(); return true; }
  const key = isObject(r.body) ? r.body['error'] : undefined;
  showMessage((r.status === 400 || r.status === 413) && typeof key === 'string' ? errorText(key) : statusText(r.status), true);
  return false;
}

// Correo: un hilo por pedido, como en un cliente de correo.
function Email({ items, onFinish }: { items: readonly Item[]; onFinish: () => Promise<void> }): React.ReactElement {
  const own = items.filter((i) => i.channel === 'email');
  const threads = [...new Set(own.map((i) => i.requestId))]
    .map((requestId) => ({ requestId, items: own.filter((i) => i.requestId === requestId) }))
    .sort((a, b) => (b.items.at(-1)?.at ?? '').localeCompare(a.items.at(-1)?.at ?? ''));
  const [open, setOpen] = React.useState<string | null>(null);
  const current = threads.find((h) => h.requestId === open) ?? threads[0];
  const subject = (h: (typeof threads)[number]): string => {
    const first = h.items.find((i): i is Sent => i.type === 'sent');
    return first?.text?.subject ?? h.items.find((i): i is Response => i.type === 'response')?.title ?? h.requestId;
  };
  if (current === undefined) return <p data-testid="email-empty" className="text-muted-foreground py-6 text-center text-sm">Sin correos</p>;
  const repliesTo = lastOwn(items, current.requestId);
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <ul data-testid="email-threads" className="grid content-start gap-1.5">
        {threads.map((h) => {
          const last = h.items.at(-1);
          const fromLegal = last?.type === 'response';
          return (
            <li key={h.requestId}>
              <button type="button" data-testid={`email-thread-${h.requestId}`} aria-current={h === current ? 'true' : undefined} onClick={() => { setOpen(h.requestId); }}
                className={cn('grid min-h-11 w-full gap-0.5 rounded-xl border px-3 py-2.5 text-left text-sm', h === current ? 'border-primary/40 bg-primary/5' : 'bg-card border-border/70 hover:bg-muted/60')}>
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{fromLegal ? LEGAL : 'Vos'}</span>
                  {last === undefined ? null : <DateTime iso={last.at} className="text-muted-foreground shrink-0 text-xs" />}
                </span>
                <span className="truncate">{subject(h)}</span>
                <span className="text-muted-foreground font-mono text-xs">{h.requestId}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <article data-testid="email-open" className="bg-card border-border/70 grid content-start gap-3 rounded-2xl border p-4">
        <h3 className="text-base font-semibold text-balance">{subject(current)}</h3>
        <ol className="grid gap-3">
          {current.items.map((i) => (
            <li key={i.type === 'sent' ? i.message : i.key} data-testid={i.type === 'sent' ? 'email-sent' : 'email-response'}
              className={cn('grid gap-2 rounded-xl p-3 text-sm', i.type === 'sent' ? 'bg-muted/50' : 'bg-primary/5 border-primary/20 border')}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium">{i.type === 'sent' ? 'Vos' : `${LEGAL} <legales@empresa.test>`}</span>
                <DateTime iso={i.at} className="text-muted-foreground text-xs" />
              </div>
              {i.type === 'sent'
                ? <OwnText t={i.text} />
                : <><p className="font-medium">{i.title}</p><p data-field="message" className="whitespace-pre-line">{i.message}</p></>}
              {i.type === 'response' && i.attachment !== undefined ? <Attachment requestId={i.requestId} name={i.attachment} /> : null}
            </li>
          ))}
        </ol>
        {repliesTo === undefined ? null : (
          <Drafter key={current.requestId} id="email-text" label="Responder" placeholder="Escribí tu respuesta…"
            onSend={(body, attachments) => send('email', body, attachments, repliesTo, onFinish)} />
        )}
      </article>
    </div>
  );
}

// Chat: una sola conversación con Legales. Por defecto se contesta el último pedido de datos sin responder.
function Chat({ items, onFinish }: { items: readonly Item[]; onFinish: () => Promise<void> }): React.ReactElement {
  const own = items.filter((i) => i.channel === 'chat');
  const pending = [...own].reverse().find((i): i is Response => i.type === 'response' && i.pending)?.requestId;
  const [chosen, setChosen] = React.useState<string | null | undefined>(undefined);   // undefined: el pendiente; null: mensaje nuevo
  const goal = chosen === undefined ? pending : (chosen ?? undefined);
  const final = React.useRef<HTMLLIElement>(null);
  React.useEffect(() => { final.current?.scrollIntoView({ block: 'nearest' }); }, [own.length]);
  const repliesTo = goal === undefined ? undefined : lastOwn(items, goal);
  return (
    <div className="grid gap-3">
      <ol data-testid="chat-messages" className="bg-muted/40 grid max-h-[32rem] content-start gap-2 overflow-y-auto rounded-2xl p-3">
        {own.length === 0 ? <li data-testid="chat-empty" className="text-muted-foreground py-6 text-center text-sm">Sin mensajes</li> : null}
        {own.map((i) => (
          <li key={i.type === 'sent' ? i.message : i.key} data-testid={i.type === 'sent' ? 'chat-sent' : 'chat-response'}
            className={cn('grid max-w-[88%] min-w-0 gap-1.5 rounded-2xl px-3 py-2 text-sm', i.type === 'sent' ? 'bg-primary text-primary-foreground justify-self-end rounded-br-md' : 'bg-card border-border/70 justify-self-start rounded-bl-md border')}>
            <span className={cn('flex flex-wrap items-center gap-x-2 text-xs whitespace-nowrap', i.type === 'sent' ? 'text-primary-foreground/80' : 'text-muted-foreground')}>
              <span className="font-medium">{i.type === 'sent' ? 'Vos' : LEGAL}</span>
              <span className="font-mono">{i.requestId}</span>
              <DateTime iso={i.at} />
            </span>
            {i.type === 'sent'
              ? <OwnText t={i.text} clear />
              : <p data-field="message" className="whitespace-pre-line">{i.message}</p>}
            {i.type === 'response' && i.attachment !== undefined ? <Attachment requestId={i.requestId} name={i.attachment} /> : null}
            {i.type === 'response' && lastOwn(items, i.requestId) !== undefined ? (
              <Button size="sm" variant="ghost" className="justify-self-start" data-testid={`chat-reply-${i.requestId}`} onClick={() => { setChosen(i.requestId); }}>
                <Reply aria-hidden="true" />Responder
              </Button>
            ) : null}
          </li>
        ))}
        <li ref={final} aria-hidden="true" />
      </ol>
      {goal === undefined ? null : (
        <p data-testid="chat-replying" className="text-muted-foreground flex items-center gap-1 text-sm">
          {`Respondiendo a ${goal}`}
          <Button size="icon" variant="ghost" aria-label="Mandar un mensaje nuevo" data-testid="chat-fresh" onClick={() => { setChosen(null); }}><X aria-hidden="true" /></Button>
        </p>
      )}
      <Drafter id="chat-text" label="Enviar" placeholder="Escribí un mensaje…"
        onSend={async (body, attachments) => {
          const ok = await send('chat', body, attachments, repliesTo, onFinish);
          if (ok) setChosen(undefined);
          return ok;
        }} />
    </div>
  );
}

export function Inbox({ version }: { version: number }): React.ReactElement {
  const [items, setItems] = React.useState<readonly Item[]>([]);
  const load = React.useCallback(async (): Promise<void> => {
    const r = await readInbox();
    if (typeof r === 'number') { showMessage(statusText(r), true); return; }
    setItems(r);
  }, []);
  React.useEffect(() => { void load(); }, [load, version]);
  const responses = (channel: string): number => items.filter((i) => i.type === 'response' && i.channel === channel).length;
  return (
    <Tabs defaultValue="email" data-testid="inbox" className="gap-4">
      <TabsList className="h-auto">
        <TabsTrigger value="email" data-testid="inbox-email" className="min-h-11 px-4"><Mail aria-hidden="true" />Correo<span className="text-muted-foreground tabular-nums">{responses('email')}</span></TabsTrigger>
        <TabsTrigger value="chat" data-testid="inbox-chat" className="min-h-11 px-4"><MessageCircle aria-hidden="true" />Chat<span className="text-muted-foreground tabular-nums">{responses('chat')}</span></TabsTrigger>
      </TabsList>
      <TabsContent value="email"><Email items={items} onFinish={load} /></TabsContent>
      <TabsContent value="chat"><Chat items={items} onFinish={load} /></TabsContent>
    </Tabs>
  );
}
