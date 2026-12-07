import { cursor, numeroDeCursor } from '../../app/src/contrato/index.ts';
import type { Cursor, DatosHechoPermisos, FuenteHechos, HechoPermisos, LecturaHechos } from '../../app/src/contrato/index.ts';

// Lo único que elige quien registra. id, origen y en los pone el registro.
export type DatosAcceso = DatosHechoPermisos;

export class RegistroAccesos implements FuenteHechos<HechoPermisos> {
  readonly #hechos: HechoPermisos[] = [];   // solo agrega: no hay métodos para editar ni borrar
  readonly #reloj: () => string;            // ISO 8601

  constructor(reloj: () => string = () => new Date().toISOString()) {
    this.#reloj = reloj;
  }

  async registrar(d: DatosHechoPermisos): Promise<HechoPermisos> {
    // El id y el push corren sin await en el medio: las llamadas concurrentes no repiten id. Clave por clave, nunca spread de d.
    const id = cursor('permisos', this.#hechos.length + 1);
    const en = this.#reloj();
    const hecho: HechoPermisos = Object.freeze(d.accion === 'listado'
      ? { id, origen: 'permisos', en, usuario: d.usuario, accion: 'listado', cantidad: d.cantidad } as const
      : { id, origen: 'permisos', en, pedidoId: d.pedidoId, usuario: d.usuario, accion: d.accion } as const);
    this.#hechos.push(hecho);
    return hecho;
  }

  async leerDesde(desde: Cursor | null): Promise<LecturaHechos<HechoPermisos>> {
    const n = desde === null ? 0 : numeroDeCursor('permisos', desde);
    if (n === undefined || n > this.#hechos.length) return { clase: 'cursor_invalido' };
    const hechos = this.#hechos.slice(n);
    return { clase: 'ok', hechos, cursor: hechos.at(-1)?.id ?? desde };
  }
}
