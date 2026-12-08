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

// Simulator form: channel, subject (email), body and "Reply to" with only your own messages.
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
  const [version, setVersion] = React.useState(0);   // the inbox is read again after each send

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
      setResult(`Request ${String(r.body['requestId'])} (message ${String(r.body['message'])})`);
      setBody('');
      setAttachments([]);
      await loadSent();
      return;
    }
    const key = isObject(r.body) ? r.body['error'] : undefined;
    setResult('');
    showMessage((r.status === 400 || r.status === 413) && typeof key === 'string' ? errorText(key) : statusText(r.status), true);
  }

  // Demo inbox: messages keep their original sender, not the chosen identity.
  async function sendDemo(name?: string): Promise<void> {
    showMessage('');
    const r = await request('POST', '/api/simulator/demo', name === undefined ? {} : { file: name });
    if (r.status !== 200 || !isObject(r.body)) { setDemoResult(''); showMessage(statusText(r.status), true); return; }
    const { processed, repeated, errors } = r.body as { processed: number; repeated: number; errors: number };
    setDemoResult(name !== undefined && processed === 0 && repeated === 1 && errors === 0
      ? 'Already processed'
      : `${processed} processed, ${repeated} repeated, ${errors} ${errors === 1 ? 'read error' : 'read errors'}`);
    await loadSent();
  }

  return (
    <section data-testid="view-simulator" className="grid gap-6">
      <Heading title="Simulator" />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Send className="text-muted-foreground size-4" aria-hidden="true" />New message</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="sim-channel" label="Channel">
                <NativeSelect id="sim-channel" data-testid="sim-channel" value={channel} onChange={(e) => { setChannel(e.target.value); }}>
                  <option value="chat">Chat</option>
                  <option value="email">Email</option>
                </NativeSelect>
              </Field>
              <Field id="sim-replies-a" label="Reply to">
                <NativeSelect id="sim-replies-a" data-testid="sim-replies-a" value={replies} onChange={(e) => { setReplies(e.target.value); }}>
                  <option value="">New message</option>
                  {sent.map((e) => <option key={e.message} value={e.message}>{`${e.message} · ${e.requestId}`}</option>)}
                </NativeSelect>
              </Field>
            </div>
            <Field id="sim-subject" label="Subject (email only)" className={channel === 'email' ? '' : 'hidden'}>
              <Input id="sim-subject" data-testid="sim-subject" maxLength={200} value={subject} onChange={(e) => { setSubject(e.target.value); }} />
            </Field>
            <Field id="sim-body" label="Message">
              {/* Spanish sample input: the Intake reads Spanish. */}
              <Textarea id="sim-body" data-testid="sim-body" rows={4} placeholder="Necesito un NDA con…" value={body} onChange={(e) => { setBody(e.target.value); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); document.querySelector<HTMLButtonElement>('[data-testid="sim-send"]')?.click(); } }} />
            </Field>
            <Attachments id="sim-attachments" files={attachments} onChange={setAttachments} />
            <div className="flex flex-wrap items-center gap-3">
              <ActionButton data-testid="sim-send" onAction={send}><Send aria-hidden="true" />Send</ActionButton>
              <p data-testid="sim-result" className="text-sm font-medium">{result}</p>
            </div>
          </CardContent>
        </Card>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><InboxIcon className="text-muted-foreground size-4" aria-hidden="true" />Demo inbox</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              <Field id="demo-file" label="File">
                <NativeSelect id="demo-file" data-testid="demo-file" value={file} onChange={(e) => { setFile(e.target.value); }}>
                  {files.map((a) => <option key={a.file} value={a.file}>{`${a.testCase ?? a.file} · ${a.file}`}</option>)}
                </NativeSelect>
              </Field>
              <div className="flex flex-wrap gap-2">
                <ActionButton variant="secondary" data-testid="demo-send" onAction={() => sendDemo(file)}>Send</ActionButton>
                <ActionButton variant="outline" data-testid="demo-load-all" onAction={() => sendDemo()}>Load all</ActionButton>
              </div>
              <p data-testid="demo-result" className="text-muted-foreground text-sm">{demoResult}</p>
            </CardContent>
          </Card>
        </div>
      </div>

      {withInbox ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Mail className="text-muted-foreground size-4" aria-hidden="true" />Inbox</CardTitle>
          </CardHeader>
          <CardContent><Inbox version={version} /></CardContent>
        </Card>
      ) : null}
    </section>
  );
}
