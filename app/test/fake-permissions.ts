// La API de permisos en proceso, para los tests de app: sus reglas y su registro de personas, sin HTTP.
// Solo los tests importan de api-permisos; app/src nunca (lo verifica test/modulos/independencia.test.ts).
import { PEOPLE, personById } from '../../permissions-api/src/people.ts';
import type { Context } from '../src/contract/index.ts';
import { fixedDirectory } from '../src/server/directory.ts';

export { visibleFields, decideVisible, canAccess, roleOn, WHAT_SEES } from '../../permissions-api/src/rules.ts';
export const USERS = PEOPLE;
export const userById = personById;
export const fictitiousContext = (now: string): Context => ({ now, user: personById });
export const DIRECTORY = fixedDirectory(PEOPLE);
