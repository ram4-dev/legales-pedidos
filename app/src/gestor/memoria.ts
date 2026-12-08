import { createHash } from 'node:crypto';
import { ESTADO_DE, cursor, decidir, linkInterno, numeroDeCursor } from '../contrato/index.ts';
import type {
  ComandoGestor, Decision, Gestor, HechoGestor, LecturaHechos, PedidoGestor, RepositorioDocumentos, ResultadoSubida,
  Ruta, Usuario, UsuarioId, VersionDocumento,
} from '../contrato/index.ts';

export interface GestorEnMemoria extends Gestor {
  pedido(id: string): Promise<PedidoGestor | undefined>;
  pedidos(): Promise<readonly PedidoGestor[]>;            // en orden de ingreso
}
// usuario: busca en la copia del registro de personas de la API de permisos (quién es de Legales y con qué tarea).
export interface OpcionesGestor { readonly ahora?: () => string; readonly usuario: (id: UsuarioId) => Usuario | undefined }

const ahoraReal = (): string => new Date().toISOString();

export function crearGestorEnMemoria(o: OpcionesGestor): GestorEnMemoria {
  const ahora = o.ahora ?? ahoraReal;
  const usuario = o.usuario;
  const pedidos = new Map<string, PedidoGestor>();
  const hechos: HechoGestor[] = [];
  return {
    async ejecutar(c: ComandoGestor): Promise<Decision> {
      const d = decidir(pedidos.get(c.pedidoId), c, { ahora: ahora(), usuario });
      if (d.clase === 'aplicado') {
        pedidos.set(d.pedido.id, d.pedido);
        hechos.push(Object.freeze({ id: cursor('gestor', hechos.length + 1), ...d.hecho }));
      }
      return d;
    },
    async cola(ruta: Ruta): Promise<readonly PedidoGestor[]> {
      return [...pedidos.values()].filter((p) => p.estado === ESTADO_DE[ruta] && 'responsable' in p && p.responsable === null);
    },
    async leerDesde(desde): Promise<LecturaHechos<HechoGestor>> {
      const n = desde === null ? 0 : numeroDeCursor('gestor', desde);
      if (n === undefined || n > hechos.length) return { clase: 'cursor_invalido' };
      const nuevos = hechos.slice(n);
      return { clase: 'ok', hechos: nuevos, cursor: nuevos.at(-1)?.id ?? desde };
    },
    async pedido(id) { return pedidos.get(id); },
    async pedidos() { return [...pedidos.values()]; },
  };
}

export function crearRepositorioEnMemoria(o: { readonly ahora?: () => string } = {}): RepositorioDocumentos {
  const ahora = o.ahora ?? ahoraReal;
  const versiones = new Map<string, VersionDocumento[]>();
  const bytes = new Map<string, Uint8Array>();
  // Clave pedidoId + requestId: el requestId se revisa por pedido, igual que en el Gestor.
  const usados = new Map<string, { readonly sha256: string; readonly version: VersionDocumento }>();
  const claveDe = (pedidoId: string, requestId: string): string => JSON.stringify([pedidoId, requestId]);
  return {
    async subirVersion({ requestId, pedidoId, por, contenido }): Promise<ResultadoSubida> {
      if (contenido.length === 0) return { clase: 'error', error: 'contenido_vacio' };
      const sha256 = createHash('sha256').update(contenido).digest('hex');
      const previo = usados.get(claveDe(pedidoId, requestId));
      if (previo !== undefined) {
        return previo.sha256 === sha256
          ? { clase: 'sin_cambio', motivo: 'repetido', version: previo.version }
          : { clase: 'error', error: 'request_id_reusado' };
      }
      const lista = versiones.get(pedidoId) ?? [];
      const n = lista.length + 1;
      const version: VersionDocumento = {
        pedidoId, version: n, sha256, bytes: contenido.length, subidoPor: por, en: ahora(), link: linkInterno(pedidoId, n),
      };
      versiones.set(pedidoId, [...lista, version]);
      bytes.set(`${pedidoId}/${n}`, Uint8Array.from(contenido));
      usados.set(claveDe(pedidoId, requestId), { sha256, version });
      return { clase: 'subida', version };
    },
    async vigente(pedidoId) { return versiones.get(pedidoId)?.at(-1); },
    async historial(pedidoId) { return [...(versiones.get(pedidoId) ?? [])]; },
    async contenido(pedidoId, version) {
      const b = bytes.get(`${pedidoId}/${version}`);
      return b === undefined ? undefined : Uint8Array.from(b);
    },
  };
}
