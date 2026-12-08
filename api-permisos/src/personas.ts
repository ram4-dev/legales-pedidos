import type { Usuario, UsuarioId } from '../../contrato/src/index.ts';

// El registro de personas y roles. Supuesto: la empresa no tiene LDAP ni directorio de roles, así que lo maneja esta API.
// Hoy es una lista fija del mock; falta el alta y la baja desde el front.
export const PERSONAS: readonly Usuario[] = [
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

export function personaPorId(id: UsuarioId): Usuario | undefined {
  return PERSONAS.find((u) => u.id === id);
}
