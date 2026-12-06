import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  comprobarDestino, CredencialesInvalidas, guardarCredenciales, leerCliente, leerCredenciales,
} from '../src/fuentes/credenciales.ts';
import { createSign, createVerify, generateKeyPairSync } from 'node:crypto';
import { leerCuentaDeServicio } from '../src/fuentes/credenciales.ts';
import { cuentaDePrueba, EMAIL_SERVICIO, escribirCuentaDeServicio } from './cuenta-de-servicio.ts';

const ID = 'id-cliente-de-prueba', SECRETO = 'secreto-de-prueba-no-real', REFRESH = 'refresh-de-prueba-no-real';
const TRES = { clientId: ID, clientSecret: SECRETO, refreshToken: REFRESH };
const ENV_TRES = { GMAIL_CLIENT_ID: ID, GMAIL_CLIENT_SECRET: SECRETO, GMAIL_REFRESH_TOKEN: REFRESH };
const DENTRO = fileURLToPath(new URL('../credenciales-prueba.json', import.meta.url));

function conTmp(fn: (tmp: string) => void): void {
  const tmp = mkdtempSync(join(tmpdir(), 'gmail-'));
  try {
    fn(tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function archivo(tmp: string, nombre: string, contenido: unknown): string {
  const ruta = join(tmp, nombre);
  writeFileSync(ruta, typeof contenido === 'string' ? contenido : JSON.stringify(contenido), { mode: 0o600 });
  return ruta;
}

function rechaza(fn: () => unknown, ...partes: string[]): string {
  let mensaje = '';
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof CredencialesInvalidas);
    mensaje = err.message;
    for (const p of partes) assert.ok(mensaje.includes(p), `«${mensaje}» no contiene «${p}»`);
    return true;
  });
  return mensaje;
}

test('CA-G5: cada valor sale de su variable y, si falta, del archivo de --credenciales o GMAIL_CREDENCIALES; sin ruta ni variables lanza CredencialesInvalidas', () => {
  conTmp((tmp) => {
    assert.deepEqual(leerCredenciales(join(tmp, 'no-existe.json'), ENV_TRES), TRES);

    const completo = archivo(tmp, 'completo.json', { clientId: 'id-del-archivo', clientSecret: SECRETO, refreshToken: REFRESH });
    assert.deepEqual(leerCredenciales(completo, { GMAIL_CLIENT_ID: ID }), TRES);
    assert.deepEqual(leerCredenciales(undefined, { GMAIL_CREDENCIALES: completo }), { ...TRES, clientId: 'id-del-archivo' });

    const otro = archivo(tmp, 'otro.json', { clientId: 'id-del-otro', clientSecret: SECRETO, refreshToken: REFRESH });
    assert.equal(leerCredenciales(otro, { GMAIL_CREDENCIALES: completo }).clientId, 'id-del-otro');

    assert.equal(leerCredenciales(completo, { ...ENV_TRES, GMAIL_CLIENT_ID: '' }).clientId, 'id-del-archivo');

    rechaza(() => leerCredenciales(undefined, {}), 'GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN', 'sin archivo');

    const sinRefresh = archivo(tmp, 'sin-refresh.json', { clientId: ID, clientSecret: SECRETO });
    const m = rechaza(() => leerCredenciales(sinRefresh, {}), 'GMAIL_REFRESH_TOKEN', sinRefresh);
    assert.ok(!m.includes(SECRETO));
    assert.ok(!m.includes('GMAIL_CLIENT_ID'));
  });
});

test('CA-G5: leerCliente acepta un archivo inexistente si las variables alcanzan', () => {
  conTmp((tmp) => {
    const inexistente = join(tmp, 'gmail.json');
    assert.deepEqual(leerCliente(inexistente, { GMAIL_CLIENT_ID: ID, GMAIL_CLIENT_SECRET: SECRETO }), { clientId: ID, clientSecret: SECRETO });
    const m = rechaza(() => leerCliente(inexistente, {}), 'GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', inexistente);
    assert.ok(!m.includes('GMAIL_REFRESH_TOKEN'));
  });
});

