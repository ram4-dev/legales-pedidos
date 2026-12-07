import * as React from 'react';
import { Activity, BarChart3, Bell, Inbox, Scale, Send, ShieldCheck } from 'lucide-react';
import { fijarIdentidad, pedir } from '@/api.ts';
import type { UsuarioPublico } from '@/api.ts';
import { SelectNativo } from '@/components/comunes.tsx';
import { cn } from '@/lib/utils.ts';
import { mostrarMensaje, useMensaje } from '@/mensaje.ts';
import { NO_ENCONTRADO, ROLES, SIN_CONEXION, VISTAS } from '@/textos.ts';
import { VistaLegales } from '@/vistas/legales.tsx';
import { VistaMisPedidos } from '@/vistas/pedidos.tsx';
import { VistaSimulador } from '@/vistas/simulador.tsx';
import { VistaAuditoria, VistaAvisos, VistaMetricas } from '@/vistas/transversales.tsx';

// Comodidad: las pestañas dependen del rol, pero el servidor decide cada pedido.
function vistasDe(rol: string): readonly string[] {
  const comunes = ['simulador', 'mis-pedidos', 'avisos'];
  if (rol === 'legales') return ['simulador', 'mis-pedidos', 'legales', 'avisos'];
  if (rol === 'admin') return [...comunes, 'auditoria', 'metricas'];
  return comunes;
}

const ICONOS: Readonly<Record<string, React.ComponentType<{ className?: string }>>> = {
  simulador: Send, 'mis-pedidos': Inbox, legales: Scale, avisos: Bell, auditoria: ShieldCheck, metricas: BarChart3,
};

const etiquetaDe = (u: UsuarioPublico): string =>
  `${u.nombre} — ${ROLES[u.rol] ?? u.rol}${u.tarea === undefined ? '' : ` (${u.tarea})`}`;

function MensajeGlobal(): React.ReactElement {
  const { texto, esError } = useMensaje();
  return (
    <div
      data-testid="mensaje-global"
      role="status"
      aria-live="polite"
      className={cn(
        'empty:hidden rounded-lg border px-4 py-3 text-sm font-medium',
        esError ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-sky/25 bg-sky-soft text-sky',
      )}
    >
      {texto}
    </div>
  );
}

