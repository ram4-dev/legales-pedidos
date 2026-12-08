import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// Levanta app, la API de permisos y el front como procesos hijos. El front arranca cuando los otros dos ya escuchan.
type Name = 'app' | 'permissions-api' | 'front';
const MAINS: Readonly<Record<Name, URL>> = {
  app: new URL('../../app/src/server/main.ts', import.meta.url),
  'permissions-api': new URL('../../permissions-api/src/main.ts', import.meta.url),
  front: new URL('server/main.ts', import.meta.url),
};

const env = process.env;
const frontPort = env['PORT'] ?? '8024';
const appPort = env['APP_PORT'] ?? '8023';
const permissionsPort = env['PERMISSIONS_PORT'] ?? '8022';
const secret = env['SERVICES_SECRET'] || randomBytes(32).toString('hex');   // vacío o ausente: uno por arranque, que nunca se imprime
const appUrl = env['APP_URL'] || `http://127.0.0.1:${appPort}`;
const permissionsUrl = env['PERMISSIONS_URL'] || `http://127.0.0.1:${permissionsPort}`;
// Cada hijo recibe solo las variables que le tocan: el front nunca ve el secreto ni la dirección de permisos.
const base = { ...env };
for (const k of ['PORT', 'APP_PORT', 'PERMISSIONS_PORT', 'SERVICES_SECRET', 'APP_URL', 'PERMISSIONS_URL']) delete base[k];

const children = new Map<Name, ChildProcess>();
let closing = false;

function finishAll(code: number): void {
  closing = true;
  process.exitCode = code;
  for (const h of children.values()) if (h.exitCode === null && h.signalCode === null) h.kill();
}

// Resuelve con la línea de arranque del hijo o cuando termina; si termina sin que se lo pidan, baja a los demás.
function spawnProcess(name: Name, variables: Record<string, string>): Promise<void> {
  const child = spawn(process.execPath, [fileURLToPath(MAINS[name])], { env: { ...base, ...variables }, stdio: ['ignore', 'pipe', 'inherit'] });
  children.set(name, child);
  return new Promise((resolve) => {
    let output = '';
    child.stdout?.on('data', (t: Buffer) => {
      process.stdout.write(t);
      output += t.toString('utf8');
      if (output.includes('\n')) resolve();
    });
    child.once('exit', () => {
      resolve();
      if (closing) return;
      process.stderr.write(`launch: exited ${name}\n`);
      finishAll(1);
    });
  });
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { finishAll(0); });

await Promise.all([
  spawnProcess('app', { PORT: appPort, PERMISSIONS_URL: permissionsUrl, SERVICES_SECRET: secret }),
  spawnProcess('permissions-api', { PORT: permissionsPort, SERVICES_SECRET: secret }),
]);
if (!closing) await spawnProcess('front', { PORT: frontPort, APP_URL: appUrl });
