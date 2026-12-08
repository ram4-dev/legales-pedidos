import type { FuenteHechos, HechoPermisos } from '../../app/src/contrato/index.ts';
import type { RegistroAccesos } from './registro.ts';

export interface Dependencias {
  readonly registro: Pick<RegistroAccesos, 'registrar'>;
  readonly avisar?: (linea: string) => void;   // por defecto, una línea en stderr. Solo recibe textos fijos
  readonly interno?: { readonly secreto: string; readonly hechos: FuenteHechos<HechoPermisos> };   // sin él, /interno/* da 404
}
export const AVISO_REGISTRO = 'api-permisos: falló el registro de auditoría';
export const avisarPorDefecto = (linea: string): void => { process.stderr.write(`${linea}\n`); };
