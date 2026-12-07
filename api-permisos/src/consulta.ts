import { camposVisibles, usuarioPorId } from '../../app/src/contrato/index.ts';
import type { AdjuntoVisible, CampoContenido, CampoVisible, ContenidoPedido, DetallePedido, FichaEstado, FuenteHechos, HechoPermisos, LecturaContenido, LecturaEstado } from '../../app/src/contrato/index.ts';
import type { RegistroAccesos } from './registro.ts';

export type EstadoVisible = { readonly id: string } & Partial<Pick<FichaEstado, 'estado' | 'responsable' | 'falta'>>;
export type Respuesta = { readonly clase: 'ok'; readonly cuerpo: EstadoVisible } | { readonly clase: 'no_encontrado' };
export interface Dependencias {
  readonly lectura: LecturaEstado;
  readonly registro: Pick<RegistroAccesos, 'registrar'>;
  readonly contenido?: LecturaContenido;   // sin él, el responsable recibe contenido y adjuntos vacíos
  readonly avisar?: (linea: string) => void;   // por defecto, una línea en stderr. Solo recibe textos fijos
  readonly interno?: { readonly secreto: string; readonly hechos: FuenteHechos<HechoPermisos> };   // sin él, /interno/* da 404
}
export const AVISO_LECTURA = 'api-permisos: falló la lectura de estado';
export const AVISO_REGISTRO = 'api-permisos: falló el registro de auditoría';
export const avisarPorDefecto = (linea: string): void => { process.stderr.write(`${linea}\n`); };

export type PedidoVisible = EstadoVisible & { readonly contenido?: ContenidoPedido; readonly adjuntos?: readonly AdjuntoVisible[] };
export type RespuestaPedido = { readonly clase: 'ok'; readonly cuerpo: PedidoVisible } | { readonly clase: 'no_encontrado' };
export const AVISO_CONTENIDO = 'api-permisos: falló la lectura de contenido';

const CAMPOS_CONTENIDO: readonly CampoContenido[] = ['contraparte', 'proposito', 'objeto_servicio', 'plazo'];
const VACIO: DetallePedido = { contenido: { campos: {}, versiones: [] }, adjuntos: [] };

// Resuelve usuario y ficha, decide con camposVisibles y deja un solo hecho. undefined = 404.
async function autorizar(
  pedidoId: string, xUser: string | undefined, deps: Dependencias,
): Promise<{ ficha: FichaEstado; campos: readonly CampoVisible[] } | undefined> {
  const avisar = deps.avisar ?? avisarPorDefecto;
  const u = xUser === undefined ? undefined : usuarioPorId(xUser);

  let f: FichaEstado | undefined;
  try {
    f = await deps.lectura.ficha(pedidoId);
  } catch {
    f = undefined;
    avisar(AVISO_LECTURA);
  }

  const campos = camposVisibles(u, f);
  const accion = f !== undefined && campos.length > 0 ? 'acceso_permitido' : 'acceso_denegado';
  try {
    await deps.registro.registrar({ pedidoId, usuario: u?.id ?? null, accion });
  } catch {
    avisar(AVISO_REGISTRO);
    return undefined;
  }

  if (f === undefined || accion === 'acceso_denegado') return undefined;
  return { ficha: f, campos };
}

function base(f: FichaEstado, campos: readonly CampoVisible[]): EstadoVisible {
  return {
    id: f.id,
    ...(campos.includes('estado') ? { estado: f.estado } : {}),
    ...(campos.includes('responsable') ? { responsable: f.responsable } : {}),
    ...(campos.includes('falta') ? { falta: f.falta } : {}),
  };
}

export async function consultarEstado(pedidoId: string, xUser: string | undefined, deps: Dependencias): Promise<Respuesta> {
  const a = await autorizar(pedidoId, xUser, deps);
  if (a === undefined) return { clase: 'no_encontrado' };
  return { clase: 'ok', cuerpo: base(a.ficha, a.campos) };
}

export async function consultarPedido(pedidoId: string, xUser: string | undefined, deps: Dependencias): Promise<RespuestaPedido> {
  const a = await autorizar(pedidoId, xUser, deps);
  if (a === undefined) return { clase: 'no_encontrado' };
  const { ficha, campos } = a;
  const cuerpoBase = base(ficha, campos);
  const conContenido = campos.includes('contenido');
  const conAdjuntos = campos.includes('adjuntos');
  if (!conContenido && !conAdjuntos) return { clase: 'ok', cuerpo: cuerpoBase };

  let detalle: DetallePedido;
  try {
    detalle = deps.contenido === undefined ? VACIO : (await deps.contenido.detalle(pedidoId)) ?? VACIO;
  } catch {
    (deps.avisar ?? avisarPorDefecto)(AVISO_CONTENIDO);
    return { clase: 'no_encontrado' };
  }

  // Se copia clave por clave: nada de lo que traiga la fuente fuera de estas claves sale.
  const camposCopiados: Partial<Record<CampoContenido, string>> = {};
  for (const k of CAMPOS_CONTENIDO) {
    const v = detalle.contenido.campos[k];
    if (typeof v === 'string') camposCopiados[k] = v;
  }
  return {
    clase: 'ok',
    cuerpo: {
      ...cuerpoBase,
      ...(conContenido ? {
        contenido: {
          campos: camposCopiados,
          versiones: detalle.contenido.versiones.map((v) => ({
            pedidoId: v.pedidoId, version: v.version, sha256: v.sha256, bytes: v.bytes, subidoPor: v.subidoPor, en: v.en, link: v.link,
          })),
        },
      } : {}),
      ...(conAdjuntos ? { adjuntos: detalle.adjuntos.map((x) => ({ nombre: x.nombre, tipoMime: x.tipoMime, bytes: x.bytes })) } : {}),
    },
  };
}
