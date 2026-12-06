import { generateKeyPairSync } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CuentaDeServicio } from '../src/fuentes/credenciales.ts';

export const EMAIL_SERVICIO = 'cuenta-avisos@empresa.test';

export interface CuentaDePrueba { cuenta: CuentaDeServicio; publica: KeyObject; json: Record<string, unknown> }

let memo: CuentaDePrueba | undefined;

// La clave se genera una vez por proceso de test: ningún archivo del repo contiene un PEM.
export function cuentaDePrueba(): CuentaDePrueba {
  if (memo === undefined) {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    memo = {
      cuenta: { email: EMAIL_SERVICIO, clave: privateKey },
      publica: publicKey,
      json: {
        type: 'service_account',
        project_id: 'proyecto-de-prueba',
        client_email: EMAIL_SERVICIO,
        private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
        token_uri: 'https://ejemplo.empresa.test/token',
      },
    };
  }
  return memo;
}

// Escribe el archivo de la cuenta de servicio con modo 0600 y devuelve su ruta.
export function escribirCuentaDeServicio(
  carpeta: string, nombre = 'pubsub.json', cambiar: (o: Record<string, unknown>) => Record<string, unknown> = (o) => o,
): string {
  const ruta = join(carpeta, nombre);
  writeFileSync(ruta, JSON.stringify(cambiar({ ...cuentaDePrueba().json })), { mode: 0o600 });
  return ruta;
}