test('CA-G6: un archivo dentro del repo, que no es regular, con permisos abiertos o con JSON inválido se rechaza sin mostrar su contenido', () => {
  conTmp((tmp) => {
    rechaza(() => leerCredenciales(DENTRO, {}), DENTRO, 'queda dentro del repo');
    assert.equal(existsSync(DENTRO), false);

    const enlace = join(tmp, 'enlace.json');
    symlinkSync(fileURLToPath(new URL('../package.json', import.meta.url)), enlace);
    const mEnlace = rechaza(() => leerCredenciales(enlace, {}), enlace, 'queda dentro del repo');
    assert.ok(!mEnlace.includes('postal-mime'));

    const carpeta = join(tmp, 'carpeta.json');
    mkdirSync(carpeta);
    rechaza(() => leerCredenciales(carpeta, {}), carpeta, 'no es un archivo regular');

    const abierto = archivo(tmp, 'abierto.json', TRES);
    chmodSync(abierto, 0o644);
    const mAbierto = rechaza(() => leerCredenciales(abierto, {}), abierto, 'permisos demasiado abiertos', '0644', 'chmod 600');
    assert.ok(!mAbierto.includes(SECRETO));

    const roto = archivo(tmp, 'roto.json', `{"clientId": "${SECRETO}",`);
    const mRoto = rechaza(() => leerCredenciales(roto, {}), roto, 'no es un JSON válido');
    assert.ok(!mRoto.includes(SECRETO));

    rechaza(() => leerCredenciales(archivo(tmp, 'lista.json', '[]'), {}), 'no es un JSON válido');
    rechaza(() => leerCredenciales(archivo(tmp, 'numero.json', '{"clientId": 5}'), {}), 'no es un JSON válido');
  });
});

test('CA-G7: guardarCredenciales escribe 0600 por temporal y rename, reemplaza el anterior y rechaza destinos dentro del repo o en carpetas inexistentes', () => {
  conTmp((tmp) => {
    const dir = join(tmp, 'destino');
    mkdirSync(dir);
    const ruta = join(dir, 'gmail.json');
    guardarCredenciales(ruta, TRES);
    assert.equal(statSync(ruta).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(readFileSync(ruta, 'utf8')), TRES);
    assert.deepEqual(readdirSync(dir), ['gmail.json']);
    assert.deepEqual(leerCredenciales(ruta, {}), TRES);

    guardarCredenciales(ruta, { ...TRES, refreshToken: 'otro-refresh-de-prueba-no-real' });
    assert.equal(JSON.parse(readFileSync(ruta, 'utf8')).refreshToken, 'otro-refresh-de-prueba-no-real');
    assert.equal(statSync(ruta).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(dir), ['gmail.json']);

    rechaza(() => guardarCredenciales(DENTRO, TRES), DENTRO, 'queda dentro del repo');
    assert.equal(existsSync(DENTRO), false);

    const antes = readdirSync(tmp);
    const sinCarpeta = join(tmp, 'no-existe', 'g.json');
    rechaza(() => guardarCredenciales(sinCarpeta, TRES), sinCarpeta, 'ENOENT');
    assert.deepEqual(readdirSync(tmp), antes);

    rechaza(() => comprobarDestino(dir), dir, 'no es un archivo regular');
  });
});

