import { fuenteHechosHttp } from '../contrato/index.ts';
import { leerEntorno } from './entorno.ts';
import { iniciar } from './http.ts';

const e = leerEntorno(process.env);
if (e.clase === 'error') {
  process.stderr.write(`${e.mensaje}\n`);
  process.exitCode = 1;
} else {
  try {
    const servidor = await iniciar({ puerto: e.puerto, secreto: e.permisos.secreto, permisos: fuenteHechosHttp(e.permisos) });
    process.stdout.write(`app escuchando en http://127.0.0.1:${servidor.puerto}\n`);
  } catch {
    process.stderr.write(`app: no se pudo escuchar en el puerto ${e.puerto}\n`);
    process.exitCode = 1;
  }
}
