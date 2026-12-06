import { cursor, numeroDeCursor } from '../../src/contrato/index.ts';
import type { FuenteHechos, HechoIntake, LecturaHechos, TipoConocido } from '../../src/contrato/index.ts';
import { crearGestor } from '../../src/gestor/gestor.ts';
import type { GestorDePedidos } from '../../src/gestor/gestor.ts';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type DatosHecho = DistributiveOmit<HechoIntake, 'id' | 'origen' | 'en'>;

export function relojFijo(inicio = '2026-12-01T09:00:00.000Z'): () => string {
  const base = Date.parse(inicio);
  let i = 0;
  return () => new Date(base + 1000 * i++).toISOString();
}

function armar(hs: readonly DatosHecho[], desde: number, reloj: () => string): HechoIntake[] {
  return hs.map((h, i) => ({ ...h, id: cursor('intake', desde + i + 1), origen: 'intake', en: reloj() }) as HechoIntake);
}

export function fuenteEnMemoria(inicial: readonly DatosHecho[] = []): FuenteHechos<HechoIntake> & { agregar(...hs: DatosHecho[]): void } {
  const reloj = relojFijo('2026-11-30T09:00:00.000Z');
  const hechos: HechoIntake[] = armar(inicial, 0, reloj);
  return {
    agregar(...hs) {
      hechos.push(...armar(hs, hechos.length, reloj));
    },
    async leerDesde(desde) {
      const n = desde === null ? 0 : numeroDeCursor('intake', desde);
      if (n === undefined || n > hechos.length) return { clase: 'cursor_invalido' };
      const nuevos = hechos.slice(n);
      return { clase: 'ok', hechos: nuevos, cursor: nuevos.at(-1)?.id ?? desde };
    },
  };
}

export function fuenteQueIgnoraCursor(hechos: readonly HechoIntake[]): FuenteHechos<HechoIntake> {
  return { leerDesde: async () => ({ clase: 'ok', hechos: [...hechos, ...hechos], cursor: hechos.at(-1)?.id ?? null }) };
}

export function fuenteFija(r: LecturaHechos<HechoIntake> | Error): FuenteHechos<HechoIntake> {
  return { leerDesde: async () => { if (r instanceof Error) throw r; return r; } };
}

export function gestorCon(...hs: DatosHecho[]): { g: GestorDePedidos; fuente: ReturnType<typeof fuenteEnMemoria> } {
  const fuente = fuenteEnMemoria(hs);
  return { g: crearGestor({ intake: fuente, ahora: relojFijo() }), fuente };
}

export function creado(pedidoId: string, tipo: TipoConocido, solicitante = 'laura.gomez@empresa.test'): DatosHecho {
  return { pedidoId, accion: 'pedido_creado', canal: 'correo', tipo, solicitante };
}

export function derivado(pedidoId: string, tipo: TipoConocido): DatosHecho {
  return { pedidoId, accion: 'derivado_a_triage', tipo };
}
