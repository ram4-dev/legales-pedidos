import type { CampoContenido, DetallePedido, EstadoIntake, Faltante, FichaEstado, PedidoGestor, RepositorioDocumentos, TipoPedido } from '../contrato/index.ts';

// MOCK. Según el diseño, el Gestor es la fuente única de verdad del pedido: él responde «¿cómo está P-0004?»,
// con su estado, sus datos y sus adjuntos. Hoy los datos (campos, solicitantes, adjuntos, mensajes) y los
// pedidos incompletos todavía no llegan al Gestor: este mock los toma del pedido que armó el Intake y les suma
// el estado del Gestor. Cuando el Gestor los guarde él mismo, se reemplaza este archivo y quien consulta no cambia.

export interface PedidoRegistrado {
  readonly id: string;
  readonly tipo: TipoPedido;
  readonly ficha: FichaEstado;
  readonly derivado: boolean;                   // false: incompleto, todavía no llegó al Gestor
  readonly ultimoMensaje: string | undefined;   // idOrigen del último mensaje del pedido
}

export interface ConsultaPedidos {
  pedido(id: string): Promise<PedidoRegistrado | undefined>;
  pedidos(): Promise<readonly PedidoRegistrado[]>;            // en orden de creación
  detalle(id: string): Promise<DetallePedido | undefined>;    // contenido y adjuntos: solo para quien permisos autorice
  adjunto(id: string, indice: number): Promise<Adjunto | undefined>;   // por posición: la misma que detalle().adjuntos
}

export interface Adjunto { readonly nombre: string; readonly tipoMime: string; readonly sha256: string; readonly bytes: number }

// Lo mínimo que el mock lee del pedido que armó el Intake. Se declara acá, sin importar del Intake: el Gestor
// solo depende del contrato. El Store del Intake lo cumple tal cual.
interface PedidoIntake {
  readonly id: string;
  readonly tipo: TipoPedido;
  readonly solicitantes: readonly string[];
  readonly estado: EstadoIntake;
  readonly campos: Readonly<Partial<Record<CampoContenido, string>>>;
  readonly faltantes: readonly Faltante[];
  readonly mensajes: readonly string[];
  readonly adjuntos: readonly Adjunto[];
}
export interface PedidosDelIntake { leerResultado(): { readonly pedidos: readonly PedidoIntake[] } }

function ficha(i: PedidoIntake, g: PedidoGestor | undefined): FichaEstado {
  if (g === undefined) return { id: i.id, estado: i.estado, responsable: null, falta: i.faltantes, solicitantes: i.solicitantes };
  return { id: i.id, estado: g.estado, responsable: 'responsable' in g ? g.responsable : null, falta: g.falta, solicitantes: i.solicitantes };
}

export function crearConsultaMock(
  intake: PedidosDelIntake,
  gestor: { pedido(id: string): Promise<PedidoGestor | undefined> },
  repo: Pick<RepositorioDocumentos, 'historial'>,
): ConsultaPedidos {
  const delIntake = (id: string): PedidoIntake | undefined => intake.leerResultado().pedidos.find((p) => p.id === id);
  const registrado = async (i: PedidoIntake): Promise<PedidoRegistrado> => {
    const g = await gestor.pedido(i.id);
    return { id: i.id, tipo: i.tipo, ficha: ficha(i, g), derivado: g !== undefined, ultimoMensaje: i.mensajes.at(-1) };
  };
  return {
    pedido: async (id) => { const i = delIntake(id); return i === undefined ? undefined : registrado(i); },
    pedidos: async () => {
      const r: PedidoRegistrado[] = [];
      for (const i of intake.leerResultado().pedidos) r.push(await registrado(i));
      return r;
    },
    detalle: async (id) => {
      const i = delIntake(id);
      if (i === undefined) return undefined;
      return {
        contenido: { campos: { ...i.campos }, versiones: await repo.historial(id) },
        adjuntos: i.adjuntos.map(({ nombre, tipoMime, bytes }) => ({ nombre, tipoMime, bytes })),
      };
    },
    adjunto: async (id, indice) => delIntake(id)?.adjuntos[indice],
  };
}
