import { parseArgs } from 'node:util';
import { checkDestination, InvalidCredentials, saveCredentials, readClient, credentialPath } from './sources/credentials.ts';
import { unexpectedError } from './errors.ts';
import { authorize, FailedAuthorization, WAIT_MS } from './sources/oauth.ts';

export const USAGE = 'Usage: npm run authorize-gmail -- --account <email> [--credentials <path>]';
export interface AuthorizeDependencies {
  env: NodeJS.ProcessEnv;
  output: (text: string) => void;
  error: (text: string) => void;
  fetch: typeof fetch;
  wait: number;   // ms
}

function readArguments(argv: string[]): { account: string; credentials?: string } | null {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv, strict: true, allowPositionals: false,
      options: { account: { type: 'string' }, credentials: { type: 'string' } },
    }));
  } catch {
    return null;
  }
  const { account, credentials } = values;
  if (account === undefined || !account.includes('@') || credentials === '') return null;
  return { account, ...(credentials === undefined ? {} : { credentials }) };
}

// Los errores propios tienen mensajes cerrados; de uno desconocido solo se muestran name y code (igual que recibir).
function errorMessage(e: unknown): string {
  if (e instanceof InvalidCredentials || e instanceof FailedAuthorization) return e.message;
  return unexpectedError(e);
}

function byDefault(): AuthorizeDependencies {
  return {
    env: process.env,
    output: (t) => console.log(t),
    error: (t) => console.error(t),
    fetch: globalThis.fetch,
    wait: WAIT_MS,
  };
}

// Nunca imprime el code, el client secret ni los tokens: solo el aviso, la URL de consentimiento y la ruta.
export async function authorizeGmail(argv: string[], deps: Partial<AuthorizeDependencies> = {}): Promise<number> {
  const d = { ...byDefault(), ...deps };
  const args = readArguments(argv);
  if (args === null) {
    d.error(USAGE);
    return 1;
  }
  const path = credentialPath(args.credentials, d.env);
  if (path === undefined) {
    d.error('Falta la ruta del archivo de credenciales: pasala con --credentials o en GMAIL_CREDENTIALS (fuera del repo).');
    return 1;
  }
  const { account } = args;
  try {
    checkDestination(path);                                   // los dos antes de abrir el servidor (CA-G4)
    const client = readClient(args.credentials, d.env);
    const refreshToken = await authorize({
      ...client, account, fetch: d.fetch, wait: d.wait,
      showUrl: (url) => {
        d.output(`Abrí esta URL en el navegador e iniciá sesión con ${account} (espera máxima: 5 minutos):`);
        d.output(url);
      },
    });
    saveCredentials(path, { ...client, refreshToken });
  } catch (e) {
    d.error(errorMessage(e));
    return 1;
  }
  d.output(`Autorización guardada en ${path} (permisos 0600). Ya podés correr npm run receive.`);
  return 0;
}

if (import.meta.main) process.exitCode = await authorizeGmail(process.argv.slice(2));
