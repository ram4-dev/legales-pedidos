import * as React from 'react';
import { Bell, CheckCircle2, Copy, Download, Filter, Hand, MailWarning, Paperclip } from 'lucide-react';
import { descargarEntrega, pedir } from '@/api.ts';
import type { UsuarioPublico } from '@/api.ts';
import { BotonAccion, Campo, Encabezado, EstadoBadge, Fecha, esObjeto, texto } from '@/components/comunes.tsx';
import { Card, CardContent } from '@/components/ui/card.tsx';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table.tsx';
import { mostrarMensaje } from '@/mensaje.ts';
import { CANALES, FALTANTES, textoStatus } from '@/textos.ts';

const MOTIVOS: Readonly<Record<string, string>> = { faltan_datos: 'Faltan datos', tomado: 'Tomado', completado: 'Completado', duplicado: 'Ya existía' };
const ICONO_MOTIVO: Readonly<Record<string, React.ComponentType<{ className?: string }>>> = { faltan_datos: MailWarning, tomado: Hand, completado: CheckCircle2, duplicado: Copy };

// Lo que dice el servidor: la pantalla no filtra avisos ni decide quién ve la bandeja completa.
export function VistaAvisos(): React.ReactElement {
  const [avisos, setAvisos] = React.useState<readonly Record<string, unknown>[] | null>(null);
  React.useEffect(() => {
    void (async () => {
      const r = await pedir('GET', '/api/notificaciones');
      if (r.status !== 200 || !Array.isArray(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
      setAvisos((r.cuerpo as unknown[]).filter(esObjeto).reverse());   // el más nuevo primero
    })();
  }, []);

  return (
    <section data-testid="vista-avisos" className="grid gap-6">
      <Encabezado titulo="Avisos" />
      <div data-testid="avisos">
        {avisos === null ? null : avisos.length === 0 ? (
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Bell aria-hidden="true" /></EmptyMedia>
              <EmptyTitle data-testid="avisos-vacio">Sin avisos</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="grid gap-3">
            {avisos.map((n, i) => {
              const motivo = texto(n['motivo']);
              const Icono = ICONO_MOTIVO[motivo] ?? Bell;
              const respondido = n['respondido'] === true;
              const faltan = Array.isArray(n['faltan']) ? (n['faltan'] as string[]).map((f) => FALTANTES[f] ?? f).join(', ') : '';
              return (
                <li key={i} data-testid="aviso" data-respondido={respondido ? '' : undefined} className="bg-card border-border/70 flex gap-3 rounded-2xl border p-4 shadow-[0_1px_2px_0_oklch(0.2_0.02_262/0.05)]">
                  <span className={motivo === 'faltan_datos' && !respondido ? 'bg-amber-soft text-amber grid size-10 shrink-0 place-items-center rounded-xl' : 'bg-muted text-muted-foreground grid size-10 shrink-0 place-items-center rounded-xl'}>
                    <Icono className="size-5" />
                  </span>
                  <div className="grid min-w-0 flex-1 gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong data-campo="motivo" className="text-sm">{MOTIVOS[motivo] ?? motivo}</strong>
                      <span className="text-muted-foreground font-mono text-xs" data-campo="pedido">{texto(n['pedidoId'])}</span>
                      {respondido
                        ? <span data-campo="respondido" className="bg-muted text-muted-foreground ml-auto inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-medium"><CheckCircle2 className="size-3.5" aria-hidden="true" />Respondido</span>
                        : typeof n['estado'] === 'string' ? <EstadoBadge estado={n['estado']} className="ml-auto" /> : null}
                    </div>
                    {faltan === '' ? null : <p className={respondido ? 'text-muted-foreground text-sm' : 'text-sm'}>{respondido ? 'Pedía: ' : 'Falta: '}<span data-campo="faltan" className="font-medium">{faltan}</span></p>}
                    {typeof n['para'] === 'string' ? (
                      <p className="text-muted-foreground truncate text-xs">
                        {typeof n['canal'] === 'string' ? <><span data-campo="canal">{CANALES[n['canal']] ?? n['canal']}</span>{' · '}</> : null}
                        <span data-campo="para">{n['para']}</span>
                      </p>
                    ) : null}
                    {esObjeto(n['adjunto']) ? (
                      <div data-campo="adjunto" className="flex flex-wrap items-center gap-2">
                        <span className="bg-muted inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 font-mono text-xs"><Paperclip className="size-3.5" aria-hidden="true" />{texto(n['adjunto']['nombre'])}</span>
                        <BotonAccion size="sm" variant="outline" data-testid={`descargar-aviso-${texto(n['pedidoId'])}`} alClic={async () => {
                          const s = await descargarEntrega(texto(n['pedidoId']));
                          if (s !== 200) mostrarMensaje(textoStatus(s), true);
                        }}><Download aria-hidden="true" />Descargar</BotonAccion>
                      </div>
                    ) : null}
                    {typeof n['mensaje'] === 'string' ? (
                      <details className="group mt-1">
                        <summary className="text-primary flex min-h-11 cursor-pointer items-center text-sm font-medium">Ver mensaje</summary>
                        <div data-campo="mensaje" className="bg-muted/60 grid gap-2 rounded-xl p-3 text-sm">
                          <p className="font-medium">{texto(n['titulo'])}</p>
                          <p className="whitespace-pre-line">{n['mensaje']}</p>
                        </div>
                      </details>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

export function VistaAuditoria({ usuarios }: { usuarios: readonly UsuarioPublico[] }): React.ReactElement {
  const [filtro, setFiltro] = React.useState('');
  const [entradas, setEntradas] = React.useState<readonly Record<string, unknown>[] | null>(null);
  const quienDe = (q: unknown): string => {
    if (!esObjeto(q)) return '';
    if (q['clase'] === 'usuario') return usuarios.find((u) => u.id === q['id'])?.nombre ?? texto(q['id']);
    if (q['clase'] === 'modulo') return texto(q['modulo']);
    return 'Sin identificar';
  };

  const cargar = React.useCallback(async (id: string): Promise<void> => {
    mostrarMensaje('');
    const r = await pedir('GET', id === '' ? '/api/auditoria' : `/api/auditoria?pedidoId=${encodeURIComponent(id)}`);
    if (r.status !== 200 || !Array.isArray(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
    setEntradas((r.cuerpo as unknown[]).filter(esObjeto));
  }, []);
  React.useEffect(() => { void cargar(''); }, [cargar]);

  return (
    <section data-testid="vista-auditoria" className="grid gap-6">
      <Encabezado titulo="Auditoría" />
      <Card className="gap-4">
        <CardContent>
          <form className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={(ev) => { ev.preventDefault(); }}>
            <Campo id="auditoria-filtro" etiqueta="ID del pedido">
              <Input id="auditoria-filtro" data-testid="auditoria-filtro" placeholder="P-0007…" autoComplete="off" spellCheck={false} value={filtro} onChange={(ev) => { setFiltro(ev.target.value); }} />
            </Campo>
            <BotonAccion type="submit" variant="secondary" data-testid="auditoria-aplicar" alClic={() => cargar(filtro.trim())}><Filter aria-hidden="true" />Filtrar</BotonAccion>
          </form>
        </CardContent>
        <CardContent data-testid="auditoria">
          {entradas === null ? null : entradas.length === 0 ? <p className="text-muted-foreground text-sm">Sin entradas</p> : (
            <Table className="max-md:block">
              <TableHeader className="max-md:hidden">
                <TableRow>
                  <TableHead>Cuándo</TableHead>
                  <TableHead>Pedido</TableHead>
                  <TableHead>Acción</TableHead>
                  <TableHead>Quién</TableHead>
                  <TableHead>Origen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="max-md:grid max-md:gap-2">
                {entradas.map((e, i) => (
                  <TableRow key={i} data-testid="entrada" className="max-md:grid max-md:gap-1.5 max-md:rounded-xl max-md:border max-md:p-3 max-md:hover:bg-transparent">
                    <TableCell data-label="Cuándo" className="text-muted-foreground text-xs max-md:flex max-md:gap-3 max-md:p-0 max-md:whitespace-normal max-md:before:text-muted-foreground max-md:before:w-20 max-md:before:shrink-0 max-md:before:text-xs max-md:before:leading-5 max-md:before:content-[attr(data-label)]" data-campo="en"><Fecha iso={texto(e['en'])} /></TableCell>
                    <TableCell data-label="Pedido" className="font-mono text-xs max-md:flex max-md:gap-3 max-md:p-0 max-md:whitespace-normal max-md:before:text-muted-foreground max-md:before:w-20 max-md:before:shrink-0 max-md:before:text-xs max-md:before:leading-5 max-md:before:content-[attr(data-label)]" data-campo="pedido">{texto(e['pedidoId'])}</TableCell>
                    <TableCell data-label="Acción" data-campo="accion" className="font-medium max-md:flex max-md:gap-3 max-md:p-0 max-md:whitespace-normal max-md:before:text-muted-foreground max-md:before:w-20 max-md:before:shrink-0 max-md:before:text-xs max-md:before:leading-5 max-md:before:content-[attr(data-label)]">{texto(e['accion'])}</TableCell>
                    <TableCell data-label="Quién" data-campo="quien" className="max-md:flex max-md:gap-3 max-md:p-0 max-md:whitespace-normal max-md:before:text-muted-foreground max-md:before:w-20 max-md:before:shrink-0 max-md:before:text-xs max-md:before:leading-5 max-md:before:content-[attr(data-label)]">{quienDe(e['quien'])}</TableCell>
                    <TableCell data-label="Origen" className="text-muted-foreground max-md:flex max-md:gap-3 max-md:p-0 max-md:whitespace-normal max-md:before:text-muted-foreground max-md:before:w-20 max-md:before:shrink-0 max-md:before:text-xs max-md:before:leading-5 max-md:before:content-[attr(data-label)]" data-campo="origen">{texto(e['origen'])}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

const proporcion = (p: unknown): string => {
  if (!esObjeto(p)) return '';
  return `${String(p['numerador'])} de ${String(p['denominador'])}${typeof p['porcentaje'] === 'number' ? ` (${Math.round(p['porcentaje'])} %)` : ''}`;
};
const minutos = (ms: unknown): string => (typeof ms === 'number' ? `${Math.round(ms / 60000)} min` : 'sin datos');
const resumen = (r: unknown): string => (esObjeto(r) ? `${String(r['n'])} pedidos · mediana ${minutos(r['medianaMs'])} · p90 ${minutos(r['p90Ms'])}` : '');
type Valor = string | readonly (readonly [string, string])[];
const RUTAS: Readonly<Record<string, string>> = { plantilla: 'Plantilla', redaccion: 'Redacción', revision_especializada: 'Revisión especializada' };

const INDICADORES: readonly (readonly [string, string])[] = [
  ['completadosPorPersonaSemana', 'Completados por persona y semana'],
  ['resueltosPorPlantilla', 'Resueltos por plantilla'],
  ['incompletosAlIngresar', 'Incompletos al ingresar'],
  ['escalamientos', 'Escalamientos'],
  ['accesosDenegados', 'Accesos denegados'],
  ['duplicadosDetectados', 'Duplicados'],
  ['cicloPorRuta', 'Ciclo por ruta'],
  ['colaPorRuta', 'Espera hasta asignar'],
];

export function VistaMetricas({ usuarios }: { usuarios: readonly UsuarioPublico[] }): React.ReactElement {
  const [valores, setValores] = React.useState<Readonly<Record<string, Valor>> | null>(null);
  React.useEffect(() => {
    void (async () => {
      const r = await pedir('GET', '/api/metricas');
      if (r.status !== 200 || !esObjeto(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
      const m = r.cuerpo;
      const v: Record<string, Valor> = {};
      const porPersona = Array.isArray(m['completadosPorPersonaSemana']) ? (m['completadosPorPersonaSemana'] as unknown[]).filter(esObjeto) : [];
      v['completadosPorPersonaSemana'] = porPersona.length === 0 ? 'Sin datos'
        : porPersona.map((x) => [`${usuarios.find((u) => u.id === x['usuario'])?.nombre ?? texto(x['usuario'])} · ${texto(x['semana'])}`, String(x['completados'])] as const);
      for (const clave of ['cicloPorRuta', 'colaPorRuta']) {
        const porRuta = esObjeto(m[clave]) ? m[clave] : {};
        const filas = Object.entries(porRuta).map(([ruta, x]) => [RUTAS[ruta] ?? ruta, resumen(x)] as const);
        v[clave] = filas.length === 0 ? 'Sin datos' : filas;
      }
      for (const clave of ['resueltosPorPlantilla', 'incompletosAlIngresar', 'escalamientos', 'accesosDenegados']) v[clave] = proporcion(m[clave]);
      v['duplicadosDetectados'] = String(m['duplicadosDetectados']);
      setValores(v);
    })();
  }, [usuarios]);

  return (
    <section data-testid="vista-metricas" className="grid gap-6">
      <Encabezado titulo="Métricas" />
      <div data-testid="metricas" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {valores === null ? null : INDICADORES.map(([clave, titulo]) => {
          const valor = valores[clave] ?? '';
          const lista = typeof valor !== 'string';
          return (
            <Card key={clave} data-indicador={clave} className={lista ? 'gap-3 py-5 sm:col-span-2 lg:col-span-3' : 'gap-1 py-5'}>
              <CardContent className="grid gap-1">
                <h3 className="text-muted-foreground text-sm font-medium">{titulo}</h3>
                {lista ? (
                  <ul className="divide-border/70 mt-1 grid divide-y">
                    {valor.map(([nombre, dato]) => (
                      <li key={nombre} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-sm">
                        <span className="font-medium">{nombre}</span>
                        <span className="text-muted-foreground tabular-nums">{dato}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-2xl leading-tight font-semibold tracking-tight tabular-nums">{valor}</p>}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
