import { parseArgs } from 'node:util';
import { comprobarDestino, CredencialesInvalidas, guardarCredenciales, leerCliente, rutaCredenciales } from './fuentes/credenciales.ts';
import { errorInesperado } from './errores.ts';
import { autorizar, AutorizacionFallida, ESPERA_MS, SCOPES_AVISOS } from './fuentes/oauth.ts';

export const USO = 'Uso: npm run autorizar-gmail -- --cuenta <email> [--credenciales <ruta>] [--con-avisos]';
export interface DependenciasAutorizar {
  env: NodeJS.ProcessEnv;
  salida: (texto: string) => void;
  error: (texto: string) => void;
  fetch: typeof fetch;
  espera: number;   // ms
}

function leerArgumentos(argv: string[]): { cuenta: string; credenciales?: string; conAvisos: boolean } | null {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv, strict: true, allowPositionals: false,
      options: { cuenta: { type: 'string' }, credenciales: { type: 'string' }, 'con-avisos': { type: 'boolean' } },
    }));
  } catch {
    return null;
  }
  const { cuenta, credenciales } = values;
  if (cuenta === undefined || !cuenta.includes('@') || credenciales === '') return null;
  return { cuenta, ...(credenciales === undefined ? {} : { credenciales }), conAvisos: values['con-avisos'] === true };
}

// Los errores propios tienen mensajes cerrados; de uno desconocido solo se muestran name y code (igual que recibir).
function mensajeDeError(e: unknown): string {
  if (e instanceof CredencialesInvalidas || e instanceof AutorizacionFallida) return e.message;
  return errorInesperado(e);
}

function porDefecto(): DependenciasAutorizar {
  return {
    env: process.env,
    salida: (t) => console.log(t),
    error: (t) => console.error(t),
    fetch: globalThis.fetch,
    espera: ESPERA_MS,
  };
}

// Nunca imprime el code, el client secret ni los tokens: solo el aviso, la URL de consentimiento y la ruta.
export async function autorizarGmail(argv: string[], deps: Partial<DependenciasAutorizar> = {}): Promise<number> {
  const d = { ...porDefecto(), ...deps };
  const args = leerArgumentos(argv);
  if (args === null) {
    d.error(USO);
    return 1;
  }
  const ruta = rutaCredenciales(args.credenciales, d.env);
  if (ruta === undefined) {
    d.error('Falta la ruta del archivo de credenciales: pasala con --credenciales o en GMAIL_CREDENCIALES (fuera del repo).');
    return 1;
  }
  const { cuenta } = args;
  try {
    comprobarDestino(ruta);                                   // los dos antes de abrir el servidor (CA-G4)
    const cliente = leerCliente(args.credenciales, d.env);
    const refreshToken = await autorizar({
      ...cliente, cuenta, fetch: d.fetch, espera: d.espera,
      ...(args.conAvisos ? { scopes: SCOPES_AVISOS } : {}),
      mostrarUrl: (url) => {
        d.salida(`Abrí esta URL en el navegador e iniciá sesión con ${cuenta} (espera máxima: 5 minutos):`);
        d.salida(url);
      },
    });
    guardarCredenciales(ruta, { ...cliente, refreshToken });
  } catch (e) {
    d.error(mensajeDeError(e));
    return 1;
  }
  d.salida(`Autorización guardada en ${ruta} (permisos 0600). Ya podés correr npm run recibir.`);
  return 0;
}

if (import.meta.main) process.exitCode = await autorizarGmail(process.argv.slice(2));
