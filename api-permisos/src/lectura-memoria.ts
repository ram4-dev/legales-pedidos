import type { FichaEstado, LecturaEstado } from '../../app/src/contrato/index.ts';

export function lecturaEnMemoria(fichas: readonly FichaEstado[]): LecturaEstado {
  const mapa = new Map(fichas.map((f) => [f.id, f]));
  return { ficha: async (id) => mapa.get(id) };
}
