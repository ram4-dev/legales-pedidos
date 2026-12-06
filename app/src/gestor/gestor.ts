import { cursor, decidir, numeroDeCursor, ESTADO_DE, usuarioPorId } from '../contrato/index.ts';
import type {
  ComandoGestor, Cursor, Decision, ErrorGestor, FuenteHechos, Gestor, HechoGestor, HechoIntake, LecturaEstado, LecturaHechos,
  PedidoGestor, Ruta, Usuario, UsuarioId,
} from '../contrato/index.ts';
import { comandosDeTriage } from '../triage/triage.ts';
import { crearRepositorioEnMemoria, huellaDocumento } from './documentos.ts';
import type { LecturaDocumentos } from './documentos.ts';
import { armarFicha, conHechoIntake } from './ficha.ts';
import type { DatosIntake } from './ficha.ts';

export type ResultadoSincronizacion =
  | { readonly clase: 'ok'; readonly cursor: Cursor | null; readonly rechazados: readonly { readonly hecho: Cursor; readonly error: ErrorGestor['error'] }[] }
  | { readonly clase: 'error'; readonly error: 'cursor_invalido' };
export type ResultadoSubirDocumento = Decision | { readonly clase: 'error'; readonly error: 'contenido_vacio' };
export interface GestorDePedidos extends Gestor, LecturaEstado {
  sincronizar(): Promise<ResultadoSincronizacion>;
  subirDocumento(p: { readonly requestId: string; readonly pedidoId: string; readonly por: UsuarioId; readonly contenido: Uint8Array }): Promise<ResultadoSubirDocumento>;
  readonly documentos: LecturaDocumentos;
}

function congelar<T>(x: T): T {
  if (typeof x === 'object' && x !== null && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x)) congelar(v);
  }
  return x;
}

export function crearGestor(o: {
  readonly intake: FuenteHechos<HechoIntake>;
  readonly ahora: () => string;
  readonly usuario?: (id: UsuarioId) => Usuario | undefined;
}): GestorDePedidos {
  const { intake: fuente, ahora } = o;
  const usuario = o.usuario ?? usuarioPorId;
  const pedidos = new Map<string, PedidoGestor>();
  const datosIntake = new Map<string, DatosIntake>();
  const hechos: HechoGestor[] = [];
  let cursorIntake: Cursor | null = null;
  const repo = crearRepositorioEnMemoria(ahora);
  const versionesRegistradas = new Map<string, Set<number>>();   // pedido -> versiones ya publicadas como hecho
  let cadena: Promise<unknown> = Promise.resolve();

  function enSerie<T>(f: () => T | Promise<T>): Promise<T> {
    const p = cadena.then(f, f);
    cadena = p.catch(() => undefined);
    return p;
  }

  function aplicar(c: ComandoGestor): Decision {
    const d = decidir(pedidos.get(c.pedidoId), c, { ahora: ahora(), usuario });
    if (d.clase === 'aplicado') {
      pedidos.set(c.pedidoId, congelar(d.pedido));
      hechos.push(congelar({ id: cursor('gestor', hechos.length + 1), ...d.hecho }));
    }
    return d;
  }

  async function pasoSubirVersion(c: Extract<ComandoGestor, { tipo: 'subir_version' }>): Promise<Decision> {
    const d = decidir(pedidos.get(c.pedidoId), c, { ahora: ahora(), usuario });
    if (d.clase !== 'aplicado') return d;
    const v = await repo.vigente(c.pedidoId);
    if (v === undefined || v.sha256 !== c.sha256 || v.bytes !== c.bytes || v.subidoPor !== c.por) {
      return { clase: 'error', error: 'sin_documento' };
    }
    if (versionesRegistradas.get(c.pedidoId)?.has(v.version)) return { clase: 'error', error: 'sin_documento' };
    const r = aplicar(c);
    if (r.clase === 'aplicado') {
      const set = versionesRegistradas.get(c.pedidoId) ?? new Set<number>();
      set.add(v.version);
      versionesRegistradas.set(c.pedidoId, set);
    }
    return r;
  }

  return {
    sincronizar() {
      return enSerie(async (): Promise<ResultadoSincronizacion> => {
        const r: LecturaHechos<HechoIntake> = await fuente.leerDesde(cursorIntake);
        if (r.clase === 'cursor_invalido') return { clase: 'error', error: 'cursor_invalido' };
        const rechazados: { hecho: Cursor; error: ErrorGestor['error'] }[] = [];
        for (const h of r.hechos) {
          const n = numeroDeCursor('intake', h.id);
          const tope = cursorIntake === null ? undefined : numeroDeCursor('intake', cursorIntake);
          if (n === undefined || (tope !== undefined && n <= tope)) continue;
          const p = conHechoIntake(datosIntake.get(h.pedidoId), h);
          if (p !== undefined) datosIntake.set(h.pedidoId, congelar(p));
          for (const c of comandosDeTriage(h)) {
            const d = aplicar(c);
            if (d.clase === 'error') rechazados.push({ hecho: h.id, error: d.error });
          }
          cursorIntake = h.id;
        }
        return { clase: 'ok', cursor: cursorIntake, rechazados };
      });
    },

    ejecutar(c) {
      return enSerie(() => (c.tipo === 'subir_version' ? pasoSubirVersion(c) : aplicar(c)));
    },

    subirDocumento(p) {
      return enSerie(async (): Promise<ResultadoSubirDocumento> => {
        if (p.contenido.length === 0) return { clase: 'error', error: 'contenido_vacio' };
        const { sha256, bytes } = huellaDocumento(p.contenido);
        const c = { tipo: 'subir_version', requestId: p.requestId, pedidoId: p.pedidoId, por: p.por, sha256, bytes } as const;
        const d = decidir(pedidos.get(c.pedidoId), c, { ahora: ahora(), usuario });
        if (d.clase !== 'aplicado') return d;
        const s = await repo.subirVersion(p);
        if (s.clase === 'error') return { clase: 'error', error: s.error };
        const actual = pedidos.get(p.pedidoId);
        if (s.clase === 'sin_cambio' && actual !== undefined && versionesRegistradas.get(p.pedidoId)?.has(s.version.version)) {
          return { clase: 'sin_cambio', motivo: 'repetido', pedido: actual };
        }
        return pasoSubirVersion(c);
      });
    },

    async cola(ruta: Ruta) {
      return [...pedidos.values()].filter((p) => p.estado === ESTADO_DE[ruta] && p.responsable === null);
    },

    async ficha(id) {
      return armarFicha(id, pedidos.get(id), datosIntake.get(id));
    },

    async leerDesde(desde) {
      const n = desde === null ? 0 : numeroDeCursor('gestor', desde);
      if (n === undefined || n > hechos.length) return { clase: 'cursor_invalido' };
      const nuevos = hechos.slice(n);
      return { clase: 'ok', hechos: nuevos, cursor: nuevos.at(-1)?.id ?? desde };
    },

    documentos: {
      vigente: (id) => repo.vigente(id),
      historial: (id) => repo.historial(id),
      contenido: (id, n) => repo.contenido(id, n),
    },
  };
}
