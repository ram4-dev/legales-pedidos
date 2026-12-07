import * as React from 'react';
import { Download, Mail, MessageCircle, Paperclip, Reply, Send, X } from 'lucide-react';
import { descargarEntrega, enviarMensaje, pedir, textoEnviado } from '@/api.ts';
import type { ArchivoElegido, TextoEnviado } from '@/api.ts';
import { Adjuntos } from '@/components/adjuntos.tsx';
import { BotonAccion, Fecha, esObjeto, texto } from '@/components/comunes.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import { cn } from '@/lib/utils.ts';
import { mostrarMensaje } from '@/mensaje.ts';
import { textoError, textoStatus } from '@/textos.ts';

// Lo que el solicitante ve en su correo y en su chat: lo que mandó y lo que Legales le respondió en ese mismo canal.
// Las respuestas son los avisos de Notificaciones (`titulo`, `mensaje`, `adjunto`): la plataforma no es su bandeja.
interface Enviado {
  readonly tipo: 'enviado'; readonly mensaje: string; readonly canal: string; readonly pedidoId: string; readonly en: string;
  readonly texto?: TextoEnviado;   // lo que escribió, desde su buzón simulado
}
interface Respuesta {
  readonly tipo: 'respuesta'; readonly clave: string; readonly canal: string; readonly pedidoId: string; readonly en: string;
  readonly titulo: string; readonly mensaje: string; readonly adjunto?: string; readonly pendiente: boolean;
}
type Item = Enviado | Respuesta;

const LEGALES = 'Legales';
const SIN_TEXTO = 'Sin texto';

// Por fecha; si coinciden, primero lo propio: la respuesta llega después del mensaje que la causó.
const cronologico = (a: Item, b: Item): number => a.en.localeCompare(b.en) || (a.tipo === b.tipo ? 0 : a.tipo === 'enviado' ? -1 : 1);

async function leerBandeja(): Promise<readonly Item[] | number> {
  const [e, n] = await Promise.all([pedir('GET', '/api/simulador/enviados'), pedir('GET', '/api/notificaciones')]);
  if (e.status !== 200 || !Array.isArray(e.cuerpo)) return e.status;
  if (n.status !== 200 || !Array.isArray(n.cuerpo)) return n.status;
  const enviados = await Promise.all((e.cuerpo as unknown[]).filter(esObjeto).map(async (x): Promise<Enviado> => {
    const t = await textoEnviado(texto(x['mensaje']));
    return {
      tipo: 'enviado', mensaje: texto(x['mensaje']), canal: texto(x['canal']), pedidoId: texto(x['pedidoId']), en: texto(x['en']),
      ...(t === undefined ? {} : { texto: t }),
    };
  }));
  const respuestas = (n.cuerpo as unknown[]).filter(esObjeto).map((x): Respuesta => {
    const adjunto = esObjeto(x['adjunto']) ? texto(x['adjunto']['nombre']) : '';
    return {
      tipo: 'respuesta', clave: `${texto(x['hechoId'])}>${texto(x['para'])}`, canal: texto(x['canal']), pedidoId: texto(x['pedidoId']), en: texto(x['en']),
      titulo: texto(x['titulo']), mensaje: texto(x['mensaje']), pendiente: x['motivo'] === 'faltan_datos' && x['respondido'] !== true,
      ...(adjunto === '' ? {} : { adjunto }),
    };
  });
  return [...enviados, ...respuestas].sort(cronologico);
}

// Responder siempre cita un mensaje propio del pedido: así el Intake lo asocia al mismo hilo.
const ultimoPropio = (items: readonly Item[], pedidoId: string): string | undefined =>
  [...items].reverse().find((i): i is Enviado => i.tipo === 'enviado' && i.pedidoId === pedidoId)?.mensaje;

function Adjunto({ pedidoId, nombre }: { pedidoId: string; nombre: string }): React.ReactElement {
  return (
    <div data-campo="adjunto" className="flex flex-wrap items-center gap-2">
      <span className="bg-background/70 border-border/70 inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 font-mono text-xs"><Paperclip className="size-3.5" aria-hidden="true" />{nombre}</span>
      <BotonAccion size="sm" variant="outline" data-testid={`descargar-${pedidoId}`} alClic={async () => {
        const s = await descargarEntrega(pedidoId);
        if (s !== 200) mostrarMensaje(textoStatus(s), true);
      }}><Download aria-hidden="true" />Descargar</BotonAccion>
    </div>
  );
}

