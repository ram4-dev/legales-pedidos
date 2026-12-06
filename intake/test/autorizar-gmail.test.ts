import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { envSinGmail } from './buzon-falso.ts';
import { autorizarGmail, USO } from '../src/autorizar-gmail.ts';
import { SCOPE } from '../src/fuentes/oauth.ts';

const INTAKE = fileURLToPath(new URL('..', import.meta.url));
const ENV_CLIENTE = { GMAIL_CLIENT_ID: 'id-cliente-de-prueba', GMAIL_CLIENT_SECRET: 'secreto-de-prueba-no-real' };
const CUENTA = ['--cuenta', 'legales@empresa.test'];

// Ayudas copiadas de test/oauth.test.ts (importarlo correría sus tests otra vez).
async function navegador(url: string, cambiar: (p: URLSearchParams) => void = () => {}): Promise<void> {
  const u = new URL(url);
  const p = new URLSearchParams({ state: u.searchParams.get('state') ?? '', code: 'codigo-de-prueba' });
  cambiar(p);
  try {
    await (await fetch(`${u.searchParams.get('redirect_uri')}/?${p}`)).text();
  } catch {
    // el test verifica el resultado del comando, no la página
  }
}

type Respuesta = { estado?: number; cuerpo?: unknown } | 'red';
function fetchGoogle(o: { canje?: Respuesta; perfil?: Respuesta } = {}): typeof fetch & { pedidos: string[] } {
  const pedidos: string[] = [];
  const responder = (r: Respuesta, cuerpo: unknown): Response => {
    if (r === 'red') throw new TypeError('fetch failed');
    return new Response(JSON.stringify(r.cuerpo ?? cuerpo), { status: r.estado ?? 200, headers: { 'content-type': 'application/json' } });
  };
  const falso = async (entrada: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(entrada instanceof Request ? entrada.url : entrada);
    const metodo = init?.method ?? 'GET';
    pedidos.push(`${metodo} ${url}`);
    if (metodo === 'POST' && url === 'https://oauth2.googleapis.com/token') {
      return responder(o.canje ?? {}, {
        access_token: 'acceso-de-prueba-no-real', refresh_token: 'refresh-de-prueba-no-real', scope: SCOPE, token_type: 'Bearer',
      });
    }
    if (metodo === 'GET' && url === 'https://gmail.googleapis.com/gmail/v1/users/me/profile') {
      return responder(o.perfil ?? {}, { emailAddress: 'Legales@Empresa.test', historyId: '1' });
    }
    throw new Error('URL no prevista');
  };
  return Object.assign(falso as typeof fetch, { pedidos });
}

interface Corrida { codigo: number; salida: string[]; error: string[]; pedidos: string[] }

// autorizar-gmail en proceso: cuando sale la URL, el «navegador» vuelve al loopback.
async function correr(argv: string[], env: NodeJS.ProcessEnv, o: { canje?: Respuesta; volver?: (p: URLSearchParams) => void } = {}): Promise<Corrida> {
  const salida: string[] = [];
  const error: string[] = [];
  const google = fetchGoogle(o.canje === undefined ? {} : { canje: o.canje });
  const codigo = await autorizarGmail(argv, {
    env,
    salida: (t) => {
      salida.push(t);
      if (t.startsWith('https://accounts.google.com/')) void navegador(t, o.volver);
    },
    error: (t) => { error.push(t); },
    fetch: google,
    espera: 2000,
  });
  return { codigo, salida, error, pedidos: google.pedidos };
}

function conTmp(fn: (tmp: string) => Promise<void>): () => Promise<void> {
  return async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'gmail-'));
    try {
      await fn(tmp);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  };
}

const lanzar = (args: string[], env: NodeJS.ProcessEnv) =>
  spawnSync(process.execPath, ['src/autorizar-gmail.ts', ...args], { cwd: INTAKE, encoding: 'utf8', env });

