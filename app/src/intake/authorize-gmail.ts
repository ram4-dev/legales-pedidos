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

// Our own errors have fixed messages; for an unknown one, show only name and code (same as receive).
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

// Never prints the code, the client secret or the tokens: only the notice, the consent URL and the path.
export async function authorizeGmail(argv: string[], deps: Partial<AuthorizeDependencies> = {}): Promise<number> {
  const d = { ...byDefault(), ...deps };
  const args = readArguments(argv);
  if (args === null) {
    d.error(USAGE);
    return 1;
  }
  const path = credentialPath(args.credentials, d.env);
  if (path === undefined) {
    d.error('Missing the credentials file path: pass it with --credentials or in GMAIL_CREDENTIALS (outside the repo).');
    return 1;
  }
  const { account } = args;
  try {
    checkDestination(path);                                   // both before opening the server (CA-G4)
    const client = readClient(args.credentials, d.env);
    const refreshToken = await authorize({
      ...client, account, fetch: d.fetch, wait: d.wait,
      showUrl: (url) => {
        d.output(`Open this URL in the browser and sign in as ${account} (maximum wait: 5 minutes):`);
        d.output(url);
      },
    });
    saveCredentials(path, { ...client, refreshToken });
  } catch (e) {
    d.error(errorMessage(e));
    return 1;
  }
  d.output(`Authorization saved to ${path} (permissions 0600). You can now run npm run receive.`);
  return 0;
}

if (import.meta.main) process.exitCode = await authorizeGmail(process.argv.slice(2));
