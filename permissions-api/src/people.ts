import type { User, UserId } from '../../contract/src/index.ts';

// The registry of people and roles. Assumption: the company has no LDAP or role directory, so this API owns it.
// Today it is a fixed mock list; adding and removing people from the front is still missing.
export const PEOPLE: readonly User[] = [
  { id: 'laura', email: 'laura.gomez@empresa.test', name: 'Laura Gómez', role: 'requester', area: 'purchasing' },
  { id: 'ana', email: 'ana.torres@empresa.test', name: 'Ana Torres', role: 'requester', area: 'purchasing' },
  { id: 'sofia', email: 'sofia.paz@empresa.test', name: 'Sofía Paz', role: 'requester', area: 'purchasing' },
  { id: 'martin', email: 'martin.ruiz@empresa.test', name: 'Martín Ruiz', role: 'requester', area: 'sales' },
  { id: 'diego', email: 'diego.alvarez@empresa.test', name: 'Diego Álvarez', role: 'requester', area: 'sales' },
  { id: 'carla', email: 'carla.rios@empresa.test', name: 'Carla Ríos', role: 'legal', task: 'template' },
  { id: 'pablo', email: 'pablo.medina@empresa.test', name: 'Pablo Medina', role: 'legal', task: 'template' },
  { id: 'julia', email: 'julia.vega@empresa.test', name: 'Julia Vega', role: 'legal', task: 'drafting' },
  { id: 'tomas', email: 'tomas.leiva@empresa.test', name: 'Tomás Leiva', role: 'legal', task: 'specialized_review' },
  { id: 'beto', email: 'beto.sosa@empresa.test', name: 'Beto Sosa', role: 'employee', area: 'other' },
  { id: 'irene', email: 'irene.blanco@empresa.test', name: 'Irene Blanco', role: 'admin' },
];

export function personById(id: UserId): User | undefined {
  return PEOPLE.find((u) => u.id === id);
}
