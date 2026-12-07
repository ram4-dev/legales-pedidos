import { iniciar } from './http.ts';

const texto = process.env['PUERTO'] ?? '8024';
if (!/^\d{1,5}$/.test(texto) || Number(texto) > 65535) {
  process.stderr.write('front: PUERTO inválido\n');
  process.exitCode = 1;
} else {
  const puerto = Number(texto);
  try {
    const servidor = await iniciar({ puerto });
    process.stdout.write(`front escuchando en http://127.0.0.1:${servidor.puerto}\n`);
  } catch {
    process.stderr.write(`front: no se pudo escuchar en el puerto ${puerto}\n`);
    process.exitCode = 1;
  }
}
