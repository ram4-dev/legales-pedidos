import * as React from 'react';
import { Inbox as InboxIcon, Mail, Send } from 'lucide-react';
import { sendMessage, request } from '@/api.ts';
import type { ChosenFile } from '@/api.ts';
import { Attachments } from '@/components/attachments.tsx';
import { ActionButton, Field, Heading, DateTime, NativeSelect, isObject } from '@/components/common.tsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import { showMessage } from '@/message.ts';
import { CHANNELS, errorText, statusText } from '@/texts.ts';
import { Inbox } from '@/views/inbox.tsx';

interface Sent { readonly message: string; readonly channel: string; readonly requestId: string; readonly at: string }
interface DemoFile { readonly file: string; readonly channel: string; readonly testCase?: string }

// Formulario del simulador: canal, asunto (correo), cuerpo y «Responder a» solo con mensajes propios.
export function SimulatorView({ withInbox }: { withInbox: boolean }): React.ReactElement {
  const [channel, setChannel] = React.useState('chat');
  const [subject, setSubject] = React.useState('');
  const [body, setBody] = React.useState('');
  const [attachments, setAttachments] = React.useState<readonly ChosenFile[]>([]);
  const [replies, setReplies] = React.useState('');
  const [result, setResult] = React.useState('');
  const [sent, setSent] = React.useState<readonly Sent[]>([]);
  const [files, setFiles] = React.useState<readonly DemoFile[]>([]);
  const [file, setFile] = React.useState('');
  const [demoResult, setDemoResult] = React.useState('');
  const [version, setVersion] = React.useState(0);   // la bandeja se vuelve a leer después de cada envío

  const loadSent = React.useCallback(async (): Promise<void> => {
    const r = await request('GET', '/api/simulator/sent');
    if (r.status !== 200 || !Array.isArray(r.body)) { showMessage(statusText(r.status), true); return; }
    const list = r.body as Sent[];
    setSent(list);
    setVersion((v) => v + 1);
    setReplies((chosen) => (list.some((e) => e.message === chosen) ? chosen : ''));
  }, []);

  React.useEffect(() => {
    void loadSent();
    void (async () => {
      const r = await request('GET', '/api/simulator/demo');
      if (r.status !== 200 || !Array.isArray(r.body)) { showMessage(statusText(r.status), true); return; }
      const list = r.body as DemoFile[];
      setFiles(list);
      setFile(list[0]?.file ?? '');
    })();
  }, [loadSent]);

  async function send(): Promise<void> {
    showMessage('');
    const r = await sendMessage({
      channel, body,
      ...(channel === 'email' && subject !== '' ? { subject } : {}),
      ...(replies === '' ? {} : { repliesTo: replies }),
      attachments,
    });
    if (r.status === 200 && isObject(r.body)) {
      setResult(`Pedido ${String(r.body['requestId'])} (mensaje ${String(r.body['message'])})`);
      setBody('');
      setAttachments([]);
      await loadSent();
      return;
    }
    const key = isObject(r.body) ? r.body['error'] : undefined;
    setResult('');
    showMessage((r.status === 400 || r.status === 413) && typeof key === 'string' ? errorText(key) : statusText(r.status), true);
  }

  // Bandeja de demo: los mensajes conservan su remitente original, no la identidad elegida.
  async function sendDemo(name?: string): Promise<void> {
    showMessage('');
    const r = await request('POST', '/api/simulator/demo', name === undefined ? {} : { file: name });
    if (r.status !== 200 || !isObject(r.body)) { setDemoResult(''); showMessage(statusText(r.status), true); return; }
    const { processed, repeated, errors } = r.body as { processed: number; repeated: number; errors: number };
    setDemoResult(name !== undefined && processed === 0 && repeated === 1 && errors === 0
      ? 'Ya procesado'
      : `${processed} procesados, ${repeated} repetidos, ${errors} ${errors === 1 ? 'error de lectura' : 'errores de lectura'}`);
    await loadSent();
  }

  return (
    <section data-testid="view-simulator" className="grid gap-6">
      <Heading title="Simulador" />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Send className="text-muted-foreground size-4" aria-hidden="true" />Nuevo mensaje</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="sim-channel" label="Canal">
                <NativeSelect id="sim-channel" data-testid="sim-channel" value={channel} onChange={(e) => { setChannel(e.target.value); }}>
                  <option value="chat">Chat</option>
                  <option value="email">Correo</option>
                </NativeSelect>
              </Field>
              <Field id="sim-replies-a" label="Responder a">
                <NativeSelect id="sim-replies-a" data-testid="sim-replies-a" value={replies} onChange={(e) => { setReplies(e.target.value); }}>
                  <option value="">Mensaje nuevo</option>
                  {sent.map((e) => <option key={e.message} value={e.message}>{`${e.message} · ${e.requestId}`}</option>)}
                </NativeSelect>
              </Field>
            </div>
            <Field id="sim-subject" label="Asunto (solo correo)" className={channel === 'email' ? '' : 'hidden'}>
              <Input id="sim-subject" data-testid="sim-subject" maxLength={200} value={subject} onChange={(e) => { setSubject(e.target.value); }} />
            </Field>
            <Field id="sim-body" label="Mensaje">
              <Textarea id="sim-body" data-testid="sim-body" rows={4} placeholder="Necesito un NDA con…" value={body} onChange={(e) => { setBody(e.target.value); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); document.querySelector<HTMLButtonElement>('[data-testid="sim-send"]')?.click(); } }} />
            </Field>
            <Attachments id="sim-attachments" files={attachments} onChange={setAttachments} />
            <div className="flex flex-wrap items-center gap-3">
              <ActionButton data-testid="sim-send" onAction={send}><Send aria-hidden="true" />Enviar</ActionButton>
              <p data-testid="sim-result" className="text-sm font-medium">{result}</p>
            </div>
          </CardContent>
        </Card>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><InboxIcon className="text-muted-foreground size-4" aria-hidden="true" />Bandeja de demo</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              <Field id="demo-file" label="Archivo">
                <NativeSelect id="demo-file" data-testid="demo-file" value={file} onChange={(e) => { setFile(e.target.value); }}>
                  {files.map((a) => <option key={a.file} value={a.file}>{`${a.testCase ?? a.file} · ${a.file}`}</option>)}
                </NativeSelect>
              </Field>
              <div className="flex flex-wrap gap-2">
                <ActionButton variant="secondary" data-testid="demo-send" onAction={() => sendDemo(file)}>Mandar</ActionButton>
                <ActionButton variant="outline" data-testid="demo-load-all" onAction={() => sendDemo()}>Cargar todo</ActionButton>
              </div>
              <p data-testid="demo-result" className="text-muted-foreground text-sm">{demoResult}</p>
            </CardContent>
          </Card>
        </div>
      </div>

      {withInbox ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Mail className="text-muted-foreground size-4" aria-hidden="true" />Bandeja de entrada</CardTitle>
          </CardHeader>
          <CardContent><Inbox version={version} /></CardContent>
        </Card>
      ) : null}
    </section>
  );
}
