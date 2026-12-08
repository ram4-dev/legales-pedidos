import { camposVisibles, decidirVisibles, puedeAcceder } from './reglas.ts';
import { personaPorId } from './personas.ts';
import type { ConsultaAcceso, ConsultaCampos, ConsultaVisibles, RespuestaAcceso, RespuestaCampos, RespuestaVisibles, Usuario } from '../../contrato/src/index.ts';
import { AVISO_REGISTRO, avisarPorDefecto } from './consulta.ts';
import type { Dependencias } from './consulta.ts';

export const AVISO_CONSULTA = 'api-permisos: consulta interna fuera de contrato';
type DepsDecision = Pick<Dependencias, 'registro' | 'avisar'>;

// usuario null o desconocido -> undefined (decide como nadie y registra usuario null).
const resolver = (usuario: string | null): Usuario | undefined => (usuario === null ? undefined : personaPorId(usuario));

// Decide, registra UN listado y responde solo decisiones copiadas clave por clave. undefined = el 404 (falló el registro).
export async function decidirLote(c: ConsultaVisibles, deps: DepsDecision): Promise<RespuestaVisibles | undefined> {
  const u = resolver(c.usuario);
  const ds = decidirVisibles(u, c.fichas);
  try {
    await deps.registro.registrar({ usuario: u?.id ?? null, accion: 'listado', cantidad: ds.length });
  } catch {
    (deps.avisar ?? avisarPorDefecto)(AVISO_REGISTRO);
    return undefined;
  }
  return { clase: 'ok', visibles: ds.map(({ id, rol, campos }) => ({ id, rol, campos: [...campos] })) };
}

// Decide, registra un hecho de acceso con pedidoId = c.ficha.id. undefined = el 404 (falló el registro).
export async function decidirAcceso(c: ConsultaAcceso, deps: DepsDecision): Promise<RespuestaAcceso | undefined> {
  const u = resolver(c.usuario);
  const r = puedeAcceder(c.acceso, u, c.ficha);
  try {
    await deps.registro.registrar({ pedidoId: c.ficha.id, usuario: u?.id ?? null, accion: r === 'permitido' ? 'acceso_permitido' : 'acceso_denegado' });
  } catch {
    (deps.avisar ?? avisarPorDefecto)(AVISO_REGISTRO);
    return undefined;
  }
  return { clase: r };
}

// Qué ve el usuario de un pedido consultado por ID. Sin ficha o sin campos: acceso_denegado y []. Un hecho por consulta.
export async function decidirCampos(c: ConsultaCampos, deps: DepsDecision): Promise<RespuestaCampos | undefined> {
  const u = resolver(c.usuario);
  const campos = c.ficha === null ? [] : camposVisibles(u, c.ficha);
  try {
    await deps.registro.registrar({ pedidoId: c.pedidoId, usuario: u?.id ?? null, accion: campos.length > 0 ? 'acceso_permitido' : 'acceso_denegado' });
  } catch {
    (deps.avisar ?? avisarPorDefecto)(AVISO_REGISTRO);
    return undefined;
  }
  return { clase: 'ok', campos: [...campos] };
}
