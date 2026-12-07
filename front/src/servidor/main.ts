import { leerEntorno } from './entorno.ts';
import { iniciar } from './http.ts';

const e = leerEntorno(process.env);
if (e.clase === 'error') {
  process.stderr.write(`${e.mensaje}\n`);
  process.exitCode = 1;
} else {
  try {
    const servidor = await iniciar({ puerto: e.puerto, app: e.app, permisos: e.permisos });
    process.stdout.write(`front escuchando en http://127.0.0.1:${servidor.puerto}\n`);
  } catch {
    process.stderr.write(`front: no se pudo escuchar en el puerto ${e.puerto}\n`);
    process.exitCode = 1;
  }
}
