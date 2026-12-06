import type { AddressInfo } from 'node:net';
import { FICHAS } from '../../app/src/contrato/index.ts';
import { escuchar } from './http.ts';
import { lecturaEnMemoria } from './lectura-memoria.ts';
import { RegistroAccesos } from './registro.ts';

const texto = process.env['PUERTO'] ?? '8022';
if (!/^\d{1,5}$/.test(texto) || Number(texto) > 65535) {
  process.stderr.write('api-permisos: PUERTO inválido\n');
  process.exitCode = 1;
} else {
  const puerto = Number(texto);
  try {
    const server = await escuchar({ lectura: lecturaEnMemoria(Object.values(FICHAS)), registro: new RegistroAccesos() }, puerto);
    process.stdout.write(`api-permisos escuchando en http://127.0.0.1:${(server.address() as AddressInfo).port}\n`);
  } catch {
    process.stderr.write(`api-permisos: no se pudo escuchar en el puerto ${puerto}\n`);
    process.exitCode = 1;
  }
}
