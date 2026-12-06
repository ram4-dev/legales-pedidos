import { camposVisibles, usuarioPorId } from '../../app/src/contrato/index.ts';
import type { FichaEstado, LecturaEstado } from '../../app/src/contrato/index.ts';
import type { RegistroAccesos } from './registro.ts';

export type EstadoVisible = { readonly id: string } & Partial<Pick<FichaEstado, 'estado' | 'responsable' | 'falta'>>;
export type Respuesta = { readonly clase: 'ok'; readonly cuerpo: EstadoVisible } | { readonly clase: 'no_encontrado' };
export interface Dependencias {
  readonly lectura: LecturaEstado;
  readonly registro: Pick<RegistroAccesos, 'registrar'>;
  readonly avisar?: (linea: string) => void;   // por defecto, una línea en stderr. Solo recibe textos fijos
}
export const AVISO_LECTURA = 'api-permisos: falló la lectura de estado';
export const AVISO_REGISTRO = 'api-permisos: falló el registro de auditoría';
export const avisarPorDefecto = (linea: string): void => { process.stderr.write(`${linea}\n`); };

export async function consultarEstado(pedidoId: string, xUser: string | undefined, deps: Dependencias): Promise<Respuesta> {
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
    return { clase: 'no_encontrado' };
  }

  if (f === undefined || accion === 'acceso_denegado') return { clase: 'no_encontrado' };
  return {
    clase: 'ok',
    cuerpo: {
      id: f.id,
      ...(campos.includes('estado') ? { estado: f.estado } : {}),
      ...(campos.includes('responsable') ? { responsable: f.responsable } : {}),
      ...(campos.includes('falta') ? { falta: f.falta } : {}),
    },
  };
}
