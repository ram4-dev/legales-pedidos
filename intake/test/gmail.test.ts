import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eml } from './ayudas.ts';
import { BuzonFalso } from './buzon-falso.ts';
import { abrirStore } from '../src/store.ts';
import type { Store, Tanda } from '../src/store.ts';
import { FUENTE, ImportacionConCursor, sincronizar } from '../src/fuentes/gmail.ts';
import type { Destino } from '../src/fuentes/gmail.ts';

const CORREOS_DEMO = fileURLToPath(new URL('../fixtures/bandeja-demo/correo/', import.meta.url));
const demo = () => readdirSync(CORREOS_DEMO).filter((a) => a.endsWith('.eml')).sort()
  .map((a) => ({ id: a.replace('.eml', ''), contenido: readFileSync(join(CORREOS_DEMO, a)) }));

const correo = (id: string, hora = '10:00', de = 'laura.gomez@empresa.test') => eml(
  [`From: ${de}`, 'To: legales@empresa.test', `Date: Mon, 16 Nov 2026 ${hora}:00 +0000`, `Message-ID: <${id}@empresa.test>`, 'Subject: NDA con Acme Logistica S.A.'],
  'Necesito un NDA con Acme Logistica S.A. para evaluar la integracion del sistema de envios.');
const roto = eml(['To: legales@empresa.test', 'Date: Mon, 16 Nov 2026 11:00:00 +0000', 'Message-ID: <roto@empresa.test>', 'Subject: Clausula reservada de prueba'],
  'Texto reservado del mail ilegible de prueba');   // sin From => sin_remitente

async function conStore(fn: (store: Store) => Promise<void>): Promise<void> {
  const tmp = mkdtempSync(join(tmpdir(), 'gmail-'));
  const store = abrirStore(join(tmp, 'b.sqlite'));
  try {
    await fn(store);
  } finally {
    store.cerrar();
    rmSync(tmp, { recursive: true, force: true });
  }
}

function espia(store: Store): { destino: Destino; tandas: Tanda[] } {
  const tandas: Tanda[] = [];
  return {
    tandas,
    destino: { leerCursor: (f) => store.leerCursor(f), procesarNuevos: (t) => { tandas.push(t); return store.procesarNuevos(t); } },
  };
}

const clases = (entradas: { clase: string }[], clase: string) => entradas.filter((e) => e.clase === clase).length;

test('CA-G9: primera corrida sin cursor guarda el historyId actual y no lee mensajes', async () => {
  await conStore(async (store) => {
    const buzon = new BuzonFalso();
    buzon.agregar('a', correo('a'));
    buzon.agregar('b', correo('b', '10:05'));
    const inf = await sincronizar(buzon, store);
    assert.equal(store.leerCursor(FUENTE), '1002');
    assert.deepEqual(buzon.llamadas.filter((l) => l.startsWith('get ')), []);
    assert.deepEqual(inf, { modo: 'inicial', desde: null, hasta: '1002', omitidos: 0, hayMas: false, entradas: [] });
    assert.equal(store.leerResultado().pedidos.length, 0);
  });
});

test('CA-G10: con cursor recorre todas las páginas y guarda mensajes y cursor en una sola tanda', async () => {
  await conStore(async (store) => {
    const buzon = new BuzonFalso();
    await sincronizar(buzon, store);
    buzon.porPagina = 2;
    buzon.agregar('a', correo('a', '10:00'));
    buzon.agregar('b', correo('b', '10:05', 'martin.ruiz@empresa.test'));
    buzon.agregar('c', correo('c', '10:10', 'sofia.paz@empresa.test'));
    buzon.llamadas.length = 0;
    const { destino, tandas } = espia(store);
    const inf = await sincronizar(buzon, destino);
    assert.deepEqual(buzon.llamadas.filter((l) => l.startsWith('history ')), ['history 1000 -', 'history 1000 2']);
    assert.equal(tandas.length, 1);
    assert.equal(tandas[0]?.mensajes.length, 3);
    assert.deepEqual(tandas[0]?.cursores, { [FUENTE]: '1003' });
    assert.equal(store.leerCursor(FUENTE), '1003');
    assert.equal(inf.modo, 'incremental');
    assert.equal(inf.desde, '1000');
    assert.equal(inf.hasta, '1003');
    assert.equal(clases(inf.entradas, 'procesado'), 3);
    assert.equal(inf.entradas.length, 3);
  });
});

