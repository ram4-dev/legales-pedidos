import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BandejaInvalida, leerBandeja } from '../src/bandeja.ts';

// E2E de módulo: una bandeja ficticia en disco leída con leerBandeja, de punta a punta (CA-1..CA-8).

let raiz = '';
let bandejaCompleta = '';

const PDF = Buffer.from('%PDF-1.4 contenido ficticio del NDA\n');
const PDF_SHA = createHash('sha256').update(PDF).digest('hex');
const IMG = Buffer.from('imagen ficticia del chat');
const IMG_SHA = createHash('sha256').update(IMG).digest('hex');

function eml(cabeceras: string[], cuerpo: string): string {
  return [...cabeceras, '', cuerpo, ''].join('\r\n');
}

// m01: correo completo con respuesta, hilo con repetidos y adjunto con ruta maliciosa en el nombre.
const M01 = eml(
  [
    'From: "Laura Gómez" <Laura.Gomez@Empresa.TEST>',
    'To: legales@empresa.test',
    'Date: Mon, 16 Nov 2026 10:00:00 -0300',
    'Message-ID: <m01@empresa.test>',
    'In-Reply-To: <m00@empresa.test>',
    'References: <m00@empresa.test> <m-1@empresa.test>',
    'Subject: NDA con Acme',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="frontera"',
  ],
  [
    '--frontera',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Necesito un NDA con Acme.',
    '--frontera',
    'Content-Type: application/pdf; name="borrador.pdf"',
    'Content-Disposition: attachment; filename="../../x/borrador.pdf"',
    'Content-Transfer-Encoding: base64',
    '',
    PDF.toString('base64'),
    '--frontera--',
  ].join('\r\n'),
);

// m02: sin Message-ID (usa eml:<archivo>).
const M02 = eml(
  [
    'From: pedro.diaz@empresa.test',
    'Date: Mon, 16 Nov 2026 11:00:00 +0000',
    'Subject: Alta de proveedor',
    'Content-Type: text/plain',
  ],
  'Alta de proveedor Beta.',
);

// m03: sin From; m04: sin Date; m05: Date no parseable.
const M03 = eml(
  ['Date: Mon, 16 Nov 2026 12:00:00 +0000', 'Message-ID: <m03@empresa.test>', 'Content-Type: text/plain'],
  'Sin remitente.',
);
const M04 = eml(
  ['From: ana.ruiz@empresa.test', 'Message-ID: <m04@empresa.test>', 'Content-Type: text/plain'],
  'Sin fecha.',
);
const M05 = eml(
  ['From: ana.ruiz@empresa.test', 'Date: no es una fecha', 'Message-ID: <m05@empresa.test>', 'Content-Type: text/plain'],
  'Fecha inválida.',
);

const DIRECTORIO = { U01: 'Laura.Gomez@Empresa.TEST', U02: 'pedro.diaz@empresa.test' };

const CHATS: Record<string, string> = {
  // Válido con hilo y adjunto con nombre malicioso.
  'c01.json': JSON.stringify({
    id: 'c01',
    autor: 'U01',
    fecha: '2026-11-16T14:30:00-03:00',
    texto: 'Adjunto la imagen.',
    hilo: 'c00',
    adjuntos: [{ nombre: '..\\..\\x/captura\u0000.png', tipoMime: 'image/png', contenidoBase64: IMG.toString('base64') }],
  }),
  // Válido sin hilo ni adjuntos.
  'c02.json': JSON.stringify({ id: 'c02', autor: 'U02', fecha: '2026-11-16T15:00:00Z', texto: 'Hola' }),
  // Autor fuera del directorio.
  'c03.json': JSON.stringify({ id: 'c03', autor: 'U99', fecha: '2026-11-16T15:00:00Z', texto: 'Quién soy' }),
  // JSON roto.
  'c04.json': '{ "id": "c04", ',
  // Falta el texto.
  'c05.json': JSON.stringify({ id: 'c05', autor: 'U01', fecha: '2026-11-16T15:00:00Z' }),
  // Autor con tipo incorrecto.
  'c06.json': JSON.stringify({ id: 'c06', autor: 7, fecha: '2026-11-16T15:00:00Z', texto: 'x' }),
};

