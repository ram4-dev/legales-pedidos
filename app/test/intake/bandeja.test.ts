import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BandejaInvalida, leerBandeja } from '../../src/intake/bandeja.ts';

let raiz = '';
let contador = 0;

before(async () => {
  raiz = await mkdtemp(join(tmpdir(), 'bandeja-test-'));
});

after(async () => {
  await rm(raiz, { recursive: true, force: true });
});

const DIRECTORIO = { U01: 'Laura.Gomez@Empresa.TEST' };

const EML_VALIDO = [
  'From: Laura Gomez <laura.gomez@empresa.test>',
  'Date: Mon, 16 Nov 2026 10:00:00 -0300',
  'Message-ID: <m01@empresa.test>',
  'Subject: NDA',
  'Content-Type: text/plain',
  '',
  'Hola',
  '',
].join('\r\n');

const EML_SIN_FROM = EML_VALIDO.replace(/^From:.*\r\n/, '');

function chat(autor: string, id = 'c01'): string {
  return JSON.stringify({ id, autor, fecha: '2026-11-16T10:30:00Z', texto: 'Hola' });
}

type Archivos = Record<string, string>;

// Crea una bandeja temporal nueva; las claves son rutas relativas a ella.
async function bandeja(archivos: Archivos, conDirectorio = true): Promise<string> {
  contador += 1;
  const ruta = join(raiz, `b${contador}`);
  await mkdir(ruta);
  const todos: Archivos = conDirectorio ? { 'directorio.json': JSON.stringify(DIRECTORIO), ...archivos } : archivos;
  for (const [relativa, contenido] of Object.entries(todos)) {
    await mkdir(join(ruta, relativa, '..'), { recursive: true });
    await writeFile(join(ruta, relativa), contenido);
  }
  return ruta;
}

async function mensajeDeError(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    assert.ok(e instanceof BandejaInvalida, 'debe lanzar BandejaInvalida');
    return e.message;
  }
  return assert.fail('no lanzó');
}

test('ruta inexistente lanza BandejaInvalida con la ruta', async () => {
  const ruta = join(raiz, 'no-existe');
  assert.ok((await mensajeDeError(leerBandeja(ruta))).includes(ruta));
});

test('una ruta que es un archivo lanza BandejaInvalida con la ruta', async () => {
  const ruta = await bandeja({ 'archivo.txt': 'x' });
  const archivo = join(ruta, 'archivo.txt');
  assert.ok((await mensajeDeError(leerBandeja(archivo))).includes(archivo));
});

test('sin directorio.json lanza BandejaInvalida con la ruta', async () => {
  const ruta = await bandeja({ 'correo/m01.eml': EML_VALIDO }, false);
  assert.ok((await mensajeDeError(leerBandeja(ruta))).includes(ruta));
});

test('directorio.json que no es JSON, no es objeto o tiene un valor sin @ es inválido', async () => {
  for (const contenido of ['{ roto', '[]', 'null', '{"U01":"sin-arroba"}', '{"U01":5}']) {
    const ruta = await bandeja({ 'directorio.json': contenido }, false);
    assert.ok((await mensajeDeError(leerBandeja(ruta))).includes(ruta), contenido);
  }
});

test('sin correo/ ni chat/ da 0 mensajes y 0 errores', async () => {
  const ruta = await bandeja({});
  assert.deepEqual(await leerBandeja(ruta), { mensajes: [], errores: [], esperado: null });
});

test('un archivo con error no frena el resto y registra el archivo relativo', async () => {
  const ruta = await bandeja({
    'correo/m01.eml': EML_VALIDO,
    'correo/m02.eml': EML_SIN_FROM,
    'chat/c01.json': chat('U99'),
  });
  const { mensajes, errores } = await leerBandeja(ruta);
  assert.equal(mensajes.length, 1);
  assert.equal(mensajes[0]?.idOrigen, 'm01@empresa.test');
  assert.deepEqual(errores, [
    { archivo: 'correo/m02.eml', motivo: 'sin_remitente' },
    { archivo: 'chat/c01.json', motivo: 'autor_desconocido' },
  ]);
});

test('lee chat con el directorio en minúsculas y usa eml:<archivo> sin Message-ID', async () => {
  const ruta = await bandeja({
    'correo/m05.eml': EML_VALIDO.replace(/^Message-ID:.*\r\n/m, ''),
    'chat/c01.json': chat('U01'),
  });
  const { mensajes, errores } = await leerBandeja(ruta);
  assert.deepEqual(errores, []);
  assert.deepEqual(mensajes.map((m) => [m.idOrigen, m.remitente]), [
    ['eml:m05.eml', 'laura.gomez@empresa.test'],
    ['chat:c01', 'laura.gomez@empresa.test'],
  ]);
});

