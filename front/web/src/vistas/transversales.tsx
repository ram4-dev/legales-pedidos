import * as React from 'react';
import { Bell, CheckCircle2, Filter, Hand, MailWarning } from 'lucide-react';
import { pedir } from '@/api.ts';
import type { UsuarioPublico } from '@/api.ts';
import { BotonAccion, Campo, Encabezado, EstadoBadge, esObjeto, texto } from '@/components/comunes.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table.tsx';
import { mostrarMensaje } from '@/mensaje.ts';
import { FALTANTES, textoStatus } from '@/textos.ts';

const MOTIVOS: Readonly<Record<string, string>> = { faltan_datos: 'Faltan datos', tomado: 'Tomado', completado: 'Completado' };
const ICONO_MOTIVO: Readonly<Record<string, React.ComponentType<{ className?: string }>>> = { faltan_datos: MailWarning, tomado: Hand, completado: CheckCircle2 };

// Lo que dice el servidor: la pantalla no filtra avisos ni decide quién ve la bandeja completa.
export function VistaAvisos(): React.ReactElement {
  const [avisos, setAvisos] = React.useState<readonly Record<string, unknown>[] | null>(null);
  React.useEffect(() => {
    void (async () => {
      const r = await pedir('GET', '/api/notificaciones');
      if (r.status !== 200 || !Array.isArray(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
      setAvisos((r.cuerpo as unknown[]).filter(esObjeto));
    })();
  }, []);

  return (
    <section data-testid="vista-avisos" className="grid gap-6">
      <Encabezado titulo="Avisos" descripcion="Lo que el circuito te avisó por correo o chat." />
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
              const faltan = Array.isArray(n['faltan']) ? (n['faltan'] as string[]).map((f) => FALTANTES[f] ?? f).join(', ') : '';
              return (
                <li key={i} data-testid="aviso" className="bg-card flex gap-3 rounded-xl border p-4 shadow-xs">
                  <span className={motivo === 'faltan_datos' ? 'bg-amber-soft text-amber grid size-10 shrink-0 place-items-center rounded-xl' : 'bg-muted text-muted-foreground grid size-10 shrink-0 place-items-center rounded-xl'}>
                    <Icono className="size-5" />
                  </span>
                  <div className="grid min-w-0 flex-1 gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong data-campo="motivo" className="text-sm">{MOTIVOS[motivo] ?? motivo}</strong>
                      <span className="text-muted-foreground font-mono text-xs" data-campo="pedido">{texto(n['pedidoId'])}</span>
                      <EstadoBadge estado={texto(n['estado'])} className="ml-auto" />
                    </div>
                    {faltan === '' ? null : <p className="text-sm">Falta: <span data-campo="faltan" className="font-medium">{faltan}</span></p>}
                    {typeof n['para'] === 'string' ? <p className="text-muted-foreground truncate text-xs">Para: <span data-campo="para">{n['para']}</span></p> : null}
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
      <Encabezado titulo="Auditoría" descripcion="Cada paso del circuito y cada acceso, sin contenido de contratos." />
      <Card className="gap-4">
        <CardContent>
          <form className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={(ev) => { ev.preventDefault(); }}>
            <Campo id="auditoria-filtro" etiqueta="Filtrar por ID de pedido">
              <Input id="auditoria-filtro" data-testid="auditoria-filtro" placeholder="P-0001" value={filtro} onChange={(ev) => { setFiltro(ev.target.value); }} />
            </Campo>
            <BotonAccion variant="secondary" data-testid="auditoria-aplicar" alClic={() => cargar(filtro.trim())}><Filter aria-hidden="true" />Filtrar</BotonAccion>
          </form>
        </CardContent>
        <CardContent data-testid="auditoria">
          {entradas === null ? null : entradas.length === 0 ? <p className="text-muted-foreground text-sm">No hay entradas</p> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cuándo</TableHead>
                  <TableHead>Pedido</TableHead>
                  <TableHead>Acción</TableHead>
                  <TableHead>Quién</TableHead>
                  <TableHead>Origen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entradas.map((e, i) => (
                  <TableRow key={i} data-testid="entrada">
                    <TableCell className="text-muted-foreground text-xs" data-campo="en">{texto(e['en'])}</TableCell>
                    <TableCell className="font-mono text-xs" data-campo="pedido">{texto(e['pedidoId'])}</TableCell>
                    <TableCell data-campo="accion" className="font-medium">{texto(e['accion'])}</TableCell>
                    <TableCell data-campo="quien">{quienDe(e['quien'])}</TableCell>
                    <TableCell className="text-muted-foreground" data-campo="origen">{texto(e['origen'])}</TableCell>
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
const RUTAS: Readonly<Record<string, string>> = { plantilla: 'Plantilla', redaccion: 'Redacción', revision_especializada: 'Revisión especializada' };

const INDICADORES: readonly (readonly [string, string, string])[] = [
  ['completadosPorPersonaSemana', 'Completados por persona', 'Por semana'],
  ['resueltosPorPlantilla', 'Resueltos por plantilla', 'Sobre los completados'],
  ['incompletosAlIngresar', 'Incompletos al ingresar', 'Llegaron sin los datos mínimos'],
  ['escalamientos', 'Escalamientos', 'De plantilla a revisión'],
  ['accesosDenegados', 'Accesos denegados', 'Consultas de estado rechazadas'],
  ['duplicadosDetectados', 'Duplicados detectados', 'Fusionados por el Intake'],
  ['cicloPorRuta', 'Ciclo por ruta', 'De ingreso a completado'],
  ['colaPorRuta', 'Espera en cola', 'Hasta que alguien lo toma'],
];

export function VistaMetricas({ usuarios }: { usuarios: readonly UsuarioPublico[] }): React.ReactElement {
  const [valores, setValores] = React.useState<Readonly<Record<string, string>> | null>(null);
  React.useEffect(() => {
    void (async () => {
      const r = await pedir('GET', '/api/metricas');
      if (r.status !== 200 || !esObjeto(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
      const m = r.cuerpo;
      const v: Record<string, string> = {};
      const porPersona = Array.isArray(m['completadosPorPersonaSemana']) ? (m['completadosPorPersonaSemana'] as unknown[]).filter(esObjeto) : [];
      v['completadosPorPersonaSemana'] = porPersona.length === 0 ? 'Sin datos'
        : porPersona.map((x) => `${usuarios.find((u) => u.id === x['usuario'])?.nombre ?? texto(x['usuario'])} · ${texto(x['semana'])}: ${String(x['completados'])}`).join('; ');
      for (const clave of ['cicloPorRuta', 'colaPorRuta']) {
        const porRuta = esObjeto(m[clave]) ? m[clave] : {};
        v[clave] = Object.entries(porRuta).map(([ruta, x]) => `${RUTAS[ruta] ?? ruta}: ${resumen(x)}`).join('; ') || 'Sin datos';
      }
      for (const clave of ['resueltosPorPlantilla', 'incompletosAlIngresar', 'escalamientos', 'accesosDenegados']) v[clave] = proporcion(m[clave]);
      v['duplicadosDetectados'] = String(m['duplicadosDetectados']);
      setValores(v);
    })();
  }, [usuarios]);

  return (
    <section data-testid="vista-metricas" className="grid gap-6">
      <Encabezado titulo="Métricas" descripcion="Indicadores del circuito calculados sobre los hechos de cada módulo." />
      <div data-testid="metricas" className="grid gap-4 sm:grid-cols-2">
        {valores === null ? null : INDICADORES.map(([clave, titulo, ayuda]) => (
          <Card key={clave} data-indicador={clave} className={clave === 'cicloPorRuta' || clave === 'colaPorRuta' || clave === 'completadosPorPersonaSemana' ? 'gap-2 sm:col-span-2' : 'gap-2'}>
            <CardHeader>
              <CardDescription>{titulo}</CardDescription>
              <CardTitle className="text-xl font-semibold tabular-nums">{valores[clave]}</CardTitle>
            </CardHeader>
            <CardContent><p className="text-muted-foreground text-xs">{ayuda}</p></CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}
