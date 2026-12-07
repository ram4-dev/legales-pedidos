import type { CampoContenido, DetallePedido, EstadoIntake, Faltante, FichaEstado, PedidoGestor, RepositorioDocumentos, TipoPedido } from '../contrato/index.ts';

// MOCK. Según el diseño, el Gestor es la fuente única de verdad del pedido: él responde «¿cómo está P-0004?»,
// con su estado, sus datos y sus adjuntos, desde que el pedido se crea (también mientras está incompleto).
// El Intake le entrega cada pedido que crea o cambia (`recibir`), y el Gestor guarda una copia: nadie le
// pregunta al Intake. Este registro en memoria es el mock de esa parte del Gestor; el estado de trabajo
// (ruta, responsable, qué falta una vez derivado) sigue en el Gestor de memoria.ts y se suma acá.

export interface Adjunto { readonly nombre: string; readonly tipoMime: string; readonly sha256: string; readonly bytes: number }

// Lo que el Intake entrega de un pedido. Se declara acá, sin importar del Intake: el Gestor solo depende del contrato.
export interface DatosPedido {
  readonly id: string;
  readonly tipo: TipoPedido;
  readonly solicitantes: readonly string[];
  readonly estado: EstadoIntake;
  readonly campos: Readonly<Partial<Record<CampoContenido, string>>>;
  readonly faltantes: readonly Faltante[];
  readonly mensajes: readonly string[];         // idOrigen, en orden de llegada
  readonly adjuntos: readonly Adjunto[];
}

export interface PedidoRegistrado {
  readonly id: string;
  readonly tipo: TipoPedido;
  readonly ficha: FichaEstado;
  readonly derivado: boolean;                   // false: incompleto, todavía no pasó por Triage
  readonly ultimoMensaje: string | undefined;   // idOrigen del último mensaje del pedido
}

export interface ConsultaPedidos {
  pedido(id: string): Promise<PedidoRegistrado | undefined>;
  pedidos(): Promise<readonly PedidoRegistrado[]>;            // en orden de creación
  detalle(id: string): Promise<DetallePedido | undefined>;    // contenido y adjuntos: solo para quien permisos autorice
  adjunto(id: string, indice: number): Promise<Adjunto | undefined>;   // por posición: la misma que detalle().adjuntos
}

export interface RegistroPedidos extends ConsultaPedidos {
  recibir(d: DatosPedido): void;   // crea o reemplaza la copia; el orden es el de la primera entrega
}

function ficha(d: DatosPedido, g: PedidoGestor | undefined): FichaEstado {
  if (g === undefined) return { id: d.id, estado: d.estado, responsable: null, falta: [...d.faltantes], solicitantes: [...d.solicitantes] };
  return { id: d.id, estado: g.estado, responsable: 'responsable' in g ? g.responsable : null, falta: g.falta, solicitantes: [...d.solicitantes] };
}

export function crearRegistroMock(
  gestor: { pedido(id: string): Promise<PedidoGestor | undefined> },
  repo: Pick<RepositorioDocumentos, 'historial'>,
): RegistroPedidos {
  const datos = new Map<string, DatosPedido>();
  const registrado = async (d: DatosPedido): Promise<PedidoRegistrado> => {
    const g = await gestor.pedido(d.id);
    return { id: d.id, tipo: d.tipo, ficha: ficha(d, g), derivado: g !== undefined, ultimoMensaje: d.mensajes.at(-1) };
  };
  return {
    recibir: (d) => { datos.set(d.id, structuredClone(d)); },
    pedido: async (id) => { const d = datos.get(id); return d === undefined ? undefined : registrado(d); },
    pedidos: async () => {
      const r: PedidoRegistrado[] = [];
      for (const d of datos.values()) r.push(await registrado(d));
      return r;
    },
    detalle: async (id) => {
      const d = datos.get(id);
      if (d === undefined) return undefined;
      return {
        contenido: { campos: { ...d.campos }, versiones: await repo.historial(id) },
        adjuntos: d.adjuntos.map(({ nombre, tipoMime, bytes }) => ({ nombre, tipoMime, bytes })),
      };
    },
    adjunto: async (id, indice) => { const a = datos.get(id)?.adjuntos[indice]; return a === undefined ? undefined : { ...a }; },
  };
}
