import type {
  AdjuntoVisible, CampoContenido, CampoVisible, ContenidoPedido, DecisorPermisos, DetallePedido, FichaEstado, LecturaContenido, LecturaEstado, UsuarioId,
} from '../contrato/index.ts';

// GET /pedidos/{id}/estado y GET /pedidos/{id}: app lee la ficha del Gestor y le pregunta a la API de permisos qué
// campos ve este usuario. Permisos decide y deja el hecho de acceso; app arma la respuesta solo con esos campos.
export type EstadoVisible = { readonly id: string } & Partial<Pick<FichaEstado, 'estado' | 'responsable' | 'falta'>>;
export type PedidoVisible = EstadoVisible & { readonly contenido?: ContenidoPedido; readonly adjuntos?: readonly AdjuntoVisible[] };
export interface DepsConsulta {
  readonly lectura: LecturaEstado;
  readonly contenido: LecturaContenido;
  readonly decisor: Pick<DecisorPermisos, 'campos'>;
}

const CAMPOS_CONTENIDO: readonly CampoContenido[] = ['contraparte', 'proposito', 'objeto_servicio', 'plazo'];
const VACIO: DetallePedido = { contenido: { campos: {}, versiones: [] }, adjuntos: [] };

// Siempre le pregunta a permisos, también si el pedido no existe: así queda el hecho y la respuesta tarda lo mismo.
async function autorizar(id: string, usuario: UsuarioId | null, d: DepsConsulta): Promise<{ ficha: FichaEstado; campos: readonly CampoVisible[] } | undefined> {
  const ficha = await d.lectura.ficha(id);
  const campos = await d.decisor.campos(usuario, id, ficha);
  return ficha === undefined || campos.length === 0 ? undefined : { ficha, campos };
}

function base(f: FichaEstado, campos: readonly CampoVisible[]): EstadoVisible {
  return {
    id: f.id,
    ...(campos.includes('estado') ? { estado: f.estado } : {}),
    ...(campos.includes('responsable') ? { responsable: f.responsable } : {}),
    ...(campos.includes('falta') ? { falta: f.falta } : {}),
  };
}

// undefined = el 404 único: no existe, no lo puede ver o permisos no contestó.
export async function consultarEstado(id: string, usuario: UsuarioId | null, d: DepsConsulta): Promise<EstadoVisible | undefined> {
  const a = await autorizar(id, usuario, d);
  return a === undefined ? undefined : base(a.ficha, a.campos);
}

// El contenido y los adjuntos se leen solo si permisos los dejó ver (hoy, solo al responsable).
export async function consultarPedido(id: string, usuario: UsuarioId | null, d: DepsConsulta): Promise<PedidoVisible | undefined> {
  const a = await autorizar(id, usuario, d);
  if (a === undefined) return undefined;
  const conContenido = a.campos.includes('contenido');
  const conAdjuntos = a.campos.includes('adjuntos');
  if (!conContenido && !conAdjuntos) return base(a.ficha, a.campos);
  const detalle = (await d.contenido.detalle(id)) ?? VACIO;
  // Clave por clave: nada fuera de estas claves sale, aunque la fuente traiga más.
  const campos: Partial<Record<CampoContenido, string>> = {};
  for (const k of CAMPOS_CONTENIDO) {
    const v = detalle.contenido.campos[k];
    if (typeof v === 'string') campos[k] = v;
  }
  return {
    ...base(a.ficha, a.campos),
    ...(conContenido ? {
      contenido: {
        campos,
        versiones: detalle.contenido.versiones.map((v) => ({
          pedidoId: v.pedidoId, version: v.version, sha256: v.sha256, bytes: v.bytes, subidoPor: v.subidoPor, en: v.en, link: v.link,
        })),
      },
    } : {}),
    ...(conAdjuntos ? { adjuntos: detalle.adjuntos.map((x) => ({ nombre: x.nombre, tipoMime: x.tipoMime, bytes: x.bytes })) } : {}),
  };
}
