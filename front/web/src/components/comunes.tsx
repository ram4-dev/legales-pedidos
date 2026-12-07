import * as React from 'react';
import { ChevronDown, LoaderCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Label } from '@/components/ui/label.tsx';
import { cn } from '@/lib/utils.ts';
import { ESTADOS } from '@/textos.ts';

// Tono por estado; el texto siempre va escrito, nunca solo el color.
const TONOS: Readonly<Record<string, string>> = {
  incompleto: 'bg-amber-soft text-amber border-amber/25',
  recibido: 'bg-muted text-muted-foreground border-border',
  en_triage: 'bg-muted text-muted-foreground border-border',
  en_plantilla: 'bg-sky-soft text-sky border-sky/25',
  en_redaccion: 'bg-sky-soft text-sky border-sky/25',
  en_revision_especializada: 'bg-sky-soft text-sky border-sky/25',
  listo_para_entrega: 'bg-green-soft text-green border-green/25',
  completado: 'bg-green-soft text-green border-green/25',
};

export function EstadoBadge({ estado, className }: { estado: string | undefined; className?: string }): React.ReactElement {
  return (
    <Badge variant="outline" data-campo="estado" className={cn('px-2.5 py-1 text-xs', TONOS[estado ?? ''], className)}>
      {estado === undefined ? '' : (ESTADOS[estado] ?? estado)}
    </Badge>
  );
}

// Select nativo con el estilo de los componentes: accesible con teclado y lector, y fácil de automatizar.
export function SelectNativo({ className, children, ...props }: React.ComponentProps<'select'>): React.ReactElement {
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

export function Campo({ id, etiqueta, ayuda, children, className }: { id: string; etiqueta: string; ayuda?: string; children: React.ReactNode; className?: string }): React.ReactElement {
  return (
    <div className={cn('grid gap-1.5', className)}>
      <Label htmlFor={id} className="text-sm font-medium">{etiqueta}</Label>
      {children}
      {ayuda === undefined ? null : <p className="text-muted-foreground text-xs">{ayuda}</p>}
    </div>
  );
}

// El botón queda deshabilitado hasta que termina la acción y conserva su texto.
// El spinner aparece recién a los 150 ms, para que una respuesta rápida no parpadee.
export function BotonAccion({ alClic, children, disabled, type = 'button', ...props }: Omit<React.ComponentProps<typeof Button>, 'onClick'> & { alClic: () => Promise<void> }): React.ReactElement {
  const [ocupado, setOcupado] = React.useState(false);
  const [girando, setGirando] = React.useState(false);
  React.useEffect(() => {
    if (!ocupado) { setGirando(false); return undefined; }
    const t = setTimeout(() => { setGirando(true); }, 150);
    return () => { clearTimeout(t); };
  }, [ocupado]);
  return (
    <Button
      type={type}
      {...props}
      disabled={disabled === true || ocupado}
      aria-busy={ocupado || undefined}
      onClick={(ev) => {
        if (type === 'submit') ev.preventDefault();
        setOcupado(true);
        void alClic().finally(() => { setOcupado(false); });
      }}
    >
      {girando ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : null}
      {children}
    </Button>
  );
}

export function Encabezado({ titulo, descripcion, children }: { titulo: string; descripcion?: string; children?: React.ReactNode }): React.ReactElement {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-2xl font-semibold tracking-tight">{titulo}</h2>
        {descripcion === undefined ? null : <p className="text-muted-foreground mt-1 text-sm">{descripcion}</p>}
      </div>
      {children}
    </div>
  );
}

export function Dato({ etiqueta, children, campo }: { etiqueta: string; children: React.ReactNode; campo?: string }): React.ReactElement {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground text-xs font-medium">{etiqueta}</dt>
      <dd className="mt-1 text-sm break-words" {...(campo === undefined ? {} : { 'data-campo': campo })}>{children}</dd>
    </div>
  );
}

// Fechas en el idioma del navegador, con la ISO completa como dato de la etiqueta <time>.
const FORMATO_FECHA = new Intl.DateTimeFormat(navigator.languages as string[], { dateStyle: 'short', timeStyle: 'short' });
export function Fecha({ iso, className }: { iso: string; className?: string }): React.ReactElement {
  const d = new Date(iso);
  return <time dateTime={iso} title={iso} className={className}>{Number.isNaN(d.getTime()) ? iso : FORMATO_FECHA.format(d)}</time>;
}

// Número y unidad nunca quedan en renglones distintos.
export const conUnidad = (n: number, unidad: string): string => `${n.toLocaleString(navigator.languages as string[])}\u00a0${unidad}`;

export const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const texto = (v: unknown): string => (typeof v === 'string' ? v : '');
