import * as React from 'react';
import { ChevronDown, LoaderCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Label } from '@/components/ui/label.tsx';
import { cn } from '@/lib/utils.ts';
import { STATUSES } from '@/texts.ts';

// Tono por estado; el texto siempre va escrito, nunca solo el color.
const TONES: Readonly<Record<string, string>> = {
  incomplete: 'bg-amber-soft text-amber border-amber/25',
  received: 'bg-muted text-muted-foreground border-border',
  in_triage: 'bg-muted text-muted-foreground border-border',
  in_template: 'bg-sky-soft text-sky border-sky/25',
  in_drafting: 'bg-sky-soft text-sky border-sky/25',
  in_specialized_review: 'bg-sky-soft text-sky border-sky/25',
  ready_for_delivery: 'bg-green-soft text-green border-green/25',
  completed: 'bg-green-soft text-green border-green/25',
};

export function StatusBadge({ status, className }: { status: string | undefined; className?: string }): React.ReactElement {
  return (
    <Badge variant="outline" data-field="status" className={cn('px-2.5 py-1 text-xs', TONES[status ?? ''], className)}>
      {status === undefined ? '' : (STATUSES[status] ?? status)}
    </Badge>
  );
}

// Select nativo con el estilo de los componentes: accesible con teclado y lector, y fácil de automatizar.
export function NativeSelect({ className, children, ...props }: React.ComponentProps<'select'>): React.ReactElement {
  return (
    <div className={cn('relative', className)}>
      <select
        {...props}
        className="border-input bg-background text-foreground dark:bg-input/30 focus-visible:border-ring h-11 w-full appearance-none rounded-md border pr-10 pl-3 text-base shadow-xs transition-[color,box-shadow] md:text-sm"
      >
        {children}
      </select>
      <ChevronDown aria-hidden="true" className="text-muted-foreground pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2" />
    </div>
  );
}

export function Field({ id, label, helper, children, className }: { id: string; label: string; helper?: string; children: React.ReactNode; className?: string }): React.ReactElement {
  return (
    <div className={cn('grid gap-1.5', className)}>
      <Label htmlFor={id} className="text-sm font-medium">{label}</Label>
      {children}
      {helper === undefined ? null : <p className="text-muted-foreground text-xs">{helper}</p>}
    </div>
  );
}

// El botón queda deshabilitado hasta que termina la acción y conserva su texto.
// El spinner aparece recién a los 150 ms, para que una respuesta rápida no parpadee.
export function ActionButton({ onAction, children, disabled, type = 'button', ...props }: Omit<React.ComponentProps<typeof Button>, 'onClick'> & { onAction: () => Promise<void> }): React.ReactElement {
  const [busy, setBusy] = React.useState(false);
  const [spinning, setSpinning] = React.useState(false);
  React.useEffect(() => {
    if (!busy) { setSpinning(false); return undefined; }
    const t = setTimeout(() => { setSpinning(true); }, 150);
    return () => { clearTimeout(t); };
  }, [busy]);
  return (
    <Button
      type={type}
      {...props}
      disabled={disabled === true || busy}
      aria-busy={busy || undefined}
      onClick={(ev) => {
        if (type === 'submit') ev.preventDefault();
        setBusy(true);
        void onAction().finally(() => { setBusy(false); });
      }}
    >
      {spinning ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : null}
      {children}
    </Button>
  );
}

export function Heading({ title, description, children }: { title: string; description?: string; children?: React.ReactNode }): React.ReactElement {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
        {description === undefined ? null : <p className="text-muted-foreground mt-1 text-sm">{description}</p>}
      </div>
      {children}
    </div>
  );
}

export function Data({ label, children, field }: { label: string; children: React.ReactNode; field?: string }): React.ReactElement {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground text-xs font-medium">{label}</dt>
      <dd className="mt-1 text-sm break-words" {...(field === undefined ? {} : { 'data-field': field })}>{children}</dd>
    </div>
  );
}

// Fechas en el idioma del navegador, con la ISO completa como dato de la etiqueta <time>.
const DATE_FORMAT = new Intl.DateTimeFormat(navigator.languages as string[], { dateStyle: 'short', timeStyle: 'short' });
export function DateTime({ iso, className }: { iso: string; className?: string }): React.ReactElement {
  const d = new Date(iso);
  return <time dateTime={iso} title={iso} className={className}>{Number.isNaN(d.getTime()) ? iso : DATE_FORMAT.format(d)}</time>;
}

// Número y unidad nunca quedan en renglones distintos.
export const withUnit = (n: number, unit: string): string => `${n.toLocaleString(navigator.languages as string[])}\u00a0${unit}`;

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const text = (v: unknown): string => (typeof v === 'string' ? v : '');
