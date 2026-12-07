import * as React from 'react';
import { ArrowUpRight, CheckCheck, Eye, FileUp, FolderOpen, Hand, PackageCheck, UserRound } from 'lucide-react';
import { pedir } from '@/api.ts';
import type { UsuarioPublico } from '@/api.ts';
import { BotonAccion, Dato, Encabezado, EstadoBadge, Fecha, conUnidad, esObjeto } from '@/components/comunes.tsx';
import { Badge } from '@/components/ui/badge.tsx';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Separator } from '@/components/ui/separator.tsx';
import { cn } from '@/lib/utils.ts';
import { mostrarMensaje } from '@/mensaje.ts';
import { FALTANTES, TIPOS, textoError, textoStatus } from '@/textos.ts';

interface Fila { readonly id: string; readonly tipo: string; readonly estado?: string; readonly responsable?: string | null; readonly falta?: readonly string[] }
interface Tablero { readonly incompletos: readonly Fila[]; readonly colas: Readonly<Record<string, readonly Fila[]>>; readonly mios: readonly Fila[] }
interface Version { readonly version: number; readonly bytes: number; readonly subidoPor: string; readonly en: string }
interface Adjunto { readonly nombre: string; readonly tipoMime: string; readonly bytes: number }
interface Detalle {
  readonly id: string; readonly estado?: string; readonly responsable?: string | null; readonly falta?: readonly string[];
  readonly contenido?: { readonly campos: Readonly<Record<string, string>>; readonly versiones: readonly Version[] };
  readonly adjuntos?: readonly Adjunto[];
}
type Abierto = { readonly id: string; readonly detalle?: Detalle; readonly error?: string };

const COLAS: readonly (readonly [string, string])[] = [['plantilla', 'Plantilla'], ['redaccion', 'Redacción'], ['revision_especializada', 'Revisión especializada']];
const EN_RUTA = ['en_plantilla', 'en_redaccion', 'en_revision_especializada'];
const CAMPOS: Readonly<Record<string, string>> = { contraparte: 'Contraparte', proposito: 'Propósito', objeto_servicio: 'Objeto del servicio', plazo: 'Plazo' };
const textoFalta = (falta: readonly string[] | undefined): string => (falta ?? []).map((x) => FALTANTES[x] ?? x).join(', ');

function base64De(bytes: Uint8Array): string {
  let binario = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binario);
}

function Vacio({ testid, texto = 'No hay pedidos' }: { testid: string; texto?: string }): React.ReactElement {
  return <p data-testid={testid} className="text-muted-foreground rounded-xl border border-dashed px-3 py-6 text-center text-sm">{texto}</p>;
}

// Encabezado de sección con su conteo: el número acompaña al título en lugar de una tarjeta de métricas aparte.
function TituloSeccion({ titulo, cantidad, descripcion, children }: { titulo: string; cantidad: number; descripcion?: string; children?: React.ReactNode }): React.ReactElement {
  return (
    <header className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          {titulo}
          <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-medium tabular-nums">{cantidad}</span>
        </h3>
        {descripcion === undefined ? null : <p className="text-muted-foreground mt-1 text-sm">{descripcion}</p>}
      </div>
      {children}
    </header>
  );
}

interface Ops {
  readonly nombreDe: (id: string | null | undefined) => string;
  readonly ver: (id: string) => Promise<void>;
  readonly accion: (tipo: string, id: string) => Promise<void>;
  readonly subir: (id: string, entrada: HTMLInputElement | null) => Promise<void>;
}

