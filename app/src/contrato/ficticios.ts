import type { Usuario, UsuarioId } from './usuarios.ts';
import type { EstadoPedido } from './vocabulario.ts';
import type { FichaEstado } from './permisos.ts';
import type { Hecho } from './hechos.ts';
import type { Contexto } from './gestor.ts';

export const USUARIOS: readonly Usuario[] = [
  { id: 'laura', email: 'laura.gomez@empresa.test', nombre: 'Laura Gómez', rol: 'solicitante', area: 'compras' },
  { id: 'ana', email: 'ana.torres@empresa.test', nombre: 'Ana Torres', rol: 'solicitante', area: 'compras' },
  { id: 'sofia', email: 'sofia.paz@empresa.test', nombre: 'Sofía Paz', rol: 'solicitante', area: 'compras' },
  { id: 'martin', email: 'martin.ruiz@empresa.test', nombre: 'Martín Ruiz', rol: 'solicitante', area: 'comercial' },
  { id: 'diego', email: 'diego.alvarez@empresa.test', nombre: 'Diego Álvarez', rol: 'solicitante', area: 'comercial' },
  { id: 'carla', email: 'carla.rios@empresa.test', nombre: 'Carla Ríos', rol: 'legales', tarea: 'plantilla' },
  { id: 'pablo', email: 'pablo.medina@empresa.test', nombre: 'Pablo Medina', rol: 'legales', tarea: 'plantilla' },
  { id: 'julia', email: 'julia.vega@empresa.test', nombre: 'Julia Vega', rol: 'legales', tarea: 'redaccion' },
  { id: 'tomas', email: 'tomas.leiva@empresa.test', nombre: 'Tomás Leiva', rol: 'legales', tarea: 'revision_especializada' },
  { id: 'beto', email: 'beto.sosa@empresa.test', nombre: 'Beto Sosa', rol: 'empleado', area: 'otra' },
  { id: 'irene', email: 'irene.blanco@empresa.test', nombre: 'Irene Blanco', rol: 'admin' },
];

export function usuarioPorId(id: UsuarioId): Usuario | undefined {
  return USUARIOS.find((u) => u.id === id);
}

export function contextoFicticio(ahora: string): Contexto {
  return { ahora, usuario: usuarioPorId };
}

export const FICHAS: Readonly<Record<EstadoPedido, FichaEstado>> = {
  recibido: { id: 'P-0001', estado: 'recibido', solicitantes: ['laura.gomez@empresa.test'], responsable: null, falta: [] },
  incompleto: { id: 'P-0002', estado: 'incompleto', solicitantes: ['martin.ruiz@empresa.test'], responsable: null, falta: ['contraparte'] },
  en_triage: { id: 'P-0003', estado: 'en_triage', solicitantes: ['ana.torres@empresa.test'], responsable: null, falta: [] },
  en_plantilla: {
    id: 'P-0004', estado: 'en_plantilla', solicitantes: ['laura.gomez@empresa.test', 'sofia.paz@empresa.test'], responsable: 'carla', falta: [],
  },
  en_redaccion: { id: 'P-0005', estado: 'en_redaccion', solicitantes: ['diego.alvarez@empresa.test'], responsable: 'julia', falta: [] },
  en_revision_especializada: {
    id: 'P-0006', estado: 'en_revision_especializada', solicitantes: ['sofia.paz@empresa.test'], responsable: null, falta: [],   // escalado por carla, en cola
  },
  listo_para_entrega: { id: 'P-0007', estado: 'listo_para_entrega', solicitantes: ['martin.ruiz@empresa.test'], responsable: 'tomas', falta: [] },
  completado: { id: 'P-0008', estado: 'completado', solicitantes: ['ana.torres@empresa.test'], responsable: 'pablo', falta: [] },
};

// La vida de P-0004 (nda de laura), por origen y en orden de cursor.
export const HECHOS_EJEMPLO: readonly Hecho[] = [
  { id: 'intake:1', origen: 'intake', en: '2026-12-01T09:00:00.000Z', pedidoId: 'P-0004', accion: 'pedido_creado', canal: 'correo', tipo: 'nda', solicitante: 'laura.gomez@empresa.test' },
  { id: 'intake:2', origen: 'intake', en: '2026-12-01T09:01:00.000Z', pedidoId: 'P-0004', accion: 'pedido_incompleto', faltan: ['contraparte'] },
  { id: 'intake:3', origen: 'intake', en: '2026-12-01T09:02:00.000Z', pedidoId: 'P-0004', accion: 'solicitante_agregado', solicitante: 'sofia.paz@empresa.test', motivo: 'hilo', confianza: 1 },
  { id: 'intake:4', origen: 'intake', en: '2026-12-01T09:03:00.000Z', pedidoId: 'P-0004', accion: 'datos_completados', motivo: 'hilo', completados: ['contraparte'] },
  { id: 'intake:5', origen: 'intake', en: '2026-12-01T09:04:00.000Z', pedidoId: 'P-0004', accion: 'derivado_a_triage', tipo: 'nda' },
  {
    id: 'gestor:1', origen: 'gestor', en: '2026-12-01T09:05:00.000Z', pedidoId: 'P-0004', requestId: 'intake:5',
    actor: { clase: 'modulo', modulo: 'gestor' }, de: null, a: 'en_triage', accion: 'ingresado', tipo: 'nda',
  },
  {
    id: 'gestor:2', origen: 'gestor', en: '2026-12-01T09:06:00.000Z', pedidoId: 'P-0004', requestId: 'triage-0004',
    actor: { clase: 'modulo', modulo: 'triage' }, de: 'en_triage', a: 'en_plantilla', accion: 'ruta_asignada', ruta: 'plantilla',
  },
  {
    id: 'gestor:3', origen: 'gestor', en: '2026-12-01T09:07:00.000Z', pedidoId: 'P-0004', requestId: 'tomar-0004',
    actor: { clase: 'usuario', id: 'carla' }, de: 'en_plantilla', a: 'en_plantilla', accion: 'tomado',
  },
  {
    id: 'gestor:4', origen: 'gestor', en: '2026-12-01T09:08:00.000Z', pedidoId: 'P-0004', requestId: 'version-0004',
    actor: { clase: 'usuario', id: 'carla' }, de: 'en_plantilla', a: 'en_plantilla', accion: 'version_subida',
  },
  { id: 'permisos:1', origen: 'permisos', en: '2026-12-01T09:09:00.000Z', pedidoId: 'P-0004', usuario: 'laura', accion: 'acceso_permitido' },
  { id: 'permisos:2', origen: 'permisos', en: '2026-12-01T09:10:00.000Z', pedidoId: 'P-0004', usuario: 'beto', accion: 'acceso_denegado' },
];