test('CA-G10: sin novedades no escribe; si solo avanzó el historyId guarda el cursor', async () => {
  await conStore(async (store) => {
    const buzon = new BuzonFalso();
    await sincronizar(buzon, store);
    buzon.agregar('a', correo('a'));
    await sincronizar(buzon, store);

    const quieto = espia(store);
    const sinNada = await sincronizar(buzon, quieto.destino);
    assert.equal(quieto.tandas.length, 0);
    assert.equal(sinNada.desde, sinNada.hasta);
    assert.equal(sinNada.hasta, '1001');
    assert.deepEqual(sinNada.entradas, []);
    assert.equal(sinNada.omitidos, 0);

    buzon.agregar('env', correo('env'), ['SENT']);
    const avanza = espia(store);
    const soloCursor = await sincronizar(buzon, avanza.destino);
    assert.equal(avanza.tandas.length, 1);
    assert.deepEqual(avanza.tandas[0]?.mensajes, []);
    assert.deepEqual(avanza.tandas[0]?.cursores, { [FUENTE]: '1002' });
    assert.equal(store.leerCursor(FUENTE), '1002');
    assert.equal(soloCursor.omitidos, 1);
    assert.deepEqual(soloCursor.entradas, []);
  });
});

test('CA-G11: solo se leen mensajes con INBOX; enviados, spam, papelera y borrados cuentan como omitidos y un id repetido se pide una vez', async () => {
  await conStore(async (store) => {
    const buzon = new BuzonFalso();
    await sincronizar(buzon, store);
    buzon.agregar('env', correo('env', '10:00'), ['SENT']);
    buzon.agregar('spam', correo('spam', '10:01'), ['SPAM']);
    buzon.agregar('papelera', correo('papelera', '10:02'), ['TRASH']);
    buzon.agregar('borrado', correo('borrado', '10:03'));
    buzon.borrar('borrado');
    buzon.agregar('ok', correo('ok', '10:04'), ['UNREAD']);
    buzon.etiquetar('ok', ['INBOX', 'UNREAD']);
    buzon.llamadas.length = 0;
    const inf = await sincronizar(buzon, store);
    assert.equal(inf.omitidos, 4);
    assert.equal(clases(inf.entradas, 'procesado'), 1);
    assert.equal(inf.entradas.length, 1);
    assert.deepEqual(inf.entradas[0], { clase: 'procesado', idOrigen: 'ok@empresa.test', pedidoId: 'P-0001' });
    assert.equal(buzon.llamadas.filter((l) => l === 'get ok').length, 1);
    assert.deepEqual(store.leerErroresLectura(), []);
  });
});

test('CA-G12: con el historyId vencido resincroniza los 500 más recientes con el historyId tomado antes de listar', async () => {
  await conStore(async (store) => {
    const buzon = new BuzonFalso();
    await sincronizar(buzon, store);
    for (const c of demo()) buzon.agregar(c.id, c.contenido);
    const previa = await sincronizar(buzon, store);
    assert.equal(clases(previa.entradas, 'procesado'), 12);

    buzon.agregar('nuevo', correo('nuevo', '18:00', 'tomas.rios@empresa.test'));
    buzon.agregar('roto', roto);
    buzon.minimoValido = 99999;
    buzon.llamadas.length = 0;
    const inf = await sincronizar(buzon, store);
    assert.equal(inf.modo, 'resincronizacion');
    assert.equal(inf.desde, '1012');
    assert.equal(clases(inf.entradas, 'ya_procesado'), 12);
    assert.equal(clases(inf.entradas, 'procesado'), 1);
    assert.equal(clases(inf.entradas, 'error'), 1);
    assert.equal(inf.hayMas, false);
    const perfil = buzon.llamadas.indexOf('profile');
    const lista = buzon.llamadas.indexOf('list 500');
    assert.ok(perfil >= 0 && lista > perfil, `orden de llamadas: ${buzon.llamadas.join(', ')}`);
    assert.equal(inf.hasta, '1014');
    assert.equal(store.leerCursor(FUENTE), '1014');
  });
});

