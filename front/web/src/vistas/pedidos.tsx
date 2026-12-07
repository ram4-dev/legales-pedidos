import * as React from 'react';
import { Inbox, MailWarning, Reply, Search, Send } from 'lucide-react';
import { pedir } from '@/api.ts';
import type { UsuarioPublico } from '@/api.ts';
import { BotonAccion, Campo, Dato, Encabezado, EstadoBadge, esObjeto } from '@/components/comunes.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty.tsx';
import { Input } from '@/components/ui/input.tsx';
import { mostrarMensaje } from '@/mensaje.ts';
import { FALTANTES, textoError, textoStatus } from '@/textos.ts';

interface Estado { readonly id: string; readonly estado?: string; readonly responsable?: string | null; readonly falta?: readonly string[] }

// Lo último que Legales le pidió al solicitante sobre un pedido, y el último mensaje propio de ese hilo para responderlo.
interface Hilo { readonly titulo: string; readonly mensaje: string; readonly responderA?: { readonly id: string; readonly canal: string } }

// Borrador de la respuesta: una línea con la etiqueta que el Intake lee por cada dato que se escribe como «Etiqueta: valor».
const ETIQUETA_RESPUESTA: Readonly<Record<string, string>> = {
  contraparte: 'Contraparte: ', proposito: 'Propósito: ', objeto_servicio: 'Objeto del servicio: ', plazo: 'Plazo: ',
};
const borrador = (falta: readonly string[]): string => falta.flatMap((f) => (ETIQUETA_RESPUESTA[f] === undefined ? [] : [ETIQUETA_RESPUESTA[f]])).join('\n');

const textoFalta = (falta: readonly string[] | undefined): string =>
  falta === undefined || falta.length === 0 ? 'Nada' : falta.map((f) => FALTANTES[f] ?? f).join(', ');

// Cada pedido se pide por GET /pedidos/{id}/estado: la pantalla muestra lo que el servidor deja ver.
async function leerEstado(id: string): Promise<{ status: number; estado?: Estado }> {
  const r = await pedir('GET', `/pedidos/${encodeURIComponent(id)}/estado`);
  return r.status === 200 && esObjeto(r.cuerpo) ? { status: 200, estado: r.cuerpo as unknown as Estado } : { status: r.status };
}

