import * as React from 'react';
import { Inbox, MailWarning, Search } from 'lucide-react';
import { pedir } from '@/api.ts';
import type { UsuarioPublico } from '@/api.ts';
import { BotonAccion, Campo, Dato, Encabezado, EstadoBadge, esObjeto } from '@/components/comunes.tsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty.tsx';
import { Input } from '@/components/ui/input.tsx';
import { mostrarMensaje } from '@/mensaje.ts';
import { FALTANTES, textoStatus } from '@/textos.ts';

interface Estado { readonly id: string; readonly estado?: string; readonly responsable?: string | null; readonly falta?: readonly string[] }

const textoFalta = (falta: readonly string[] | undefined): string =>
  falta === undefined || falta.length === 0 ? 'Nada' : falta.map((f) => FALTANTES[f] ?? f).join(', ');

// Cada pedido se pide por GET /pedidos/{id}/estado: la pantalla muestra lo que el servidor deja ver.
async function leerEstado(id: string): Promise<{ status: number; estado?: Estado }> {
  const r = await pedir('GET', `/pedidos/${encodeURIComponent(id)}/estado`);
  return r.status === 200 && esObjeto(r.cuerpo) ? { status: 200, estado: r.cuerpo as unknown as Estado } : { status: r.status };
}

function Tarjeta({ e, usuarios, testid }: { e: Estado; usuarios: readonly UsuarioPublico[]; testid?: string }): React.ReactElement {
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
          <div data-testid="pedido-aviso" className="bg-amber-soft text-amber flex gap-2 rounded-lg px-3 py-2.5 text-sm">
            <MailWarning className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p><span className="font-medium">{`Legales necesita: ${textoFalta(faltan)}.`}</span>{' Te lo pidió por correo o chat: respondé ese mensaje con los datos.'}</p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function VistaMisPedidos({ usuarios }: { usuarios: readonly UsuarioPublico[] }): React.ReactElement {
  const [pedidos, setPedidos] = React.useState<readonly Estado[] | null>(null);
  const [buscado, setBuscado] = React.useState('');
  const [resultado, setResultado] = React.useState<Estado | string | null>(null);

  const cargar = React.useCallback(async (): Promise<void> => {
    const r = await pedir('GET', '/api/mis-pedidos');
    if (r.status !== 200 || !Array.isArray(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
    const lista: Estado[] = [];
    for (const id of r.cuerpo as string[]) {
      const e = await leerEstado(id);
      if (e.estado !== undefined) lista.push(e.estado);
    }
    setPedidos(lista);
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
            {pedidos.map((p) => <Tarjeta key={p.id} e={p} usuarios={usuarios} testid={`pedido-${p.id}`} />)}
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

    </section>
  );
}