// Lo que mandó: su texto y los nombres de lo que adjuntó.
function TextoPropio({ t, claro }: { t: TextoEnviado | undefined; claro?: boolean }): React.ReactElement {
  return (
    <>
      <p className="whitespace-pre-line">{t === undefined || t.cuerpo === '' ? <span className="italic opacity-80">{SIN_TEXTO}</span> : t.cuerpo}</p>
      {t === undefined || t.adjuntos.length === 0 ? null : (
        <ul data-campo="adjuntos-enviados" className="flex flex-wrap gap-1.5">
          {t.adjuntos.map((n, i) => (
            <li key={`${n}-${i}`} className={cn('inline-flex h-7 items-center gap-1 rounded-md px-2 font-mono text-xs', claro === true ? 'bg-primary-foreground/15' : 'bg-background/70 border-border/70 border')}>
              <Paperclip className="size-3.5" aria-hidden="true" />{n}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Redactor({ id, placeholder, etiqueta, alEnviar }: { id: string; placeholder: string; etiqueta: string; alEnviar: (cuerpo: string, adjuntos: readonly ArchivoElegido[]) => Promise<boolean> }): React.ReactElement {
  const [cuerpo, setCuerpo] = React.useState('');
  const [adjuntos, setAdjuntos] = React.useState<readonly ArchivoElegido[]>([]);
  const enviar = async (): Promise<void> => { if (await alEnviar(cuerpo, adjuntos)) { setCuerpo(''); setAdjuntos([]); } };
  return (
    <div className="grid gap-2">
    <Adjuntos id={`${id}-adjuntos`} archivos={adjuntos} alCambiar={setAdjuntos} />
    <div className="flex items-end gap-2">
      <label htmlFor={id} className="sr-only">{etiqueta}</label>
      <Textarea id={id} data-testid={id} rows={2} placeholder={placeholder} value={cuerpo} className="min-h-11 flex-1"
        onChange={(e) => { setCuerpo(e.target.value); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void enviar(); } }} />
      <BotonAccion data-testid={`${id}-enviar`} alClic={enviar}><Send aria-hidden="true" />{etiqueta}</BotonAccion>
    </div>
    </div>
  );
}

async function mandar(canal: string, cuerpo: string, adjuntos: readonly ArchivoElegido[], respondeA: string | undefined, alTerminar: () => Promise<void>): Promise<boolean> {
  mostrarMensaje('');
  const r = await enviarMensaje(respondeA === undefined ? { canal, cuerpo, adjuntos } : { canal, cuerpo, adjuntos, respondeA });
  if (r.status === 200) { await alTerminar(); return true; }
  const clave = esObjeto(r.cuerpo) ? r.cuerpo['error'] : undefined;
  mostrarMensaje((r.status === 400 || r.status === 413) && typeof clave === 'string' ? textoError(clave) : textoStatus(r.status), true);
  return false;
}

// Correo: un hilo por pedido, como en un cliente de correo.
function Correo({ items, alTerminar }: { items: readonly Item[]; alTerminar: () => Promise<void> }): React.ReactElement {
  const propios = items.filter((i) => i.canal === 'correo');
  const hilos = [...new Set(propios.map((i) => i.pedidoId))]
    .map((pedidoId) => ({ pedidoId, items: propios.filter((i) => i.pedidoId === pedidoId) }))
    .sort((a, b) => (b.items.at(-1)?.en ?? '').localeCompare(a.items.at(-1)?.en ?? ''));
  const [abierto, setAbierto] = React.useState<string | null>(null);
  const actual = hilos.find((h) => h.pedidoId === abierto) ?? hilos[0];
  const asunto = (h: (typeof hilos)[number]): string => {
    const primero = h.items.find((i): i is Enviado => i.tipo === 'enviado');
    return primero?.texto?.asunto ?? h.items.find((i): i is Respuesta => i.tipo === 'respuesta')?.titulo ?? h.pedidoId;
  };
  if (actual === undefined) return <p data-testid="correo-vacio" className="text-muted-foreground py-6 text-center text-sm">Sin correos</p>;
  const respondeA = ultimoPropio(items, actual.pedidoId);
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <ul data-testid="correo-hilos" className="grid content-start gap-1.5">
        {hilos.map((h) => {
          const ultimo = h.items.at(-1);
          const deLegales = ultimo?.tipo === 'respuesta';
          return (
            <li key={h.pedidoId}>
              <button type="button" data-testid={`correo-hilo-${h.pedidoId}`} aria-current={h === actual ? 'true' : undefined} onClick={() => { setAbierto(h.pedidoId); }}
                className={cn('grid min-h-11 w-full gap-0.5 rounded-xl border px-3 py-2.5 text-left text-sm', h === actual ? 'border-primary/40 bg-primary/5' : 'bg-card border-border/70 hover:bg-muted/60')}>
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{deLegales ? LEGALES : 'Vos'}</span>
                  {ultimo === undefined ? null : <Fecha iso={ultimo.en} className="text-muted-foreground shrink-0 text-xs" />}
                </span>
                <span className="truncate">{asunto(h)}</span>
                <span className="text-muted-foreground font-mono text-xs">{h.pedidoId}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <article data-testid="correo-abierto" className="bg-card border-border/70 grid content-start gap-3 rounded-2xl border p-4">
        <h3 className="text-base font-semibold text-balance">{asunto(actual)}</h3>
        <ol className="grid gap-3">
          {actual.items.map((i) => (
            <li key={i.tipo === 'enviado' ? i.mensaje : i.clave} data-testid={i.tipo === 'enviado' ? 'correo-enviado' : 'correo-respuesta'}
              className={cn('grid gap-2 rounded-xl p-3 text-sm', i.tipo === 'enviado' ? 'bg-muted/50' : 'bg-primary/5 border-primary/20 border')}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium">{i.tipo === 'enviado' ? 'Vos' : `${LEGALES} <legales@empresa.test>`}</span>
                <Fecha iso={i.en} className="text-muted-foreground text-xs" />
              </div>
              {i.tipo === 'enviado'
                ? <TextoPropio t={i.texto} />
                : <><p className="font-medium">{i.titulo}</p><p data-campo="mensaje" className="whitespace-pre-line">{i.mensaje}</p></>}
              {i.tipo === 'respuesta' && i.adjunto !== undefined ? <Adjunto pedidoId={i.pedidoId} nombre={i.adjunto} /> : null}
            </li>
          ))}
        </ol>
        {respondeA === undefined ? null : (
          <Redactor key={actual.pedidoId} id="correo-texto" etiqueta="Responder" placeholder="Escribí tu respuesta…"
            alEnviar={(cuerpo, adjuntos) => mandar('correo', cuerpo, adjuntos, respondeA, alTerminar)} />
        )}
      </article>
    </div>
  );
}

// Chat: una sola conversación con Legales. Por defecto se contesta el último pedido de datos sin responder.
function Chat({ items, alTerminar }: { items: readonly Item[]; alTerminar: () => Promise<void> }): React.ReactElement {
  const propios = items.filter((i) => i.canal === 'chat');
  const pendiente = [...propios].reverse().find((i): i is Respuesta => i.tipo === 'respuesta' && i.pendiente)?.pedidoId;
  const [elegido, setElegido] = React.useState<string | null | undefined>(undefined);   // undefined: el pendiente; null: mensaje nuevo
  const objetivo = elegido === undefined ? pendiente : (elegido ?? undefined);
  const final = React.useRef<HTMLLIElement>(null);
  React.useEffect(() => { final.current?.scrollIntoView({ block: 'nearest' }); }, [propios.length]);
  const respondeA = objetivo === undefined ? undefined : ultimoPropio(items, objetivo);
  return (
    <div className="grid gap-3">
      <ol data-testid="chat-mensajes" className="bg-muted/40 grid max-h-[32rem] content-start gap-2 overflow-y-auto rounded-2xl p-3">
        {propios.length === 0 ? <li data-testid="chat-vacio" className="text-muted-foreground py-6 text-center text-sm">Sin mensajes</li> : null}
        {propios.map((i) => (
          <li key={i.tipo === 'enviado' ? i.mensaje : i.clave} data-testid={i.tipo === 'enviado' ? 'chat-enviado' : 'chat-respuesta'}
            className={cn('grid max-w-[88%] min-w-0 gap-1.5 rounded-2xl px-3 py-2 text-sm', i.tipo === 'enviado' ? 'bg-primary text-primary-foreground justify-self-end rounded-br-md' : 'bg-card border-border/70 justify-self-start rounded-bl-md border')}>
            <span className={cn('flex flex-wrap items-center gap-x-2 text-xs whitespace-nowrap', i.tipo === 'enviado' ? 'text-primary-foreground/80' : 'text-muted-foreground')}>
              <span className="font-medium">{i.tipo === 'enviado' ? 'Vos' : LEGALES}</span>
              <span className="font-mono">{i.pedidoId}</span>
              <Fecha iso={i.en} />
            </span>
            {i.tipo === 'enviado'
              ? <TextoPropio t={i.texto} claro />
              : <p data-campo="mensaje" className="whitespace-pre-line">{i.mensaje}</p>}
            {i.tipo === 'respuesta' && i.adjunto !== undefined ? <Adjunto pedidoId={i.pedidoId} nombre={i.adjunto} /> : null}
            {i.tipo === 'respuesta' && ultimoPropio(items, i.pedidoId) !== undefined ? (
              <Button size="sm" variant="ghost" className="justify-self-start" data-testid={`chat-responder-${i.pedidoId}`} onClick={() => { setElegido(i.pedidoId); }}>
                <Reply aria-hidden="true" />Responder
              </Button>
            ) : null}
          </li>
        ))}
        <li ref={final} aria-hidden="true" />
      </ol>
      {objetivo === undefined ? null : (
        <p data-testid="chat-respondiendo" className="text-muted-foreground flex items-center gap-1 text-sm">
          {`Respondiendo a ${objetivo}`}
          <Button size="icon" variant="ghost" aria-label="Mandar un mensaje nuevo" data-testid="chat-nuevo" onClick={() => { setElegido(null); }}><X aria-hidden="true" /></Button>
        </p>
      )}
      <Redactor id="chat-texto" etiqueta="Enviar" placeholder="Escribí un mensaje…"
        alEnviar={async (cuerpo, adjuntos) => {
          const ok = await mandar('chat', cuerpo, adjuntos, respondeA, alTerminar);
          if (ok) setElegido(undefined);
          return ok;
        }} />
    </div>
  );
}

export function Bandeja({ version }: { version: number }): React.ReactElement {
  const [items, setItems] = React.useState<readonly Item[]>([]);
  const cargar = React.useCallback(async (): Promise<void> => {
    const r = await leerBandeja();
    if (typeof r === 'number') { mostrarMensaje(textoStatus(r), true); return; }
    setItems(r);
  }, []);
  React.useEffect(() => { void cargar(); }, [cargar, version]);
  const respuestas = (canal: string): number => items.filter((i) => i.tipo === 'respuesta' && i.canal === canal).length;
  return (
    <Tabs defaultValue="correo" data-testid="bandeja" className="gap-4">
      <TabsList className="h-auto">
        <TabsTrigger value="correo" data-testid="bandeja-correo" className="min-h-11 px-4"><Mail aria-hidden="true" />Correo<span className="text-muted-foreground tabular-nums">{respuestas('correo')}</span></TabsTrigger>
        <TabsTrigger value="chat" data-testid="bandeja-chat" className="min-h-11 px-4"><MessageCircle aria-hidden="true" />Chat<span className="text-muted-foreground tabular-nums">{respuestas('chat')}</span></TabsTrigger>
      </TabsList>
      <TabsContent value="correo"><Correo items={items} alTerminar={cargar} /></TabsContent>
      <TabsContent value="chat"><Chat items={items} alTerminar={cargar} /></TabsContent>
    </Tabs>
  );
}
