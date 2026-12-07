import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { pedir } from './ayudas.ts';

const MAIN = new URL('../src/servidor/main.ts', import.meta.url).pathname;
const CWD = new URL('../', import.meta.url).pathname;

interface Salida { readonly codigo: number | null; readonly stdout: string; readonly stderr: string }

async function puertoLibre(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

// Lanza main.ts; si `hastaLinea`, espera la primera línea de stdout y devuelve el proceso vivo.
function lanzar(env: Record<string, string>): { terminar: (matar?: boolean) => Promise<Salida>; linea: Promise<string> } {
  const hijo = spawn(process.execPath, [MAIN], { cwd: CWD, env: { ...process.env, ...env } });
  let stdout = ''; let stderr = '';
  hijo.stderr.on('data', (t: Buffer) => { stderr += t.toString('utf8'); });
  const linea = new Promise<string>((resolver) => {
    hijo.stdout.on('data', (t: Buffer) => { stdout += t.toString('utf8'); if (stdout.includes('\n')) resolver(stdout); });
    hijo.on('close', () => { resolver(stdout); });
  });
  const cerrado = new Promise<Salida>((resolver) => { hijo.on('close', (codigo) => { resolver({ codigo, stdout, stderr }); }); });
  return { linea, terminar: (matar = true) => { if (matar && hijo.exitCode === null) hijo.kill(); return cerrado; } };
}

test('CA-F1: arranca con PUERTO, imprime una sola línea exacta, sirve GET / y escucha solo en 127.0.0.1', async () => {
  const puerto = await puertoLibre();
  const p = lanzar({ PUERTO: String(puerto) });
  try {
    assert.equal(await p.linea, `front escuchando en http://127.0.0.1:${puerto}\n`);
    const r = await pedir(puerto, { ruta: '/' });
    assert.equal(r.status, 200);
    assert.match(r.texto, /<html lang="es">/);
  } finally {
    const salida = await p.terminar();
    assert.equal(salida.stdout, `front escuchando en http://127.0.0.1:${puerto}\n`);
  }
});

test('CA-F1: sin PUERTO usa 8024 en la línea de arranque (o falla con la línea fija si está ocupado)', async () => {
  const env = { ...process.env } as Record<string, string>;
  delete env['PUERTO'];
  const hijo = spawn(process.execPath, [MAIN], { cwd: CWD, env });
  let stdout = ''; let stderr = '';
  hijo.stdout.on('data', (t: Buffer) => { stdout += t.toString('utf8'); if (stdout.includes('\n')) hijo.kill(); });
  hijo.stderr.on('data', (t: Buffer) => { stderr += t.toString('utf8'); });
  await new Promise<void>((r) => hijo.on('close', () => r()));
  if (stdout === '') assert.match(stderr, /^front: no se pudo escuchar en el puerto 8024\n/);
  else assert.equal(stdout, 'front escuchando en http://127.0.0.1:8024\n');
});

for (const valor of ['abc', '70000', '', '-1', '1e3', '80 ']) {
  test(`CA-F1: PUERTO inválido «${valor}» termina con código 1 y la línea fija, sin escuchar`, async () => {
    const p = lanzar({ PUERTO: valor });
    const salida = await p.terminar(false);
    assert.equal(salida.codigo, 1);
    assert.equal(salida.stdout, '');
    assert.match(salida.stderr, /^front: PUERTO inválido\n$/);
  });
}

test('CA-F1: si el puerto está ocupado termina con código 1 y la línea fija', async () => {
  const ocupado = createServer();
  await new Promise<void>((r) => ocupado.listen(0, '127.0.0.1', r));
  const { port } = ocupado.address() as AddressInfo;
  try {
    const salida = await lanzar({ PUERTO: String(port) }).terminar(false);
    assert.equal(salida.codigo, 1);
    assert.equal(salida.stdout, '');
    assert.equal(salida.stderr, `front: no se pudo escuchar en el puerto ${port}\n`);
  } finally { await new Promise<void>((r) => ocupado.close(() => r())); }
});