const ESPERADO = {
  pedidos: [],
  posiblesDuplicados: [],
  erroresLectura: [
    { archivo: 'correo/m03.eml', motivo: 'sin_remitente' },
    { archivo: 'correo/m04.eml', motivo: 'sin_fecha' },
    { archivo: 'correo/m05.eml', motivo: 'sin_fecha' },
    { archivo: 'chat/c03.json', motivo: 'autor_desconocido' },
    { archivo: 'chat/c04.json', motivo: 'json_invalido' },
    { archivo: 'chat/c05.json', motivo: 'campo_faltante' },
    { archivo: 'chat/c06.json', motivo: 'campo_faltante' },
  ],
};

async function escribir(ruta: string, archivos: Record<string, string>): Promise<void> {
  for (const [relativa, contenido] of Object.entries(archivos)) {
    await mkdir(join(ruta, relativa, '..'), { recursive: true });
    await writeFile(join(ruta, relativa), contenido);
  }
}

before(async () => {
  raiz = await mkdtemp(join(tmpdir(), 'bandeja-e2e-'));
  bandejaCompleta = join(raiz, 'completa');
  await escribir(bandejaCompleta, {
    'directorio.json': JSON.stringify(DIRECTORIO),
    'esperado.json': JSON.stringify(ESPERADO),
    'correo/m01.eml': M01,
    'correo/m02.eml': M02,
    'correo/m03.eml': M03,
    'correo/m04.eml': M04,
    'correo/m05.eml': M05,
    'correo/leeme.txt': 'no es un correo',
    ...Object.fromEntries(Object.entries(CHATS).map(([n, c]) => [`chat/${n}`, c])),
    'chat/notas.md': 'no es un chat',
  });
});

after(async () => {
  await rm(raiz, { recursive: true, force: true });
});

test('CA-1: el correo válido sale con remitente, fecha UTC, IDs, hilo, asunto, cuerpo y adjunto con hash', async () => {
  const { mensajes } = await leerBandeja(bandejaCompleta);
  const m = mensajes.find((x) => x.idOrigen === 'm01@empresa.test');
  assert.ok(m, 'm01 leído');
  assert.equal(m.canal, 'correo');
  assert.equal(m.remitente, 'laura.gomez@empresa.test');
  assert.equal(m.recibidoEn, '2026-11-16T13:00:00.000Z');
  assert.deepEqual(m.hiloOrigen, ['m00@empresa.test', 'm-1@empresa.test']);
  assert.equal(m.asunto, 'NDA con Acme');
  assert.equal(m.cuerpo.trim(), 'Necesito un NDA con Acme.');
  assert.deepEqual(m.adjuntos, [
    { nombre: 'borrador.pdf', tipoMime: 'application/pdf', bytes: PDF.length, sha256: PDF_SHA },
  ]);
  assert.ok(!JSON.stringify(m).includes(PDF.toString('base64')), 'el contenido del adjunto no viaja');
});

test('CA-2: sin From, sin Date y Date inválida dan error; sin Message-ID usa eml:<archivo>', async () => {
  const { mensajes, errores } = await leerBandeja(bandejaCompleta);
  const correos = errores.filter((e) => e.archivo.startsWith('correo/'));
  assert.deepEqual(correos, [
    { archivo: 'correo/m03.eml', motivo: 'sin_remitente' },
    { archivo: 'correo/m04.eml', motivo: 'sin_fecha' },
    { archivo: 'correo/m05.eml', motivo: 'sin_fecha' },
  ]);
  const m02 = mensajes.find((x) => x.idOrigen === 'eml:m02.eml');
  assert.ok(m02, 'm02 se lee con ID derivado del archivo');
  assert.equal(m02.remitente, 'pedro.diaz@empresa.test');
  assert.equal(m02.recibidoEn, '2026-11-16T11:00:00.000Z');
  assert.deepEqual(m02.hiloOrigen, []);
});

test('CA-3: el chat válido sale con chat:<id>, hilo, texto y hash del base64 decodificado', async () => {
  const { mensajes } = await leerBandeja(bandejaCompleta);
  const c01 = mensajes.find((x) => x.idOrigen === 'chat:c01');
  assert.ok(c01, 'c01 leído');
  assert.equal(c01.canal, 'chat');
  assert.deepEqual(c01.hiloOrigen, ['chat:c00']);
  assert.equal(c01.cuerpo, 'Adjunto la imagen.');
  assert.equal(c01.recibidoEn, '2026-11-16T17:30:00.000Z');
  assert.ok(!('asunto' in c01), 'el chat no trae asunto');
  assert.deepEqual(c01.adjuntos, [{ nombre: 'captura.png', tipoMime: 'image/png', bytes: IMG.length, sha256: IMG_SHA }]);

  const c02 = mensajes.find((x) => x.idOrigen === 'chat:c02');
  assert.ok(c02, 'c02 leído');
  assert.deepEqual(c02.hiloOrigen, []);
  assert.deepEqual(c02.adjuntos, []);
});

