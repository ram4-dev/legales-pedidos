import type { CampoVisible, DecisionVisible, FichaEstado, Acceso, ResultadoAcceso, RolSobrePedido, Usuario } from '../../contrato/src/index.ts';

// Las reglas de permisos. Viven solo acá: app no tiene este código, le pregunta a esta API.
export const QUE_VE: Readonly<Record<RolSobrePedido, readonly CampoVisible[]>> = {
  solicitante: ['estado', 'responsable', 'falta'],
  otro_empleado: [],
  legales_responsable: ['estado', 'responsable', 'falta', 'contenido', 'adjuntos'],
  legales_otro: ['estado', 'responsable', 'falta'],
};

// 0) admin -> otro_empleado, para todo pedido (aunque su email figure entre los solicitantes)
// 1) legales y f.responsable === u.id -> legales_responsable (solo el responsable actual)
// 2) legales -> legales_otro
// 3) f.solicitantes incluye u.email (comparando en minúsculas), cualquier rol -> solicitante
// 4) si no -> otro_empleado
export function rolSobre(u: Usuario, f: FichaEstado): RolSobrePedido {
  if (u.rol === 'admin') return 'otro_empleado';
  if (u.rol === 'legales') return f.responsable === u.id ? 'legales_responsable' : 'legales_otro';
  const email = u.email.toLowerCase();
  if (f.solicitantes.some((s) => s.toLowerCase() === email)) return 'solicitante';
  return 'otro_empleado';
}

// u o f undefined -> [] (404 indistinguible, niega por defecto). Si no, QUE_VE[rolSobre(u, f)].
export function camposVisibles(u: Usuario | undefined, f: FichaEstado | undefined): readonly CampoVisible[] {
  if (u === undefined || f === undefined) return [];
  return QUE_VE[rolSobre(u, f)];
}

// Una decisión por ficha con campos visibles, en el orden recibido. u undefined -> [].
export function decidirVisibles(u: Usuario | undefined, fichas: readonly FichaEstado[]): readonly DecisionVisible[] {
  if (u === undefined) return [];
  const r: DecisionVisible[] = [];
  for (const f of fichas) {
    const rol = rolSobre(u, f);
    const campos = QUE_VE[rol];
    if (campos.length > 0) r.push({ id: f.id, rol, campos: [...campos] });
  }
  return r;
}

// adjunto: camposVisibles(u, f) incluye 'adjuntos' (solo el responsable actual).
// entrega: u es solicitante de f y f.estado === 'completado'. El admin ya es otro_empleado en rolSobre.
// u undefined -> 'denegado'.
export function puedeAcceder(a: Acceso, u: Usuario | undefined, f: FichaEstado): ResultadoAcceso {
  if (u === undefined) return 'denegado';
  const si = a === 'adjunto' ? camposVisibles(u, f).includes('adjuntos') : rolSobre(u, f) === 'solicitante' && f.estado === 'completado';
  return si ? 'permitido' : 'denegado';
}
