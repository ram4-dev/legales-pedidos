import * as React from 'react';
import { Paperclip, X } from 'lucide-react';
import { readFile } from '@/api.ts';
import type { ChosenFile } from '@/api.ts';
import { Button } from '@/components/ui/button.tsx';
import { showMessage } from '@/message.ts';

export const ATTACHMENT_CAP = 1024 * 1024;
export const MAX_ATTACHMENTS = 5;

// «Adjuntar» abre el selector; cada archivo elegido queda como chip con su cruz para sacarlo.
export function Attachments({ id, files, onChange }: { id: string; files: readonly ChosenFile[]; onChange: (a: readonly ChosenFile[]) => void }): React.ReactElement {
  const entry = React.useRef<HTMLInputElement>(null);
  async function choose(list: FileList | null): Promise<void> {
    if (list === null) return;
    const fresh = await Promise.all([...list].map(readFile));
    const all = [...files, ...fresh].slice(0, MAX_ATTACHMENTS);
    if (all.reduce((t, a) => t + a.bytes, 0) > ATTACHMENT_CAP) showMessage('Los adjuntos superan 1 MB', true);
    else if (fresh.some((a) => a.bytes === 0)) showMessage('El archivo está vacío', true);
    else onChange(all);
    if (entry.current !== null) entry.current.value = '';
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={entry} id={id} data-testid={id} type="file" multiple hidden onChange={(e) => { void choose(e.target.files); }} />
      <Button type="button" variant="outline" size="sm" data-testid={`${id}-choose`} disabled={files.length >= MAX_ATTACHMENTS} onClick={() => { entry.current?.click(); }}>
        <Paperclip aria-hidden="true" />Adjuntar
      </Button>
      {files.map((a, i) => (
        <span key={`${a.name}-${i}`} data-testid="attachment-chosen" className="bg-muted inline-flex h-11 items-center gap-1 rounded-lg pl-3 font-mono text-xs">
          {a.name}
          <Button type="button" variant="ghost" size="icon" aria-label={`Sacar ${a.name}`} onClick={() => { onChange(files.filter((_, j) => j !== i)); }}><X aria-hidden="true" /></Button>
        </span>
      ))}
    </div>
  );
}