test('CA-P15: leerCuentaDeServicio devuelve email y clave de un archivo 0600 fuera del repo y rechaza lo inseguro o roto sin mostrar su contenido', () => {
  const dentroDelRepo = fileURLToPath(new URL('../pubsub-prueba.json', import.meta.url));
  conTmp((tmp) => {
    const { publica, json } = cuentaDePrueba();
    const pem = String(json['private_key']);
    const cuerpoPem = pem.split('\n')[1] ?? '';
    assert.ok(cuerpoPem.length > 20);
    const sinFiltrar = (mensaje: string) => {
      assert.ok(!mensaje.includes(cuerpoPem), 'el mensaje trae parte del PEM');
      assert.ok(!mensaje.includes(EMAIL_SERVICIO), 'el mensaje trae el email de la cuenta');
    };

    // Archivo válido: el email y una clave RSA que firma y verifica con la pública; token_uri y el resto se ignoran.
    const buena = escribirCuentaDeServicio(tmp);
    const cuenta = leerCuentaDeServicio(buena);
    assert.equal(cuenta.email, EMAIL_SERVICIO);
    assert.equal(cuenta.clave.type, 'private');
    assert.equal(cuenta.clave.asymmetricKeyType, 'rsa');
    const firma = createSign('RSA-SHA256').update('texto de prueba').sign(cuenta.clave);
    assert.ok(createVerify('RSA-SHA256').update('texto de prueba').verify(publica, firma));

    // Dentro del repo: ni siquiera se crea el archivo del caso.
    assert.ok(!existsSync(dentroDelRepo));
    sinFiltrar(rechaza(() => leerCuentaDeServicio(dentroDelRepo), dentroDelRepo, 'queda dentro del repo', 'cuenta de servicio'));
    assert.ok(!existsSync(dentroDelRepo));

    // Enlace simbólico en tmp hacia un archivo del repo.
    const enlace = join(tmp, 'enlace.json');
    symlinkSync(fileURLToPath(new URL('../package.json', import.meta.url)), enlace);
    sinFiltrar(rechaza(() => leerCuentaDeServicio(enlace), enlace, 'queda dentro del repo'));

    // Carpeta, permisos abiertos e inexistente.
    mkdirSync(join(tmp, 'carpeta.json'));
    sinFiltrar(rechaza(() => leerCuentaDeServicio(join(tmp, 'carpeta.json')), join(tmp, 'carpeta.json'), 'no es un archivo regular'));
    const abierta = escribirCuentaDeServicio(tmp, 'abierta.json');
    chmodSync(abierta, 0o644);
    sinFiltrar(rechaza(() => leerCuentaDeServicio(abierta), abierta, '0644', 'chmod 600'));
    const falta = join(tmp, 'no-existe.json');
    sinFiltrar(rechaza(() => leerCuentaDeServicio(falta), falta, 'No se pudo leer el archivo de la cuenta de servicio', 'ENOENT'));

    // JSON roto, que no es objeto, sin campos o con una clave que no sirve.
    const roto = archivo(tmp, 'roto.json', '{"private_key": "' + pem.slice(0, 40));
    const mensajeRoto = rechaza(() => leerCuentaDeServicio(roto), roto, 'no es un JSON válido con client_email y private_key (clave RSA)');
    assert.ok(!mensajeRoto.includes('"private_key"'));
    sinFiltrar(mensajeRoto);
    const invalidos: [string, unknown][] = [
      ['arreglo.json', []],
      ['sin-email.json', { private_key: pem }],
      ['email-vacio.json', { client_email: '', private_key: pem }],
      ['sin-clave.json', { client_email: EMAIL_SERVICIO }],
      ['clave-numerica.json', { client_email: EMAIL_SERVICIO, private_key: 7 }],
      ['clave-falsa.json', { client_email: EMAIL_SERVICIO, private_key: 'no-es-una-clave' }],
      ['clave-ec.json', {
        client_email: EMAIL_SERVICIO,
        private_key: generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
      }],
    ];
    for (const [nombre, contenido] of invalidos) {
      const ruta = archivo(tmp, nombre, contenido);
      const m = rechaza(() => leerCuentaDeServicio(ruta), ruta, 'no es un JSON válido con client_email y private_key (clave RSA)');
      sinFiltrar(m);
      assert.ok(!m.includes('no-es-una-clave'));
    }
  });
});
