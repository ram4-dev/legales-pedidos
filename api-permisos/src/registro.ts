import { cursor, numeroDeCursor } from '../../app/src/contrato/index.ts';
import type { Cursor, FuenteHechos, HechoPermisos, LecturaHechos } from '../../app/src/contrato/index.ts';

// Lo único que elige quien registra. id, origen y en los pone el registro.
export type DatosAcceso = Pick<HechoPermisos, 'pedidoId' | 'usuario' | 'accion'>;

export class RegistroAccesos implements FuenteHechos<HechoPermisos> {
  readonly #hechos: HechoPermisos[] = [];   // solo agrega: no hay métodos para editar ni borrar
  readonly #reloj: () => string;            // ISO 8601

  constructor(reloj: () => string = () => new Date().toISOString()) {
    this.#reloj = reloj;
  }

  async registrar(d: DatosAcceso): Promise<HechoPermisos> {
    // El id y el push corren sin await en el medio: las llamadas concurrentes no repiten id.
    const hecho: HechoPermisos = Object.freeze({
      id: cursor('permisos', this.#hechos.length + 1),
      origen: 'permisos',
      en: this.#reloj(),
      pedidoId: d.pedidoId,
      usuario: d.usuario,
      accion: d.accion,
    });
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
