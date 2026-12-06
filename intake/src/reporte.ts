import { evaluar } from './evaluar.ts';
import type { ErrorLectura, Esperado, Reporte, ResultadoIntake } from './tipos.ts';

export function armarReporte(e: {
  mensajesLeidos: number;
  erroresLectura: ErrorLectura[];
  resultado: ResultadoIntake;
  esperado: Esperado | null;
}): Reporte {
  const { mensajesLeidos, erroresLectura, resultado, esperado } = e;
  return {
    mensajesLeidos,
    erroresLectura,
    ...resultado,
    evaluacion: esperado === null ? null : evaluar(resultado, erroresLectura, esperado),
  };
}