test('CA-4: el autor del chat se traduce con directorio.json, en minúsculas', async () => {
  const { mensajes } = await leerBandeja(bandejaCompleta);
  const remitentes = Object.fromEntries(mensajes.filter((m) => m.canal === 'chat').map((m) => [m.idOrigen, m.remitente]));
  assert.deepEqual(remitentes, { 'chat:c01': 'laura.gomez@empresa.test', 'chat:c02': 'pedro.diaz@empresa.test' });
});

test('CA-5: autor desconocido, JSON roto y campos faltantes o mal tipados dan su motivo', async () => {
  const { errores } = await leerBandeja(bandejaCompleta);
  assert.deepEqual(
    errores.filter((e) => e.archivo.startsWith('chat/')),
    [
      { archivo: 'chat/c03.json', motivo: 'autor_desconocido' },
      { archivo: 'chat/c04.json', motivo: 'json_invalido' },
      { archivo: 'chat/c05.json', motivo: 'campo_faltante' },
      { archivo: 'chat/c06.json', motivo: 'campo_faltante' },
    ],
  );
});

test('CA-6: ruta inexistente, que no es carpeta o sin directorio.json lanza BandejaInvalida con la ruta', async () => {
  const inexistente = join(raiz, 'no-existe');
  const archivo = join(bandejaCompleta, 'directorio.json');
  const sinDirectorio = join(raiz, 'sin-directorio');
  await escribir(sinDirectorio, { 'correo/m01.eml': M01 });
  for (const ruta of [inexistente, archivo, sinDirectorio]) {
    await assert.rejects(leerBandeja(ruta), (e: unknown) => {
      assert.ok(e instanceof BandejaInvalida, ruta);
      assert.ok(e.message.includes(ruta), `el mensaje nombra ${ruta}`);
      return true;
    });
  }
});

test('CA-6: una bandeja sin correo/ ni chat/ da 0 mensajes y 0 errores', async () => {
  const vacia = join(raiz, 'vacia');
  await escribir(vacia, { 'directorio.json': JSON.stringify(DIRECTORIO) });
  assert.deepEqual(await leerBandeja(vacia), { mensajes: [], errores: [], esperado: null });
});

test('CA-7: los nombres de adjunto con rutas y caracteres de control salen saneados', async () => {
  const { mensajes } = await leerBandeja(bandejaCompleta);
  const nombres = mensajes.flatMap((m) => m.adjuntos.map((a) => a.nombre));
  assert.deepEqual(nombres.sort(), ['borrador.pdf', 'captura.png']);
});

test('CA-8: con un correo válido, uno sin From y un chat desconocido hay 1 mensaje y 2 errores con archivo relativo', async () => {
  const ruta = join(raiz, 'minima');
  await escribir(ruta, {
    'directorio.json': JSON.stringify(DIRECTORIO),
    'correo/m01.eml': M01,
    'correo/m03.eml': M03,
    'chat/c03.json': CHATS['c03.json'] as string,
  });
  const { mensajes, errores, esperado } = await leerBandeja(ruta);
  assert.deepEqual(mensajes.map((m) => m.idOrigen), ['m01@empresa.test']);
  assert.deepEqual(errores, [
    { archivo: 'correo/m03.eml', motivo: 'sin_remitente' },
    { archivo: 'chat/c03.json', motivo: 'autor_desconocido' },
  ]);
  assert.equal(esperado, null, 'sin esperado.json devuelve null');
});

test('CA-8: la bandeja completa lee 4 mensajes en orden (correo primero, alfabético), 7 errores y devuelve esperado.json', async () => {
  const { mensajes, errores, esperado } = await leerBandeja(bandejaCompleta);
  assert.deepEqual(mensajes.map((m) => m.idOrigen), ['m01@empresa.test', 'eml:m02.eml', 'chat:c01', 'chat:c02']);
  assert.deepEqual(errores, ESPERADO.erroresLectura);
  assert.deepEqual(esperado, ESPERADO);
});
