import { decisorHttp, fuenteHechosHttp, leerPersonas } from '../contrato/index.ts';
import { directorioRemoto } from './directorio.ts';
import { leerEntorno } from './entorno.ts';
import { iniciar } from './http.ts';

const avisar = (linea: string): void => { process.stderr.write(`${linea}\n`); };
const e = leerEntorno(process.env);
if (e.clase === 'error') {
  process.stderr.write(`${e.mensaje}\n`);
  process.exitCode = 1;
} else {
  try {
    const personas = directorioRemoto(() => leerPersonas(e.permisos));
    const servidor = await iniciar({ puerto: e.puerto, permisos: fuenteHechosHttp(e.permisos), decisor: decisorHttp(e.permisos, avisar), personas, avisar });
    process.stdout.write(`app escuchando en http://127.0.0.1:${servidor.puerto}\n`);
  } catch {
    process.stderr.write(`app: no se pudo escuchar en el puerto ${e.puerto}\n`);
    process.exitCode = 1;
  }
}
