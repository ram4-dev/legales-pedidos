import * as React from 'react';
import { Paperclip, X } from 'lucide-react';
import { leerArchivo } from '@/api.ts';
import type { ArchivoElegido } from '@/api.ts';
import { Button } from '@/components/ui/button.tsx';
import { mostrarMensaje } from '@/mensaje.ts';

export const TOPE_ADJUNTOS = 1024 * 1024;
export const MAX_ADJUNTOS = 5;

// «Adjuntar» abre el selector; cada archivo elegido queda como chip con su cruz para sacarlo.
export function Adjuntos({ id, archivos, alCambiar }: { id: string; archivos: readonly ArchivoElegido[]; alCambiar: (a: readonly ArchivoElegido[]) => void }): React.ReactElement {
  const entrada = React.useRef<HTMLInputElement>(null);
  async function elegir(lista: FileList | null): Promise<void> {
    if (lista === null) return;
    const nuevos = await Promise.all([...lista].map(leerArchivo));
    const todos = [...archivos, ...nuevos].slice(0, MAX_ADJUNTOS);
    if (todos.reduce((t, a) => t + a.bytes, 0) > TOPE_ADJUNTOS) mostrarMensaje('Los adjuntos superan 1 MB', true);
    else if (nuevos.some((a) => a.bytes === 0)) mostrarMensaje('El archivo está vacío', true);
    else alCambiar(todos);
    if (entrada.current !== null) entrada.current.value = '';
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={entrada} id={id} data-testid={id} type="file" multiple hidden onChange={(e) => { void elegir(e.target.files); }} />
      <Button type="button" variant="outline" size="sm" data-testid={`${id}-elegir`} disabled={archivos.length >= MAX_ADJUNTOS} onClick={() => { entrada.current?.click(); }}>
        <Paperclip aria-hidden="true" />Adjuntar
      </Button>
      {archivos.map((a, i) => (
        <span key={`${a.nombre}-${i}`} data-testid="adjunto-elegido" className="bg-muted inline-flex h-11 items-center gap-1 rounded-lg pl-3 font-mono text-xs">
          {a.nombre}
          <Button type="button" variant="ghost" size="icon" aria-label={`Sacar ${a.nombre}`} onClick={() => { alCambiar(archivos.filter((_, j) => j !== i)); }}><X aria-hidden="true" /></Button>
        </span>
      ))}
    </div>
  );
}
