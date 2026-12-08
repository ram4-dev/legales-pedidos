import type { AddressInfo } from 'node:net';
import { leerEntorno } from './entorno.ts';
import { escuchar } from './http.ts';
import { RegistroAccesos } from './registro.ts';

const e = leerEntorno(process.env);
if (e.clase === 'error') {
  process.stderr.write(`${e.mensaje}\n`);
  process.exitCode = 1;
} else {
  const registro = new RegistroAccesos();
  try {
    const server = await escuchar({ registro, interno: { secreto: e.secreto, hechos: registro } }, e.puerto);
    process.stdout.write(`api-permisos escuchando en http://127.0.0.1:${(server.address() as AddressInfo).port}\n`);
  } catch {
    process.stderr.write(`api-permisos: no se pudo escuchar en el puerto ${e.puerto}\n`);
    process.exitCode = 1;
  }
}
