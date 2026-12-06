import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { BandejaInvalida, leerBandeja } from './bandeja.ts';
import { evaluar } from './evaluar.ts';
import { procesarBandeja } from './intake.ts';
import { resumen } from './resumen.ts';
import type { Reporte } from './tipos.ts';

const USO = 'Uso: node src/cli.ts <bandeja> [--salida <archivo>]';

function leerArgumentos(argv: string[]): { bandeja: string; salida?: string } | null {
  try {
    const { values, positionals } = parseArgs({
      args: argv, allowPositionals: true, strict: true, options: { salida: { type: 'string' } },
    });
    const [bandeja, ...resto] = positionals;
    if (bandeja === undefined || resto.length > 0 || values.salida === '') return null;
    return values.salida === undefined ? { bandeja } : { bandeja, salida: values.salida };
  } catch {
    return null;
  }
}

async function main(argv: string[]): Promise<void> {
  const args = leerArgumentos(argv);
  if (args === null) {
    console.error(USO);
    process.exitCode = 1;
    return;
  }

  let reporte: Reporte;
  try {
    const { mensajes, errores, esperado } = await leerBandeja(args.bandeja);
    const resultado = procesarBandeja(mensajes);
    reporte = {
      mensajesLeidos: mensajes.length,
      erroresLectura: errores,
      ...resultado,
      evaluacion: esperado === null ? null : evaluar(resultado, errores, esperado),
    };
  } catch (e) {
    if (!(e instanceof BandejaInvalida)) throw e;
    console.error(e.message);
    process.exitCode = 1;
    return;
  }

  console.log(resumen(reporte));

  if (args.salida !== undefined) {
    try {
      await writeFile(resolve(args.salida), JSON.stringify(reporte, null, 2) + '\n');
    } catch (e) {
      const codigo = e instanceof Error && 'code' in e ? String(e.code) : 'desconocido';
      console.error(`No se pudo escribir ${args.salida}: ${codigo}`);
      process.exitCode = 1;
    }
  }
}

await main(process.argv.slice(2));