test('CA-G13: --importar sin cursor lee los n más recientes e informa el tope; con cursor lanza ImportacionConCursor sin llamar a Gmail', async () => {
  await conStore(async (store) => {
    const buzon = new BuzonFalso();
    buzon.agregar('a', correo('a', '10:00'));
    buzon.agregar('b', correo('b', '10:05', 'martin.ruiz@empresa.test'));
    buzon.agregar('c', correo('c', '10:10', 'sofia.paz@empresa.test'));
    const inf = await sincronizar(buzon, store, { importar: 2 });
    assert.equal(inf.modo, 'importacion');
    assert.equal(inf.desde, null);
    assert.equal(inf.hayMas, true);
    assert.deepEqual(buzon.llamadas, ['profile', 'list 2', 'get c', 'get b']);
    assert.deepEqual(inf.entradas.map((e) => e.clase === 'procesado' && e.idOrigen).sort(), ['b@empresa.test', 'c@empresa.test']);
    assert.equal(inf.hasta, '1003');
    assert.equal(store.leerCursor(FUENTE), '1003');

    buzon.llamadas.length = 0;
    await assert.rejects(sincronizar(buzon, store, { importar: 2 }), ImportacionConCursor);
    assert.deepEqual(buzon.llamadas, []);
    assert.equal(store.leerCursor(FUENTE), '1003');
  });
});

test('CA-G14: un mail ilegible queda como error gmail:<id> y el cursor avanza; sin Message-ID el idOrigen es eml:gmail:<id>', async () => {
  await conStore(async (store) => {
    const buzon = new BuzonFalso();
    await sincronizar(buzon, store);
    buzon.agregar('roto', roto);
    const inf = await sincronizar(buzon, store);
    assert.deepEqual(store.leerErroresLectura(), [{ archivo: 'gmail:roto', motivo: 'sin_remitente' }]);
    assert.deepEqual(inf.entradas, [{ clase: 'error', archivo: 'gmail:roto', motivo: 'sin_remitente' }]);
    assert.equal(store.leerCursor(FUENTE), '1001');

    buzon.agregar('sinid', eml(['From: laura.gomez@empresa.test', 'To: legales@empresa.test', 'Date: Mon, 16 Nov 2026 12:00:00 +0000', 'Subject: Consulta de prueba'],
      'Consulta sobre un contrato de prueba.'));
    const sinId = await sincronizar(buzon, store);
    assert.equal(sinId.entradas.length, 1);
    assert.equal(sinId.entradas[0]?.clase === 'procesado' && sinId.entradas[0].idOrigen, 'eml:gmail:sinid');

    let conRelleno = correo('pad', '13:00', 'martin.ruiz@empresa.test');
    while (Buffer.byteLength(conRelleno) % 3 === 0) conRelleno += ' ';
    buzon.agregar('pad', conRelleno, ['INBOX'], { padding: true });
    assert.ok((await buzon.mensajeRaw('pad'))?.raw.endsWith('='));
    const pad = await sincronizar(buzon, store);
    assert.deepEqual(pad.entradas.map((e) => e.clase === 'procesado' && e.idOrigen), ['pad@empresa.test']);
  });
});

test('CA-G15: un mail que vuelve a aparecer da ya_procesado y no cambia el resultado', async () => {
  await conStore(async (store) => {
    const buzon = new BuzonFalso();
    await sincronizar(buzon, store);
    buzon.agregar('a', correo('a'));
    await sincronizar(buzon, store);
    const antes = JSON.stringify(store.leerResultado());
    buzon.etiquetar('a', ['INBOX']);
    const inf = await sincronizar(buzon, store);
    assert.deepEqual(inf.entradas, [{ clase: 'ya_procesado', idOrigen: 'a@empresa.test' }]);
    assert.equal(JSON.stringify(store.leerResultado()), antes);
    assert.equal(store.leerCursor(FUENTE), '1002');
  });
});

test('CA-G16: un fallo a mitad de la tanda no guarda nada ni mueve el cursor y la corrida siguiente guarda todo', async () => {
  await conStore(async (store) => {
    const buzon = new BuzonFalso();
    await sincronizar(buzon, store);
    const correos = demo();
    for (const c of correos) buzon.agregar(c.id, c.contenido);
    buzon.fallarEn = correos[6]?.id ?? null;
    const errores = JSON.stringify(store.leerErroresLectura());
    await assert.rejects(sincronizar(buzon, store), /fallo de prueba/);
    assert.equal(store.leerCursor(FUENTE), '1000');
    assert.equal(store.leerResultado().pedidos.length, 0);
    assert.equal(JSON.stringify(store.leerErroresLectura()), errores);

    buzon.fallarEn = null;
    const inf = await sincronizar(buzon, store);
    assert.equal(clases(inf.entradas, 'procesado'), 12);
    assert.equal(store.leerCursor(FUENTE), '1012');
    assert.ok(store.leerResultado().pedidos.length > 0);
  });
});
