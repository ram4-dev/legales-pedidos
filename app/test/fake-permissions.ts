// The permissions API in process, for the app tests: its rules and its people registry, without HTTP.
// Only the tests import from permissions-api; app/src never does (checked by test/modules/independence.test.ts).
import { PEOPLE, personById } from '../../permissions-api/src/people.ts';
import type { Context } from '../src/contract/index.ts';
import { fixedDirectory } from '../src/server/directory.ts';

export { visibleFields, decideVisible, canAccess, roleOn, WHAT_SEES } from '../../permissions-api/src/rules.ts';
export const USERS = PEOPLE;
export const userById = personById;
export const fictitiousContext = (now: string): Context => ({ now, user: personById });
export const DIRECTORY = fixedDirectory(PEOPLE);
