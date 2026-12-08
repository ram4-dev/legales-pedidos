import { TRACK_OF, isLegal, isStatusInTrack } from '../contract/index.ts';
import type { ManagerCommand, ManagerRequest, LegalPerson, Track, User } from '../contract/index.ts';

// Minimal stateless Dispatch: each request in a track with no assignee goes to the Legal person
// for that task with the fewest active requests (in a track or ready for delivery); on a tie, to the first in `users`.
// It is a starting point: the real dispatcher (availability, specialty, priority) replaces it.
// It uses the Manager's `take` command on behalf of the chosen person, so the assignment goes through the same rules.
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
    if (chosen === undefined) continue;   // nobody with that task: it stays unassigned
    load.set(chosen.id, (load.get(chosen.id) ?? 0) + 1);
    // One commandId per entry into the track: running Dispatch again does not assign twice.
    commands.push({ type: 'take', commandId: `dispatch:${p.id}:${p.status}`, requestId: p.id, by: chosen.id });
  }
  return commands;
}
