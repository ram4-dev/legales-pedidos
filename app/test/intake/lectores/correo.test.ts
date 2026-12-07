import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { leerCorreo, ErrorDeLectura } from '../../../src/intake/lectores/correo.ts';

const PDF = 'PDF ficticio 1234';
const PDF_B64 = Buffer.from(PDF).toString('base64');
const PDF_SHA = createHash('sha256').update(PDF).digest('hex');

function eml(cabeceras: string[], cuerpo = 'Hola, necesito un NDA.'): string {
  return [...cabeceras, '', cuerpo, ''].join('\r\n');
}

const BASE = [
  'From: "Laura Gómez" <Laura.Gomez@Empresa.TEST>',
  'To: legales@empresa.test',
  'Date: Mon, 16 Nov 2026 10:00:00 -0300',
  'Message-ID: <M01@empresa.test>',
  'Subject: =?UTF-8?Q?NDA_con_Acme?=',
  'MIME-Version: 1.0',
  'Content-Type: text/plain; charset=utf-8',
];

async function motivoDe(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    assert.ok(e instanceof ErrorDeLectura, 'debe lanzar ErrorDeLectura');
    return e.motivo;
  }
  assert.fail('no lanzó');
}

test('lee remitente, fecha, Message-ID, hilo, asunto, texto y adjunto con hash', async () => {
  const limite = 'LIMITE01';
  const crudo = [
    'From: "Laura Gómez" <Laura.Gomez@Empresa.TEST>',
    'To: legales@empresa.test',
    'Date: Mon, 16 Nov 2026 10:00:00 -0300',
    'Message-ID: <M01@empresa.test>',
    'In-Reply-To: <m00@empresa.test>',
    'References: <m00@empresa.test>  <mm@empresa.test>',
    'Subject: =?UTF-8?Q?NDA_con_Acme?=',
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${limite}"`,
    '',
    `--${limite}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Hola, necesito un NDA.',
    `--${limite}`,
    'Content-Type: application/pdf; name="../../x/evil.pdf"',
    'Content-Disposition: attachment; filename="../../x/evil.pdf"',
    'Content-Transfer-Encoding: base64',
    '',
    PDF_B64,
    `--${limite}--`,
    '',
  ].join('\r\n');

  const m = await leerCorreo('m01.eml', crudo);

  assert.deepEqual(m, {
    canal: 'correo',
    idOrigen: 'M01@empresa.test',
    hiloOrigen: ['m00@empresa.test', 'mm@empresa.test'],
    remitente: 'laura.gomez@empresa.test',
    recibidoEn: '2026-11-16T13:00:00.000Z',
    asunto: 'NDA con Acme',
    cuerpo: 'Hola, necesito un NDA.',
    adjuntos: [{ nombre: 'evil.pdf', tipoMime: 'application/pdf', sha256: PDF_SHA, bytes: PDF.length }],
  });
  assert.equal('content' in (m.adjuntos[0] ?? {}), false);
});

test('acepta el contenido como bytes y como texto', async () => {
  const crudo = eml(BASE);
  const deTexto = await leerCorreo('a.eml', crudo);
  const deBytes = await leerCorreo('a.eml', new TextEncoder().encode(crudo));
  assert.deepEqual(deBytes, deTexto);
});

test('sin asunto no trae la clave asunto', async () => {
  const m = await leerCorreo('a.eml', eml(BASE.filter((l) => !l.startsWith('Subject'))));
  assert.equal('asunto' in m, false);
  assert.equal(m.cuerpo.trim(), 'Hola, necesito un NDA.');
});

test('sin Message-ID usa eml:<archivo>', async () => {
  const m = await leerCorreo('m07.eml', eml(BASE.filter((l) => !l.startsWith('Message-ID'))));
  assert.equal(m.idOrigen, 'eml:m07.eml');
});

test('In-Reply-To con varios IDs y repetidos en References se deduplican', async () => {
  const m = await leerCorreo('a.eml', eml([...BASE, 'In-Reply-To: <a@empresa.test> <b@empresa.test>', 'References: <b@empresa.test> <c@empresa.test>']));
  assert.deepEqual(m.hiloOrigen, ['a@empresa.test', 'b@empresa.test', 'c@empresa.test']);
});

test('sin From lanza sin_remitente', async () => {
  const motivo = await motivoDe(leerCorreo('a.eml', eml(BASE.filter((l) => !l.startsWith('From')))));
  assert.equal(motivo, 'sin_remitente');
});

test('From de grupo o sin dirección lanza sin_remitente', async () => {
  const sinFrom = BASE.filter((l) => !l.startsWith('From'));
  assert.equal(await motivoDe(leerCorreo('a.eml', eml(['From: Equipo: a@empresa.test, b@empresa.test;', ...sinFrom]))), 'sin_remitente');
  assert.equal(await motivoDe(leerCorreo('a.eml', eml(['From: Laura', ...sinFrom]))), 'sin_remitente');
});

test('sin Date lanza sin_fecha', async () => {
  const motivo = await motivoDe(leerCorreo('a.eml', eml(BASE.filter((l) => !l.startsWith('Date')))));
  assert.equal(motivo, 'sin_fecha');
});

test('Date no parseable lanza sin_fecha', async () => {
  const cabeceras = BASE.map((l) => (l.startsWith('Date') ? 'Date: no es una fecha' : l));
  assert.equal(await motivoDe(leerCorreo('a.eml', eml(cabeceras))), 'sin_fecha');
});

test('un parser que falla lanza eml_invalido sin exponer el contenido', async () => {
  // 300 niveles de multipart anidado superan el máximo de postal-mime (EMAXNESTINGDEPTH).
  const niveles = 300;
  const lineas = ['From: laura.gomez@empresa.test', 'Date: Mon, 16 Nov 2026 10:00:00 -0300', 'MIME-Version: 1.0'];
  for (let i = 0; i < niveles; i += 1) {
    lineas.push(`Content-Type: multipart/mixed; boundary="b${i}"`, '', `--b${i}`);
  }
  lineas.push('Content-Type: text/plain', '', 'x');
  try {
    await leerCorreo('hondo.eml', lineas.join('\r\n'));
    assert.fail('no lanzó');
  } catch (e) {
    assert.ok(e instanceof ErrorDeLectura);
    assert.equal(e.motivo, 'eml_invalido');
    assert.equal(e.message, 'eml_invalido');
  }
});

test('IDs separados por comas en In-Reply-To y References se parten', async () => {
  const m = await leerCorreo('a.eml', eml([...BASE, 'In-Reply-To: <a@x>,<b@x>', 'References: <b@x>, <c@x>']));
  assert.deepEqual(m.hiloOrigen, ['a@x', 'b@x', 'c@x']);
});
