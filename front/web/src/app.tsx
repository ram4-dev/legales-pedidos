import * as React from 'react';
import { Activity, BarChart3, Bell, Inbox, Scale, Send, ShieldCheck } from 'lucide-react';
import { setIdentity, request } from '@/api.ts';
import type { PublicUser } from '@/api.ts';
import { NativeSelect } from '@/components/common.tsx';
import { cn } from '@/lib/utils.ts';
import { showMessage, useMessage } from '@/message.ts';
import { NOT_FOUND, ROLES, NO_CONNECTION, TASKS, VIEWS } from '@/texts.ts';
import { LegalView } from '@/views/legal.tsx';
import { MyRequestsView } from '@/views/requests.tsx';
import { SimulatorView } from '@/views/simulator.tsx';
import { AuditView, NoticeView, MetricsView } from '@/views/crosscutting.tsx';

// Comodidad: las pestañas dependen del rol, pero el servidor decide cada pedido.
function viewsOf(role: string): readonly string[] {
  // El solicitante no usa la plataforma para enterarse: las respuestas le llegan al correo o al chat (en el simulador).
  // «Avisos» queda solo para el admin, como registro de la bandeja de salida.
  const common = ['simulator', 'my-requests'];
  if (role === 'legal') return [...common, 'legal'];
  if (role === 'admin') return [...common, 'notices', 'audit', 'metrics'];
  return common;
}

const ICONS: Readonly<Record<string, React.ComponentType<{ className?: string }>>> = {
  simulator: Send, 'my-requests': Inbox, legal: Scale, notices: Bell, audit: ShieldCheck, metrics: BarChart3,
};

const labelOf = (u: PublicUser): string =>
  `${u.name} — ${ROLES[u.role] ?? u.role}${u.task === undefined ? '' : ` (${TASKS[u.task] ?? u.task})`}`;

function GlobalMessage(): React.ReactElement {
  const { text, isError } = useMessage();
  return (
    <div
      data-testid="message-global"
      role="status"
      aria-live="polite"
      className={cn(
        'empty:hidden rounded-lg border px-4 py-3 text-sm font-medium',
        isError ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-sky/25 bg-sky-soft text-sky',
      )}
    >
      {text}
    </div>
  );
}

export function App(): React.ReactElement {
  const [users, setUsers] = React.useState<readonly PublicUser[]>([]);
  const [user, setUser] = React.useState<string | null>(null);
  const [view, setView] = React.useState<string | null>(null);

  React.useEffect(() => {
    void (async () => {
      const r = await request('GET', '/api/users');
      if (r.status === 0) showMessage(NO_CONNECTION, true);
      else if (Array.isArray(r.body)) setUsers(r.body as PublicUser[]);
    })();
  }, []);

  const me = users.find((u) => u.id === user);

  // La vista vive en la URL (#mis-pedidos): atrás y adelante funcionan. La identidad no: se elige en cada carga.
  const hashView = (): string => decodeURIComponent(window.location.hash.slice(1));

  const choose = (id: string): void => {
    const fresh = id === '' ? null : id;
    setIdentity(fresh);
    setUser(fresh);
    const u = users.find((x) => x.id === fresh);
    const allowed = u === undefined ? [] : viewsOf(u.role);
    const requested = hashView();
    const v = allowed.includes(requested) ? requested : (allowed[0] ?? null);
    setView(v);
    if (v !== null && v !== requested) window.history.replaceState(null, '', `#${v}`);
    showMessage('');
  };

  // Cambiar de vista es como cambiar de página: el foco vuelve al principio y el próximo Tab arranca por el comienzo.
  const start = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const onChange = (): void => {
      if (me === undefined) return;
      const v = hashView();
      if (!viewsOf(me.role).includes(v)) return;
      setView(v);
      showMessage('');
      start.current?.focus({ preventScroll: true });
    };
    window.addEventListener('hashchange', onChange);
    return () => { window.removeEventListener('hashchange', onChange); };
  }, [me]);

  React.useEffect(() => {
    document.title = view === null ? 'Pedidos a Legales' : `${VIEWS[view] ?? view} · Pedidos a Legales`;
  }, [view]);

  function content(): React.ReactElement {
    if (me === undefined || view === null) {
      return (
        <div data-testid="no-identity" className="text-muted-foreground flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-16 text-center">
          <Activity className="size-8" aria-hidden="true" />
          <p className="text-base">Elegí una identidad.</p>
        </div>
      );
    }
    // La clave por usuario y vista vuelve a pedir los datos al cambiar de identidad.
    const key = `${me.id}-${view}`;
    if (view === 'simulator') return <SimulatorView key={key} withInbox={me.role !== 'admin'} />;
    if (view === 'my-requests') return <MyRequestsView key={key} users={users} />;
    if (view === 'legal') return <LegalView key={key} users={users} me={me} />;
    if (view === 'notices') return <NoticeView key={key} />;
    if (view === 'audit') return <AuditView key={key} users={users} />;
    if (view === 'metrics') return <MetricsView key={key} users={users} />;
    return <p>{NOT_FOUND}</p>;
  }

  return (
    <div ref={start} tabIndex={-1} data-start="" className="min-h-dvh">
      <a href="#content" onClick={(ev) => { ev.preventDefault(); document.getElementById('content')?.focus(); }} className="bg-primary text-primary-foreground sr-only z-50 rounded-lg px-4 py-3 text-sm font-medium focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Saltar al contenido
      </a>
      <header className="bg-background z-40 border-b md:sticky md:top-0">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="bg-primary text-primary-foreground grid size-8 shrink-0 place-items-center rounded-lg">
              <Scale className="size-4" aria-hidden="true" />
            </span>
            <h1 className="truncate text-base font-semibold tracking-tight">Pedidos a Legales</h1>
            <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-medium">Demo</span>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <label htmlFor="identity" className="sr-only">Identidad</label>
            <NativeSelect
              id="identity"
              data-testid="identity"
              value={user ?? ''}
              onChange={(e) => { choose(e.target.value); }}
              className="min-w-0 flex-1 sm:w-72"
            >
              <option value="">Elegí una identidad</option>
              {users.map((u) => <option key={u.id} value={u.id}>{labelOf(u)}</option>)}
            </NativeSelect>
          </div>
        </div>
        {me === undefined ? null : (
          <nav aria-label="Secciones" className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-2 sm:px-4">
            {viewsOf(me.role).map((v) => {
              const Icon = ICONS[v] ?? Inbox;
              const active = view === v;
              return (
                <a
                  key={v}
                  href={`#${v}`}
                  data-testid={`nav-${v}`}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-medium transition-[color,border-color] duration-150 ease-out',
                    active ? 'border-primary text-foreground' : 'text-muted-foreground hover:text-foreground border-transparent',
                  )}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  {VIEWS[v] ?? v}
                </a>
              );
            })}
          </nav>
        )}
      </header>

      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <main id="content" tabIndex={-1} data-start="" className="grid min-w-0 content-start gap-4">
          <GlobalMessage />
          {content()}
        </main>
      </div>
    </div>
  );
}
