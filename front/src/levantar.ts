import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// Levanta app, la API de permisos y el front como procesos hijos. El front arranca cuando los otros dos ya escuchan.
type Nombre = 'app' | 'api-permisos' | 'front';
const MAINS: Readonly<Record<Nombre, URL>> = {
  app: new URL('../../app/src/servidor/main.ts', import.meta.url),
  'api-permisos': new URL('../../api-permisos/src/main.ts', import.meta.url),
  front: new URL('servidor/main.ts', import.meta.url),
};

const env = process.env;
const puertoFront = env['PUERTO'] ?? '8024';
const puertoApp = env['PUERTO_APP'] ?? '8023';
const puertoPermisos = env['PUERTO_PERMISOS'] ?? '8022';
const secreto = env['SECRETO_SERVICIOS'] || randomBytes(32).toString('hex');   // vacío o ausente: uno por arranque, que nunca se imprime
const urlApp = env['URL_APP'] || `http://127.0.0.1:${puertoApp}`;
const urlPermisos = env['URL_PERMISOS'] || `http://127.0.0.1:${puertoPermisos}`;
// Cada hijo recibe solo las variables que le tocan: el front nunca ve el secreto.
const base = { ...env };
for (const k of ['PUERTO', 'PUERTO_APP', 'PUERTO_PERMISOS', 'SECRETO_SERVICIOS', 'URL_APP', 'URL_PERMISOS']) delete base[k];

const hijos = new Map<Nombre, ChildProcess>();
let cerrando = false;

function terminarTodo(codigo: number): void {
  cerrando = true;
  process.exitCode = codigo;
  for (const h of hijos.values()) if (h.exitCode === null && h.signalCode === null) h.kill();
}

// Resuelve con la línea de arranque del hijo o cuando termina; si termina sin que se lo pidan, baja a los demás.
function lanzar(nombre: Nombre, variables: Record<string, string>): Promise<void> {
  const hijo = spawn(process.execPath, [fileURLToPath(MAINS[nombre])], { env: { ...base, ...variables }, stdio: ['ignore', 'pipe', 'inherit'] });
  hijos.set(nombre, hijo);
  return new Promise((resolver) => {
    let salida = '';
    hijo.stdout?.on('data', (t: Buffer) => {
      process.stdout.write(t);
      salida += t.toString('utf8');
      if (salida.includes('\n')) resolver();
    });
    hijo.once('exit', () => {
      resolver();
      if (cerrando) return;
      process.stderr.write(`levantar: terminó ${nombre}\n`);
      terminarTodo(1);
    });
  });
}

for (const senal of ['SIGINT', 'SIGTERM'] as const) process.on(senal, () => { terminarTodo(0); });

await Promise.all([
  lanzar('app', { PUERTO: puertoApp, URL_PERMISOS: urlPermisos, SECRETO_SERVICIOS: secreto }),
  lanzar('api-permisos', { PUERTO: puertoPermisos, URL_APP: urlApp, SECRETO_SERVICIOS: secreto }),
]);
if (!cerrando) await lanzar('front', { PUERTO: puertoFront, URL_APP: urlApp, URL_PERMISOS: urlPermisos });
