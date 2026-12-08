// La API de permisos en proceso, para los tests de app: sus reglas y su registro de personas, sin HTTP.
// Solo los tests importan de api-permisos; app/src nunca (lo verifica test/modulos/independencia.test.ts).
import { PERSONAS, personaPorId } from '../../api-permisos/src/personas.ts';
import type { Contexto } from '../src/contrato/index.ts';
import { directorioFijo } from '../src/servidor/directorio.ts';

export { camposVisibles, decidirVisibles, puedeAcceder, rolSobre, QUE_VE } from '../../api-permisos/src/reglas.ts';
export const USUARIOS = PERSONAS;
export const usuarioPorId = personaPorId;
export const contextoFicticio = (ahora: string): Contexto => ({ ahora, usuario: personaPorId });
export const DIRECTORIO = directorioFijo(PERSONAS);