function FilaPedido({ f, ops, children, destacada }: { f: Fila; ops: Ops; children?: React.ReactNode; destacada?: boolean }): React.ReactElement {
  const falta = textoFalta(f.falta);
  return (
    <li data-testid={`fila-${f.id}`} className={cn('bg-card grid gap-3 rounded-xl border border-border/70 p-3 shadow-[0_1px_2px_0_oklch(0.2_0.02_262/0.05)]', destacada === true && 'border-primary/35')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-semibold">{f.id}</span>
        <Badge variant="secondary" className="px-2 py-0.5">{TIPOS[f.tipo] ?? f.tipo}</Badge>
        <EstadoBadge estado={f.estado} className="ml-auto" />
      </div>
      <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {f.responsable === undefined ? null : (
          <span className="flex items-center gap-1"><UserRound className="size-3.5" aria-hidden="true" /><span data-campo="responsable">{ops.nombreDe(f.responsable)}</span></span>
        )}
        {falta === '' ? null : <span className="text-amber font-medium">Falta: <span data-campo="falta">{falta}</span></span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <BotonAccion size="sm" variant="outline" data-accion="ver" alClic={() => ops.ver(f.id)}><Eye aria-hidden="true" />Ver</BotonAccion>
        {children}
      </div>
    </li>
  );
}

function FilaMia({ f, ops }: { f: Fila; ops: Ops }): React.ReactElement {
  const archivo = React.useRef<HTMLInputElement>(null);
  const enRuta = f.estado !== undefined && EN_RUTA.includes(f.estado);
  return (
    <FilaPedido f={f} ops={ops} destacada>
      {f.estado === 'en_plantilla' ? <BotonAccion size="sm" variant="secondary" data-accion="escalar" alClic={() => ops.accion('escalar', f.id)}><ArrowUpRight aria-hidden="true" />Escalar</BotonAccion> : null}
      {enRuta ? <BotonAccion size="sm" variant="secondary" data-accion="marcar_listo" alClic={() => ops.accion('marcar_listo', f.id)}><PackageCheck aria-hidden="true" />Marcar listo</BotonAccion> : null}
      {f.estado === 'listo_para_entrega' ? <BotonAccion size="sm" data-accion="completar" alClic={() => ops.accion('completar', f.id)}><CheckCheck aria-hidden="true" />Completar</BotonAccion> : null}
      {enRuta ? (
        <div className="bg-muted/50 flex w-full flex-wrap items-center gap-2 rounded-lg p-2">
          <Input ref={archivo} type="file" data-testid={`archivo-${f.id}`} aria-label={`Archivo para ${f.id}`} className="bg-background min-w-0 flex-1 text-sm" />
          <BotonAccion size="sm" data-accion="subir" alClic={() => ops.subir(f.id, archivo.current)}><FileUp aria-hidden="true" />Subir versión</BotonAccion>
        </div>
      ) : null}
    </FilaPedido>
  );
}

export function VistaLegales({ usuarios, yo }: { usuarios: readonly UsuarioPublico[]; yo: UsuarioPublico }): React.ReactElement {
  const [tablero, setTablero] = React.useState<Tablero | null>(null);
  const [abierto, setAbierto] = React.useState<Abierto | null>(null);
  const [abrirId, setAbrirId] = React.useState('');
  const nombreDe = (id: string | null | undefined): string =>
    id === null || id === undefined ? 'Sin responsable' : (usuarios.find((u) => u.id === id)?.nombre ?? id);

  const mensajeDeError = (cuerpo: unknown, status: number): string => {
    if (esObjeto(cuerpo) && typeof cuerpo['error'] === 'string') {
      const quien = typeof cuerpo['responsable'] === 'string' ? nombreDe(cuerpo['responsable']) : undefined;
      return textoError(cuerpo['error'], quien);
    }
    return textoStatus(status);
  };

  const cargar = React.useCallback(async (): Promise<void> => {
    const r = await pedir('GET', '/api/legales/tablero');
    if (r.status !== 200 || !esObjeto(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
    setTablero(r.cuerpo as unknown as Tablero);
  }, []);
  React.useEffect(() => { void cargar(); }, [cargar]);

  async function accion(tipo: string, id: string): Promise<void> {
    const r = await pedir('POST', '/api/legales/acciones', { requestId: crypto.randomUUID(), tipo, pedidoId: id });
    if (r.status === 200) mostrarMensaje('');
    else mostrarMensaje(mensajeDeError(r.cuerpo, r.status), true);
    await cargar();
  }

  async function subir(id: string, entrada: HTMLInputElement | null): Promise<void> {
    const archivo = entrada?.files?.[0];
    if (entrada === null || archivo === undefined) { mostrarMensaje('Elegí un archivo', true); return; }
    const contenidoBase64 = base64De(new Uint8Array(await archivo.arrayBuffer()));
    const r = await pedir('POST', '/api/legales/versiones', { requestId: crypto.randomUUID(), pedidoId: id, contenidoBase64 });
    if (r.status === 200 && esObjeto(r.cuerpo)) mostrarMensaje(typeof r.cuerpo['version'] === 'number' ? `Versión ${r.cuerpo['version']}` : 'Sin cambio');
    else mostrarMensaje(mensajeDeError(r.cuerpo, r.status), true);
    entrada.value = '';
    await cargar();
  }

  // El detalle es lo que devuelve GET /pedidos/{id}: solo las secciones que traen contenido o adjuntos.
  async function abrirDetalle(id: string): Promise<void> {
    mostrarMensaje('');
    const r = await pedir('GET', `/pedidos/${encodeURIComponent(id)}`);
    if (r.status === 200 && esObjeto(r.cuerpo)) { setAbierto({ id, detalle: r.cuerpo as unknown as Detalle }); return; }
    setAbierto({ id, error: textoStatus(r.status) });
    if (r.status === 0) mostrarMensaje(textoStatus(0), true);
  }

  const ops: Ops = { nombreDe, ver: abrirDetalle, accion, subir };
  const enMiCola = tablero === null || yo.tarea === undefined ? 0 : (tablero.colas[yo.tarea] ?? []).length;
  const d = abierto?.detalle;

  return (
    <section data-testid="vista-legales" className="grid gap-6">
      <Encabezado titulo="Legales" descripcion={yo.tarea === undefined ? 'Pedidos por cola.' : `Tomás pedidos de la cola «${COLAS.find(([r]) => r === yo.tarea)?.[1] ?? yo.tarea}».`}>
        <form className="flex w-full items-end gap-2 sm:w-auto" onSubmit={(ev) => { ev.preventDefault(); }}>
          <div className="grid min-w-0 flex-1 gap-1.5">
            <label htmlFor="legales-abrir-id" className="text-muted-foreground text-xs font-medium">Abrir por ID</label>
            <Input id="legales-abrir-id" data-testid="legales-abrir-id" placeholder="P-0007…" autoComplete="off" spellCheck={false} value={abrirId} onChange={(ev) => { setAbrirId(ev.target.value); }} className="sm:w-36" />
          </div>
          <BotonAccion type="submit" variant="secondary" data-testid="legales-abrir" alClic={() => abrirDetalle(abrirId.trim())}><FolderOpen aria-hidden="true" />Abrir</BotonAccion>
        </form>
      </Encabezado>

      {tablero === null ? null : (
        <>
          <section data-testid="legales-mios" className="grid gap-3">
            <TituloSeccion titulo="Tomados por mí" cantidad={tablero.mios.length} descripcion="Subí versiones, escalá o marcá listo lo que estás trabajando." />
            {tablero.mios.length === 0 ? <Vacio testid="vacio-mios" texto={enMiCola === 0 ? 'No hay pedidos' : 'No hay pedidos. Tomá uno de tu cola.'} /> : (
              <ul className="grid gap-3 lg:grid-cols-2">{tablero.mios.map((f) => <FilaMia key={f.id} f={f} ops={ops} />)}</ul>
            )}
          </section>

          <section className="grid gap-3">
            <TituloSeccion titulo="Colas" cantidad={COLAS.reduce((n, [r]) => n + (tablero.colas[r]?.length ?? 0), 0)} />
            <div className="grid gap-4 lg:grid-cols-3">
              {COLAS.map(([ruta, titulo]) => {
                const filas = tablero.colas[ruta] ?? [];
                const mia = ruta === yo.tarea;
                return (
                  <section key={ruta} data-testid={`cola-${ruta}`} className={cn('bg-muted/50 grid content-start gap-3 rounded-[1.75rem] p-3', mia && 'bg-primary/[0.06] ring-primary/25 ring-1')}>
                    <header className="flex items-center justify-between gap-2 px-2 pt-1">
                      <h4 className="text-sm font-semibold">{titulo}</h4>
                      <div className="flex items-center gap-1.5">
                        {mia ? <Badge className="px-2 py-0.5">Tu cola</Badge> : null}
                        <Badge variant="outline" className="px-2 py-0.5 tabular-nums">{filas.length}</Badge>
                      </div>
                    </header>
                    {filas.length === 0 ? <Vacio testid={`vacio-cola-${ruta}`} /> : (
                      <ul className="grid gap-2">
                        {filas.map((f) => (
                          <FilaPedido key={f.id} f={f} ops={ops}>
                            {mia ? <BotonAccion size="sm" data-accion="tomar" alClic={() => accion('tomar', f.id)}><Hand aria-hidden="true" />Tomar</BotonAccion> : null}
                          </FilaPedido>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          </section>

          <section data-testid="legales-incompletos" className="grid gap-3">
            <TituloSeccion titulo="Incompletos" cantidad={tablero.incompletos.length} descripcion="Esperan datos del solicitante. Ya se le avisó qué falta y entran a su cola apenas lo complete." />
            {tablero.incompletos.length === 0 ? <Vacio testid="vacio-incompletos" /> : (
              <ul className="grid gap-3 md:grid-cols-2">{tablero.incompletos.map((f) => <FilaPedido key={f.id} f={f} ops={ops} />)}</ul>
            )}
          </section>
        </>
      )}

      <Dialog open={abierto !== null} onOpenChange={(a) => { if (!a) setAbierto(null); }}>
        <DialogContent data-testid="detalle" className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-3 pr-10 font-mono">
              {d?.id ?? abierto?.id ?? ''}
              {d === undefined ? null : <EstadoBadge estado={d.estado} className="font-sans" />}
            </DialogTitle>
            <DialogDescription>{d === undefined ? 'Detalle del pedido' : 'Lo que podés ver de este pedido según tu rol.'}</DialogDescription>
          </DialogHeader>
          {d === undefined ? <p className="text-sm">{abierto?.error ?? ''}</p> : (
            <div className="grid gap-5">
              <dl className="grid grid-cols-2 gap-4">
                <Dato etiqueta="Responsable" campo="responsable">{nombreDe(d.responsable)}</Dato>
                <Dato etiqueta="Falta" campo="falta">{d.falta === undefined || d.falta.length === 0 ? 'Nada' : textoFalta(d.falta)}</Dato>
              </dl>
              {d.contenido === undefined ? null : (
                <>
                  <Separator />
                  <div data-campo="contenido" className="grid gap-2">
                    <h4 className="text-sm font-semibold">Campos</h4>
                    {Object.keys(d.contenido.campos).length === 0 ? <p data-testid="vacio-contenido" className="text-muted-foreground text-sm">Sin campos</p> : (
                      <dl className="grid gap-3 sm:grid-cols-2">
                        {Object.entries(d.contenido.campos).map(([k, v]) => <Dato key={k} etiqueta={CAMPOS[k] ?? k}>{v}</Dato>)}
                      </dl>
                    )}
                  </div>
                  <div data-campo="versiones" className="grid gap-2">
                    <h4 className="text-sm font-semibold">Versiones</h4>
                    {d.contenido.versiones.length === 0 ? <p data-testid="vacio-versiones" className="text-muted-foreground text-sm">Sin versiones</p> : (
                      <ol className="grid gap-2">
                        {d.contenido.versiones.map((v) => (
                          <li key={v.version} className="bg-muted/50 flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm">
                            <span className="font-medium">{`Versión ${v.version}`}</span>
                            <span className="text-muted-foreground text-xs">{`${conUnidad(v.bytes, 'bytes')} · ${nombreDe(v.subidoPor)} · `}<Fecha iso={v.en} /></span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </>
              )}
              {d.adjuntos === undefined ? null : (
                <div data-campo="adjuntos" className="grid gap-2">
                  <h4 className="text-sm font-semibold">Adjuntos</h4>
                  {d.adjuntos.length === 0 ? <p data-testid="vacio-adjuntos" className="text-muted-foreground text-sm">Sin adjuntos</p> : (
                    <ul className="grid gap-2">
                      {d.adjuntos.map((a) => <li key={a.nombre} className="bg-muted/50 rounded-lg px-3 py-2 text-sm">{`${a.nombre} · ${a.tipoMime} · ${conUnidad(a.bytes, 'bytes')}`}</li>)}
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