function Tarjeta({ e, usuarios, testid, hilo, alResponder }: { e: Estado; usuarios: readonly UsuarioPublico[]; testid?: string; hilo?: Hilo; alResponder?: () => void }): React.ReactElement {
  const nombre = e.responsable === undefined || e.responsable === null
    ? 'Sin responsable'
    : (usuarios.find((u) => u.id === e.responsable)?.nombre ?? e.responsable);
  const faltan = e.falta ?? [];
  const incompleto = e.estado === 'incompleto' && faltan.length > 0;
  return (
    <Card {...(testid === undefined ? {} : { 'data-testid': testid })} className={incompleto ? 'border-amber/45 gap-4' : 'gap-4'}>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle className="font-mono text-base">{e.id}</CardTitle>
        <EstadoBadge estado={e.estado} />
      </CardHeader>
      <CardContent className="grid gap-4">
        <dl className="grid grid-cols-2 gap-4">
          <Dato etiqueta="Responsable" campo="responsable">{nombre}</Dato>
          <Dato etiqueta="Falta" campo="falta">{textoFalta(e.falta)}</Dato>
        </dl>
        {incompleto ? (
          <div data-testid="pedido-aviso" className="bg-amber-soft text-amber grid gap-3 rounded-lg px-3 py-2.5 text-sm">
            <p className="flex gap-2">
              <MailWarning className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span><span className="font-medium">{`Legales necesita: ${textoFalta(faltan)}.`}</span>{' Te lo pidió por correo o chat: respondé ese mensaje con los datos.'}</span>
            </p>
            {hilo !== undefined && alResponder !== undefined ? (
              <Button size="sm" className="justify-self-start" data-testid={`responder-${e.id}`} onClick={alResponder}>
                <Reply aria-hidden="true" />Responder el mensaje
              </Button>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

// Responder es mandar un mensaje más en el mismo hilo, como contestar el correo: el Intake lo lee igual que cualquier otro.
function DialogoResponder({ pedido, hilo, alCerrar, alTerminar }: { pedido: Estado | null; hilo: Hilo | undefined; alCerrar: () => void; alTerminar: () => Promise<void> }): React.ReactElement {
  const [texto, setTexto] = React.useState('');
  const [error, setError] = React.useState('');
  React.useEffect(() => { setTexto(borrador(pedido?.falta ?? [])); setError(''); }, [pedido?.id, pedido?.falta]);

  async function enviar(): Promise<void> {
    if (pedido === null || hilo?.responderA === undefined) return;
    setError('');
    const r = await pedir('POST', '/api/simulador/mensajes', { canal: hilo.responderA.canal, cuerpo: texto, respondeA: hilo.responderA.id });
    if (r.status === 200) {
      alCerrar();
      await alTerminar();
      mostrarMensaje(`Respuesta enviada en el hilo de ${pedido.id}`);
      return;
    }
    const clave = esObjeto(r.cuerpo) ? r.cuerpo['error'] : undefined;
    setError(r.status === 400 && typeof clave === 'string' ? textoError(clave) : textoStatus(r.status));
  }

  return (
    <Dialog open={pedido !== null} onOpenChange={(abierto) => { if (!abierto) alCerrar(); }}>
      <DialogContent data-testid="responder-dialogo" className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{hilo?.titulo ?? `Responder ${pedido?.id ?? ''}`}</DialogTitle>
          <DialogDescription>{`Tu respuesta va en el mismo ${hilo?.responderA?.canal === 'correo' ? 'correo' : 'chat'} y se suma a ${pedido?.id ?? 'tu pedido'}.`}</DialogDescription>
        </DialogHeader>
        {hilo === undefined ? null : (
          <blockquote data-testid="responder-mensaje-legales" className="bg-muted/60 border-border rounded-xl border-l-4 p-3 text-sm whitespace-pre-line">{hilo.mensaje}</blockquote>
        )}
        <Campo id="responder-texto" etiqueta="Tu respuesta" ayuda="Completá lo que falta, uno por línea. ⌘ o Ctrl + Enter para enviar.">
          <Textarea
            id="responder-texto" data-testid="responder-texto" rows={5} value={texto}
            onChange={(ev) => { setTexto(ev.target.value); }}
            onKeyDown={(ev) => { if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); document.querySelector<HTMLButtonElement>('[data-testid="responder-enviar"]')?.click(); } }}
          />
        </Campo>
        {error === '' ? null : <p data-testid="responder-error" role="alert" className="text-destructive text-sm font-medium">{error}</p>}
        <DialogFooter>
          <Button variant="outline" type="button" onClick={alCerrar}>Cancelar</Button>
          <BotonAccion data-testid="responder-enviar" alClic={enviar}><Send aria-hidden="true" />Enviar respuesta</BotonAccion>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function VistaMisPedidos({ usuarios }: { usuarios: readonly UsuarioPublico[] }): React.ReactElement {
  const [pedidos, setPedidos] = React.useState<readonly Estado[] | null>(null);
  const [buscado, setBuscado] = React.useState('');
  const [resultado, setResultado] = React.useState<Estado | string | null>(null);
  const [hilos, setHilos] = React.useState<ReadonlyMap<string, Hilo>>(new Map());
  const [respondiendo, setRespondiendo] = React.useState<Estado | null>(null);

  const cargar = React.useCallback(async (): Promise<void> => {
    const r = await pedir('GET', '/api/mis-pedidos');
    if (r.status !== 200 || !Array.isArray(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
    const lista: Estado[] = [];
    for (const id of r.cuerpo as string[]) {
      const e = await leerEstado(id);
      if (e.estado !== undefined) lista.push(e.estado);
    }
    setPedidos(lista);
    // El último pedido de datos pendiente de cada pedido y el último mensaje propio de ese hilo.
    const [avisos, enviados] = await Promise.all([pedir('GET', '/api/notificaciones'), pedir('GET', '/api/simulador/enviados')]);
    const nuevos = new Map<string, Hilo>();
    const propios = Array.isArray(enviados.cuerpo) ? (enviados.cuerpo as unknown[]).filter(esObjeto) : [];
    for (const n of Array.isArray(avisos.cuerpo) ? (avisos.cuerpo as unknown[]).filter(esObjeto) : []) {
      if (n['motivo'] !== 'faltan_datos' || n['respondido'] === true || typeof n['pedidoId'] !== 'string') continue;
      const ultimo = propios.filter((m) => m['pedidoId'] === n['pedidoId']).at(-1);
      nuevos.set(n['pedidoId'], {
        titulo: String(n['titulo']), mensaje: String(n['mensaje']),
        ...(typeof ultimo?.['mensaje'] === 'string' ? { responderA: { id: ultimo['mensaje'], canal: String(ultimo['canal']) } } : {}),
      });
    }
    setHilos(nuevos);
  }, []);

  React.useEffect(() => { void cargar(); }, [cargar]);

  async function buscar(): Promise<void> {
    mostrarMensaje('');
    const e = await leerEstado(buscado.trim());
    if (e.estado !== undefined) setResultado(e.estado);
    else {
      setResultado(textoStatus(e.status));
      if (e.status === 0) mostrarMensaje(textoStatus(0), true);
    }
  }

  const incompletos = pedidos?.filter((p) => p.estado === 'incompleto').length ?? 0;

  return (
    <section data-testid="vista-mis-pedidos" className="grid gap-6">
      <Encabezado
        titulo="Mis pedidos"
        descripcion={incompletos === 0 ? 'El estado de cada pedido que mandaste a Legales.' : `${incompletos} ${incompletos === 1 ? 'pedido espera' : 'pedidos esperan'} tu respuesta con datos que faltan.`}
      />
      <div data-testid="mis-pedidos">
        {pedidos === null ? null : pedidos.length === 0 ? (
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Inbox aria-hidden="true" /></EmptyMedia>
              <EmptyTitle data-testid="mis-pedidos-vacio">Todavía no tenés pedidos</EmptyTitle>
              <EmptyDescription>Mandá uno desde el <a href="#simulador" className="text-primary font-medium underline underline-offset-4">Simulador</a>.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {pedidos.map((p) => {
              const hilo = hilos.get(p.id);
              return hilo?.responderA === undefined
                ? <Tarjeta key={p.id} e={p} usuarios={usuarios} testid={`pedido-${p.id}`} />
                : <Tarjeta key={p.id} e={p} usuarios={usuarios} testid={`pedido-${p.id}`} hilo={hilo} alResponder={() => { setRespondiendo(p); }} />;
            })}
          </div>
        )}
      </div>

      <section className="grid gap-4 border-t pt-6">
        <header>
          <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight"><Search className="text-muted-foreground size-4" aria-hidden="true" />Buscar por ID</h3>
          <p className="text-muted-foreground mt-1 text-sm">Solo ves los pedidos que te corresponden.</p>
        </header>
        <form className="grid items-end gap-3 sm:max-w-xl sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={(ev) => { ev.preventDefault(); }}>
          <Campo id="buscar-id" etiqueta="ID del pedido">
            <Input id="buscar-id" data-testid="buscar-id" placeholder="P-0007…" autoComplete="off" spellCheck={false} value={buscado} onChange={(ev) => { setBuscado(ev.target.value); }} />
          </Campo>
          <BotonAccion type="submit" data-testid="buscar-enviar" variant="secondary" alClic={buscar}>Buscar</BotonAccion>
        </form>
        <div data-testid="buscar-resultado" className="sm:max-w-xl">
          {resultado === null ? null : typeof resultado === 'string'
            ? <p className="text-muted-foreground text-sm">{resultado}</p>
            : <Tarjeta e={resultado} usuarios={usuarios} />}
        </div>
      </section>


      <DialogoResponder pedido={respondiendo} hilo={respondiendo === null ? undefined : hilos.get(respondiendo.id)} alCerrar={() => { setRespondiendo(null); }} alTerminar={cargar} />
    </section>
  );
}
