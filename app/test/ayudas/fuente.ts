import { numeroDeCursor } from '../../src/contrato/index.ts';
import type { Cursor, FuenteHechos, Hecho, HechoGestor, HechoIntake, HechoPermisos, LecturaHechos, Origen } from '../../src/contrato/index.ts';

export interface FuenteFicticia<H extends Hecho> extends FuenteHechos<H> {
  agregar(...hechos: readonly H[]): void;    // los agrega al final sin validar nada (los tests de hecho_invalido los necesitan)
  vaciar(): void;                            // la fuente pierde lo que tenía: un cursor guardado queda posterior al último
  readonly llamadas: (Cursor | null)[];      // los `desde` recibidos, en orden
  falla: Error | null;                       // si no es null, leerDesde rechaza con este error
}

// Misma semántica que Store.leerDesde del Intake: los id son contiguos desde 1 y el hecho n está en la posición n - 1.
export function fuenteFicticia<H extends Hecho>(origen: Origen, hechos: readonly H[] = []): FuenteFicticia<H> {
  let guardados: H[] = [...hechos];
  const llamadas: (Cursor | null)[] = [];
  const fuente: FuenteFicticia<H> = {
    llamadas,
    falla: null,
    agregar(...nuevos: readonly H[]): void {
      guardados.push(...nuevos);
    },
    vaciar(): void {
      guardados = [];
    },
    async leerDesde(desde: Cursor | null): Promise<LecturaHechos<H>> {
      llamadas.push(desde);
      if (fuente.falla !== null) throw fuente.falla;
      if (desde === null) {
        const todos = [...guardados];
        return { clase: 'ok', hechos: todos, cursor: todos.at(-1)?.id ?? null };
      }
      const n = numeroDeCursor(origen, desde);
      if (n === undefined || n > guardados.length) return { clase: 'cursor_invalido' };
      const nuevos = guardados.slice(n);
      return { clase: 'ok', hechos: nuevos, cursor: nuevos.at(-1)?.id ?? desde };
    },
  };
  return fuente;
}

export interface FuentesFicticias {
  intake: FuenteFicticia<HechoIntake>;
  gestor: FuenteFicticia<HechoGestor>;
  permisos: FuenteFicticia<HechoPermisos>;
}

export function fuentesFicticias(hechos: readonly Hecho[] = []): FuentesFicticias {
  const f: FuentesFicticias = {
    intake: fuenteFicticia<HechoIntake>('intake'),
    gestor: fuenteFicticia<HechoGestor>('gestor'),
    permisos: fuenteFicticia<HechoPermisos>('permisos'),
  };
  for (const h of hechos) agregarHecho(f, h);
  return f;
}

export function agregarHecho(f: FuentesFicticias, h: Hecho): void {
  switch (h.origen) {
    case 'intake': f.intake.agregar(h); break;
    case 'gestor': f.gestor.agregar(h); break;
    case 'permisos': f.permisos.agregar(h); break;
  }
}