test('CA-G2: autorizar-gmail guarda clientId, clientSecret y refreshToken con modo 0600 e imprime solo la URL y la ruta', conTmp(async (tmp) => {
  const ruta = join(tmp, 'gmail.json');
  const r = await correr([...CUENTA, '--credenciales', ruta], ENV_CLIENTE);
  assert.deepEqual(r.error, []);
  assert.equal(r.codigo, 0);
  assert.equal(statSync(ruta).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(readFileSync(ruta, 'utf8')), {
    clientId: 'id-cliente-de-prueba', clientSecret: 'secreto-de-prueba-no-real', refreshToken: 'refresh-de-prueba-no-real',
  });
  assert.deepEqual(readdirSync(tmp), ['gmail.json']);
  assert.equal(r.salida.length, 3);
  assert.equal(r.salida[0], 'Abrí esta URL en el navegador e iniciá sesión con legales@empresa.test (espera máxima: 5 minutos):');
  assert.ok(r.salida[1]?.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'));
  assert.equal(r.salida[2], `Autorización guardada en ${ruta} (permisos 0600). Ya podés correr npm run recibir.`);
}));

test('CA-G3: si la autorización falla no se crea ni cambia el archivo de credenciales', conTmp(async (tmp) => {
  const ruta = join(tmp, 'gmail.json');
  writeFileSync(ruta, `${JSON.stringify({ clientId: 'id-cliente-de-prueba', clientSecret: 'secreto-de-prueba-no-real' }, null, 2)}\n`, { mode: 0o600 });
  const antes = readFileSync(ruta);
  const rechazo = await correr([...CUENTA, '--credenciales', ruta], {}, { canje: { estado: 400, cuerpo: { error: 'invalid_grant' } } });
  assert.equal(rechazo.codigo, 1);
  assert.deepEqual(rechazo.error, ['Autorización fallida: canje_rechazado']);
  assert.deepEqual(readFileSync(ruta), antes);
  assert.deepEqual(readdirSync(tmp), ['gmail.json']);

  const nuevo = join(tmp, 'nuevo', 'gmail.json');
  mkdirSync(join(tmp, 'nuevo'));
  const state = await correr([...CUENTA, '--credenciales', nuevo], ENV_CLIENTE, { volver: (p) => p.set('state', 'otro-state') });
  assert.equal(state.codigo, 1);
  assert.deepEqual(state.error, ['Autorización fallida: state_distinto']);
  assert.deepEqual(state.pedidos, []);
  assert.deepEqual(readdirSync(join(tmp, 'nuevo')), []);
}));

test('CA-G4: sin --cuenta, con opciones desconocidas o sin ruta de credenciales sale con 1; un destino inválido o sin client id falla antes de abrir el servidor', conTmp(async (tmp) => {
  for (const args of [[], ['--cuenta', 'sin-arroba'], [...CUENTA, '--x'], [...CUENTA, 'posicional'], ['--cuenta', '']]) {
    const r = lanzar([...args, '--credenciales', join(tmp, 'gmail.json')], envSinGmail(ENV_CLIENTE));
    assert.equal(r.status, 1, JSON.stringify(args));
    assert.equal(r.stdout, '', JSON.stringify(args));
    assert.equal(r.stderr.trim(), USO, JSON.stringify(args));
  }
  const sinRuta = lanzar(CUENTA, envSinGmail(ENV_CLIENTE));
  assert.equal(sinRuta.status, 1);
  assert.equal(sinRuta.stdout, '');
  assert.match(sinRuta.stderr, /--credenciales/);
  assert.match(sinRuta.stderr, /GMAIL_CREDENCIALES/);
  assert.deepEqual(readdirSync(tmp), []);

  const enRepo = fileURLToPath(new URL('../gmail-prueba.json', import.meta.url));
  const carpeta = join(tmp, 'carpeta');
  mkdirSync(carpeta);
  const casos = [
    { ruta: enRepo, env: ENV_CLIENTE, nombra: [enRepo, 'dentro del repo'] },
    { ruta: join(tmp, 'no-existe', 'gmail.json'), env: ENV_CLIENTE, nombra: [join(tmp, 'no-existe', 'gmail.json'), 'ENOENT'] },
    { ruta: carpeta, env: ENV_CLIENTE, nombra: [carpeta, 'no es un archivo regular'] },
    { ruta: join(tmp, 'gmail.json'), env: { GMAIL_CLIENT_SECRET: 'secreto-de-prueba-no-real' }, nombra: [join(tmp, 'gmail.json'), 'GMAIL_CLIENT_ID'] },
  ];
  for (const c of casos) {
    const r = await correr([...CUENTA, '--credenciales', c.ruta], c.env);
    assert.equal(r.codigo, 1, c.ruta);
    assert.deepEqual(r.salida, [], `${c.ruta}: no se imprimió la URL`);
    assert.deepEqual(r.pedidos, [], c.ruta);
    assert.equal(r.error.length, 1, c.ruta);
    for (const s of c.nombra) assert.ok(r.error[0]?.includes(s), `${c.ruta}: el error nombra ${s}`);
  }
  assert.equal(existsSync(enRepo), false);
  assert.deepEqual(readdirSync(tmp), ['carpeta']);
  assert.deepEqual(readdirSync(carpeta), []);
}));

test('CA-G33: package.json define recibir y autorizar-gmail y no suma dependencias', () => {
  const pkg = JSON.parse(readFileSync(join(INTAKE, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>; dependencies: Record<string, string>;
  };
  assert.equal(pkg.scripts.recibir, 'node src/recibir.ts');
  assert.equal(pkg.scripts['autorizar-gmail'], 'node src/autorizar-gmail.ts');
  assert.deepEqual(Object.keys(pkg.dependencies), ['postal-mime']);
  // Las URLs de la API (gmail.googleapis.com) son válidas: lo prohibido es importar los SDK de Google.
  const sdk = /['"](googleapis|google-auth-library)(\/[^'"]*)?['"]/;
  let revisados = 0;
  for (const rel of readdirSync(join(INTAKE, 'src'), { recursive: true, encoding: 'utf8' })) {
    if (!rel.endsWith('.ts')) continue;
    revisados += 1;
    assert.doesNotMatch(readFileSync(join(INTAKE, 'src', rel), 'utf8'), sdk, rel);
  }
  assert.ok(revisados > 10);
});
