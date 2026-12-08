import { TRACK_OF, isLegal, isStatusInTrack } from '../contract/index.ts';
import type { ManagerCommand, ManagerRequest, LegalPerson, Track, User } from '../contract/index.ts';

// Despacho mínimo, sin estado: cada pedido que está en una ruta sin responsable se asigna a la persona de Legales
// de esa tarea con menos pedidos activos (en ruta o listos para entregar); si empatan, a la primera de `usuarios`.
// Es un punto de partida: el dispatcher real (disponibilidad, especialidad, prioridad) lo reemplaza.
// Usa el comando `tomar` del Gestor en nombre de la persona elegida, así la asignación pasa por las mismas reglas.
export function dispatchCommands(requests: readonly ManagerRequest[], users: readonly User[]): readonly ManagerCommand[] {
  const people = users.filter((u): u is LegalPerson => isLegal(u));
  const load = new Map<string, number>(people.map((p) => [p.id, 0]));
  for (const p of requests) {
    if ('assignee' in p && p.assignee !== null && p.status !== 'completed') load.set(p.assignee, (load.get(p.assignee) ?? 0) + 1);
  }
  const commands: ManagerCommand[] = [];
  for (const p of requests) {
    if (!isStatusInTrack(p.status) || !('assignee' in p) || p.assignee !== null) continue;
    const track: Track = TRACK_OF[p.status];
    let chosen: LegalPerson | undefined;
    for (const person of people) {
      if (person.task !== track) continue;
      if (chosen === undefined || (load.get(person.id) ?? 0) < (load.get(chosen.id) ?? 0)) chosen = person;
    }
    if (chosen === undefined) continue;   // nadie con esa tarea: queda sin responsable
    load.set(chosen.id, (load.get(chosen.id) ?? 0) + 1);
    // Un requestId por entrada a la ruta: repetir el despacho no asigna dos veces.
    commands.push({ type: 'take', commandId: `dispatch:${p.id}:${p.status}`, requestId: p.id, by: chosen.id });
  }
  return commands;
}