test('ignora otros archivos y ordena alfabéticamente, correo primero', async () => {
  const ruta = await bandeja({
    'correo/b.eml': EML_VALIDO.replace('m01@', 'b@'),
    'correo/a.eml': EML_VALIDO.replace('m01@', 'a@'),
    'correo/notas.txt': 'no es un correo',
    'correo/C.EML': EML_VALIDO,
    'chat/z.json': chat('U01', 'z'),
    'chat/y.json': chat('U01', 'y'),
    'chat/borrador.json.bak': '{ roto',
    'suelto.eml': EML_VALIDO,
  });
  const { mensajes, errores } = await leerBandeja(ruta);
  assert.deepEqual(errores, []);
  assert.deepEqual(mensajes.map((m) => m.idOrigen), ['a@empresa.test', 'b@empresa.test', 'chat:y', 'chat:z']);
});

test('devuelve esperado.json si existe y null si no', async () => {
  const esperado = { pedidos: [], posiblesDuplicados: [], erroresLectura: [{ archivo: 'correo/m02.eml', motivo: 'sin_remitente' }] };
  const con = await bandeja({ 'esperado.json': JSON.stringify(esperado) });
  assert.deepEqual((await leerBandeja(con)).esperado, esperado);
  const sin = await bandeja({});
  assert.equal((await leerBandeja(sin)).esperado, null);
});

test('esperado.json ilegible lanza BandejaInvalida nombrando el archivo', async () => {
  for (const contenido of ['{ roto', '[]', '{"pedidos":[]}', '{"pedidos":{},"posiblesDuplicados":[],"erroresLectura":[]}']) {
    const ruta = await bandeja({ 'esperado.json': contenido });
    const mensaje = await mensajeDeError(leerBandeja(ruta));
    assert.ok(mensaje.includes('esperado.json') && mensaje.includes(ruta), contenido);
  }
});

test('no sigue enlaces simbólicos a archivos: se ignoran sin leer ni dar error', async () => {
  const ruta = await bandeja({ 'correo/m01.eml': EML_VALIDO });
  const fuera = await bandeja({ 'afuera.eml': EML_VALIDO.replace('m01@', 'fuera@') }, false);
  await symlink(join(fuera, 'afuera.eml'), join(ruta, 'correo', 'link.eml'));
  const { mensajes, errores } = await leerBandeja(ruta);
  assert.deepEqual(errores, []);
  assert.deepEqual(mensajes.map((m) => m.idOrigen), ['m01@empresa.test']);
});

test('un enlace roto en correo/ se ignora', async () => {
  const ruta = await bandeja({ 'correo/m01.eml': EML_VALIDO });
  await symlink(join(ruta, 'no-existe.eml'), join(ruta, 'correo', 'roto.eml'));
  const { mensajes, errores } = await leerBandeja(ruta);
  assert.deepEqual(errores, []);
  assert.equal(mensajes.length, 1);
});

test('una carpeta llamada x.eml dentro de correo/ se ignora', async () => {
  const ruta = await bandeja({ 'correo/m01.eml': EML_VALIDO });
  await mkdir(join(ruta, 'correo', 'x.eml'));
  const { mensajes, errores } = await leerBandeja(ruta);
  assert.deepEqual(errores, []);
  assert.equal(mensajes.length, 1);
});

test('correo o chat que existe pero no es carpeta lanza BandejaInvalida con la ruta', async () => {
  for (const carpeta of ['correo', 'chat']) {
    const ruta = await bandeja({ [carpeta]: 'soy un archivo' });
    assert.ok((await mensajeDeError(leerBandeja(ruta))).includes(ruta), carpeta);
  }
});

test('una excepción de fs que no es ErrorDeLectura se relanza', { skip: process.getuid?.() === 0 }, async () => {
  const ruta = await bandeja({ 'correo/m01.eml': EML_VALIDO });
  const archivo = join(ruta, 'correo', 'm01.eml');
  await chmod(archivo, 0o000);
  try {
    await assert.rejects(leerBandeja(ruta), (e: unknown) => {
      assert.ok(e instanceof Error && !(e instanceof BandejaInvalida));
      assert.equal((e as NodeJS.ErrnoException).code, 'EACCES');
      return true;
    });
  } finally {
    await chmod(archivo, 0o644);
  }
});

test('un autor __proto__ del directorio se conserva y traduce', async () => {
  const ruta = await bandeja({
    'directorio.json': '{"__proto__":"Proto@Empresa.test"}',
    'chat/c01.json': chat('__proto__'),
  });
  const { mensajes, errores } = await leerBandeja(ruta);
  assert.deepEqual(errores, []);
  assert.deepEqual(mensajes.map((m) => m.remitente), ['proto@empresa.test']);
});
