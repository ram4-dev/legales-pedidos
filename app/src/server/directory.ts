import type { User } from '../contract/index.ts';
import { oneAtATime } from '../reader/index.ts';

// app's copy of the people and roles registry. The permissions API owns the registry: app reads it again
// before serving each request (outside the queue) and, in between, looks up the last copy it read.
export interface Directory {
  update(): Promise<void>;          // never rejects: if permissions does not answer, the previous copy stays
  list(): readonly User[];
  person(id: string): User | undefined;
}

export function fixedDirectory(people: readonly User[]): Directory {
  return { update: async () => undefined, list: () => people, person: (id) => people.find((p) => p.id === id) };
}

// read: the signed PEOPLE_PATH route (main.ts uses readPeople). Until one read succeeds, the list is empty and app denies everything.
export function remoteDirectory(read: () => Promise<readonly User[]>): Directory {
  let people: readonly User[] = [];
  return {
    update: oneAtATime(async () => {
      try { people = await read(); } catch { /* the previous copy stays */ }
    }),
    list: () => people,
    person: (id) => people.find((p) => p.id === id),
  };
}
