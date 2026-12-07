import type { AddressInfo } from 'node:net';
import { lecturasHttp } from './app-http.ts';
import { leerEntorno } from './entorno.ts';
import { escuchar } from './http.ts';
import { RegistroAccesos } from './registro.ts';

const e = leerEntorno(process.env);
if (e.clase === 'error') {
  process.stderr.write(`${e.mensaje}\n`);
  process.exitCode = 1;
} else {
  const registro = new RegistroAccesos();
  const { lectura, contenido } = lecturasHttp(e.app);
  try {
    const server = await escuchar({ lectura, contenido, registro, interno: { secreto: e.app.secreto, hechos: registro } }, e.puerto);
    process.stdout.write(`api-permisos escuchando en http://127.0.0.1:${(server.address() as AddressInfo).port}\n`);
  } catch {
    process.stderr.write(`api-permisos: no se pudo escuchar en el puerto ${e.puerto}\n`);
    process.exitCode = 1;
  }
}