export function App(): React.ReactElement {
  const [usuarios, setUsuarios] = React.useState<readonly UsuarioPublico[]>([]);
  const [usuario, setUsuario] = React.useState<string | null>(null);
  const [vista, setVista] = React.useState<string | null>(null);

  React.useEffect(() => {
    void (async () => {
      const r = await pedir('GET', '/api/usuarios');
      if (r.status === 0) mostrarMensaje(SIN_CONEXION, true);
      else if (Array.isArray(r.cuerpo)) setUsuarios(r.cuerpo as UsuarioPublico[]);
    })();
  }, []);

  const yo = usuarios.find((u) => u.id === usuario);

  // La vista vive en la URL (#mis-pedidos): atrás y adelante funcionan. La identidad no: se elige en cada carga.
  const vistaDeHash = (): string => decodeURIComponent(window.location.hash.slice(1));

  const elegir = (id: string): void => {
    const nuevo = id === '' ? null : id;
    fijarIdentidad(nuevo);
    setUsuario(nuevo);
    const u = usuarios.find((x) => x.id === nuevo);
    const permitidas = u === undefined ? [] : vistasDe(u.rol);
    const pedida = vistaDeHash();
    const v = permitidas.includes(pedida) ? pedida : (permitidas[0] ?? null);
    setVista(v);
    if (v !== null && v !== pedida) window.history.replaceState(null, '', `#${v}`);
    mostrarMensaje('');
  };

  // Cambiar de vista es como cambiar de página: el foco vuelve al principio y el próximo Tab arranca por el comienzo.
  const inicio = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const alCambiar = (): void => {
      if (yo === undefined) return;
      const v = vistaDeHash();
      if (!vistasDe(yo.rol).includes(v)) return;
      setVista(v);
      mostrarMensaje('');
      inicio.current?.focus({ preventScroll: true });
    };
    window.addEventListener('hashchange', alCambiar);
    return () => { window.removeEventListener('hashchange', alCambiar); };
  }, [yo]);

  React.useEffect(() => {
    document.title = vista === null ? 'Pedidos a Legales' : `${VISTAS[vista] ?? vista} · Pedidos a Legales`;
  }, [vista]);

  function contenido(): React.ReactElement {
    if (yo === undefined || vista === null) {
      return (
        <div data-testid="sin-identidad" className="text-muted-foreground flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-16 text-center">
          <Activity className="size-8" aria-hidden="true" />
          <p className="text-base">Elegí una identidad para empezar.</p>
        </div>
      );
    }
    // La clave por usuario y vista vuelve a pedir los datos al cambiar de identidad.
    const clave = `${yo.id}-${vista}`;
    if (vista === 'simulador') return <VistaSimulador key={clave} />;
    if (vista === 'mis-pedidos') return <VistaMisPedidos key={clave} usuarios={usuarios} />;
    if (vista === 'legales') return <VistaLegales key={clave} usuarios={usuarios} yo={yo} />;
    if (vista === 'avisos') return <VistaAvisos key={clave} />;
    if (vista === 'auditoria') return <VistaAuditoria key={clave} usuarios={usuarios} />;
    if (vista === 'metricas') return <VistaMetricas key={clave} usuarios={usuarios} />;
    return <p>{NO_ENCONTRADO}</p>;
  }

  return (
    <div ref={inicio} tabIndex={-1} data-inicio="" className="min-h-dvh">
      <a href="#contenido" onClick={(ev) => { ev.preventDefault(); document.getElementById('contenido')?.focus(); }} className="bg-primary text-primary-foreground sr-only z-50 rounded-lg px-4 py-3 text-sm font-medium focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Saltar al contenido
      </a>
      <header className="bg-background z-40 border-b md:sticky md:top-0">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="bg-primary text-primary-foreground grid size-9 shrink-0 place-items-center rounded-xl">
              <Scale className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold tracking-tight">Pedidos a Legales</h1>
              <p className="text-muted-foreground truncate text-xs">Demo local con datos ficticios</p>
            </div>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <label htmlFor="identidad" className="text-muted-foreground shrink-0 text-sm">Quién sos</label>
            <SelectNativo
              id="identidad"
              data-testid="identidad"
              value={usuario ?? ''}
              onChange={(e) => { elegir(e.target.value); }}
              className="min-w-0 flex-1 sm:w-72"
            >
              <option value="">Elegí una identidad</option>
              {usuarios.map((u) => <option key={u.id} value={u.id}>{etiquetaDe(u)}</option>)}
            </SelectNativo>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 sm:px-6 md:grid-cols-[13rem_minmax(0,1fr)]">
        <aside className="md:sticky md:top-24 md:self-start">
          {yo === undefined ? null : (
            <nav aria-label="Secciones" className="flex flex-wrap gap-2 md:flex-col">
              {vistasDe(yo.rol).map((v) => {
                const Icono = ICONOS[v] ?? Inbox;
                const activa = vista === v;
                return (
                  <a
                    key={v}
                    href={`#${v}`}
                    data-testid={`nav-${v}`}
                    aria-current={activa ? 'page' : undefined}
                    className={cn(
                      'flex h-11 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-[color,background-color,scale] duration-150 ease-out motion-safe:active:scale-[0.97]',
                      activa ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                    )}
                  >
                    <Icono className="size-4" aria-hidden="true" />
                    {VISTAS[v] ?? v}
                  </a>
                );
              })}
            </nav>
          )}
        </aside>
        <main id="contenido" tabIndex={-1} data-inicio="" className="grid min-w-0 content-start gap-4">
          <MensajeGlobal />
          {contenido()}
        </main>
      </div>
    </div>
  );
}
