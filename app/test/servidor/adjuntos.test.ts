import test from 'node:test';
import assert from 'node:assert/strict';
import { USUARIOS } from '../../src/contrato/index.ts';
import { asignados, levantar, levantarConPermisos, mandar, pedir } from './ayudas.ts';

const NO_ENCONTRADO = '{"error":"no encontrado"}';
const b64 = (t: string): string => Buffer.from(t).toString('base64');
const responsableDe = async (puerto: number, id: string): Promise<string> =>
  Object.entries(await asignados(puerto)).find(([, ids]) => ids.includes(id))?.[0] ?? '';
const avisos = async (puerto: number, u: string): Promise<Record<string, unknown>[]> =>
  JSON.parse((await pedir(puerto, { ruta: '/api/notificaciones', xUser: u })).texto) as Record<string, unknown>[];

test('adjuntos: el documento que manda el solicitante lo descarga solo quien tomó el pedido', async () => {
  const s = await levantarConPermisos();
  try {
    const r = await mandar(s.puerto, 'laura', {
      canal: 'correo', asunto: 'Revisión', cuerpo: 'Necesito revisar este contrato.\nContraparte: Delta SA\nPropósito: renovar el servicio',
      adjuntos: [{ nombre: 'contrato-delta.txt', tipoMime: 'text/plain', base64: b64('contrato ficticio de Delta') }],
    });
    assert.equal(r.status, 200);
    const id = r.json['pedidoId'] ?? '';
    const quien = await responsableDe(s.puerto, id);
    assert.notEqual(quien, '');
    const detalle = JSON.parse((await pedir(s.permisos, { ruta: `/pedidos/${id}`, xUser: quien })).texto) as { adjuntos: { nombre: string }[] };
    assert.deepEqual(detalle.adjuntos.map((a) => a.nombre), ['contrato-delta.txt']);
    const ok = await pedir(s.puerto, { ruta: `/api/adjuntos/${id}/0`, xUser: quien });
    assert.equal(ok.status, 200);
    assert.equal(ok.texto, 'contrato ficticio de Delta');
    assert.equal(ok.cabeceras['content-type'], 'application/octet-stream');
    assert.match(String(ok.cabeceras['content-disposition']), /^attachment; filename="contrato-delta.txt"/);
    for (const u of [...USUARIOS.map((x) => x.id).filter((x) => x !== quien), undefined]) {
      const no = await pedir(s.puerto, u === undefined ? { ruta: `/api/adjuntos/${id}/0` } : { ruta: `/api/adjuntos/${id}/0`, xUser: u });
      assert.equal(no.texto, NO_ENCONTRADO, String(u));
    }
    assert.equal((await pedir(s.puerto, { ruta: `/api/adjuntos/${id}/1`, xUser: quien })).texto, NO_ENCONTRADO);
  } finally { await s.cerrar(); }
});

test('adjuntos: vacío da 400, más de 1 MB da 413, más de 5 o mal formados dan 400, y no se crea nada', async () => {
  const s = await levantar();
  try {
    const con = (adjuntos: unknown) => mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: 'Revisen esto', adjuntos });
    assert.deepEqual((await con([{ nombre: 'a.txt', base64: '' }])).json, { clase: 'error', error: 'contenido_vacio' });
    assert.equal((await con([{ nombre: 'a.bin', base64: Buffer.alloc(1024 * 1024 + 1).toString('base64') }])).status, 413);
    const uno = { nombre: 'a.txt', base64: b64('x') };
    for (const malo of [[uno, uno, uno, uno, uno, uno], [{ nombre: 5, base64: b64('x') }], [{ nombre: 'a', base64: '%%%' }], 'a', [null]]) {
      assert.deepEqual((await con(malo)).json, { clase: 'error', error: 'json_invalido' }, JSON.stringify(malo).slice(0, 40));
    }
    assert.equal((await pedir(s.puerto, { ruta: '/api/mis-pedidos', xUser: 'laura' })).texto, '[]');
  } finally { await s.cerrar(); }
});

test('adjuntos: el de un archivo de la demo también se descarga', async () => {
  const s = await levantar();
  try {
    const r = await pedir(s.puerto, { metodo: 'POST', ruta: '/api/simulador/demo', xUser: 'irene', cuerpo: { archivo: 'correo/m03.eml' } });
    assert.equal(r.status, 200);
    const enviados = JSON.parse((await pedir(s.puerto, { ruta: '/api/simulador/enviados', xUser: 'diego' })).texto) as { pedidoId: string }[];
    const id = enviados[0]?.pedidoId ?? '';
    const quien = await responsableDe(s.puerto, id);
    const d = await pedir(s.puerto, { ruta: `/api/adjuntos/${id}/0`, xUser: quien });
    assert.equal(d.status, 200);
    assert.ok(d.texto.length > 0);
  } finally { await s.cerrar(); }
});

test('buzón: cada uno lee el texto de sus mensajes, también los de la demo; nadie más', async () => {
  const s = await levantar();
  try {
    const a = await mandar(s.puerto, 'laura', {
      canal: 'correo', asunto: 'Pedido de NDA', cuerpo: 'Necesito un NDA',
      adjuntos: [{ nombre: 'borrador.txt', base64: b64('x') }],
    });
    const m = a.json['mensaje'] ?? '';
    const propio = await pedir(s.puerto, { ruta: `/api/simulador/enviados/${m}`, xUser: 'laura' });
    assert.equal(propio.status, 200);
    assert.equal(propio.cabeceras['content-type'], 'text/plain; charset=utf-8');
    assert.equal(propio.texto, 'Asunto: Pedido de NDA\nAdjuntos: borrador.txt\n\nNecesito un NDA');
    for (const u of USUARIOS.map((x) => x.id).filter((x) => x !== 'laura')) {
      assert.equal((await pedir(s.puerto, { ruta: `/api/simulador/enviados/${m}`, xUser: u })).texto, NO_ENCONTRADO, u);
    }
    assert.equal((await pedir(s.puerto, { ruta: '/api/simulador/enviados/m-99', xUser: 'laura' })).texto, NO_ENCONTRADO);
    await pedir(s.puerto, { metodo: 'POST', ruta: '/api/simulador/demo', xUser: 'irene', cuerpo: { archivo: 'chat/c04.json' } });
    const deDemo = (JSON.parse((await pedir(s.puerto, { ruta: '/api/simulador/enviados', xUser: 'martin' })).texto) as { mensaje: string }[])[0]?.mensaje ?? '';
    const t = await pedir(s.puerto, { ruta: `/api/simulador/enviados/${deDemo}`, xUser: 'martin' });
    assert.equal(t.texto, '\n\nNecesito un NDA, ¿me ayudan?');
  } finally { await s.cerrar(); }
});

test('repregunta: si la respuesta a un pedido de datos no completa nada, Legales vuelve a pedirlo en el mismo hilo', async () => {
  const s = await levantar();
  try {
    const a = await mandar(s.puerto, 'martin', { canal: 'correo', cuerpo: 'Hola, necesito ayuda con un contrato nuevo de Rosario' });
    const id = a.json['pedidoId'] ?? '';
    await mandar(s.puerto, 'martin', { canal: 'correo', cuerpo: 'Es un contrato', respondeA: a.json['mensaje'] });
    const deDatos = (await avisos(s.puerto, 'martin')).filter((n) => n['motivo'] === 'faltan_datos');
    assert.deepEqual(deDatos.map((n) => [n['pedidoId'], n['faltan'], n['reiterado'] ?? false, n['respondido'], n['canal']]), [
      [id, ['tipo'], false, true, 'correo'],
      [id, ['tipo'], true, false, 'correo'],
    ]);
    assert.equal(deDatos[1]?.['titulo'], `${id}: todavía faltan datos`);
    assert.match(String(deDatos[1]?.['mensaje']), /^Recibimos tu respuesta, pero para avanzar con P-\d+ todavía nos falta:\n- Qué es:/);
    // Una respuesta que sí completa no repregunta.
    await mandar(s.puerto, 'martin', { canal: 'correo', cuerpo: 'Es un NDA', respondeA: a.json['mensaje'] });
    assert.equal((await avisos(s.puerto, 'martin')).filter((n) => n['reiterado'] === true).length, 1);
    // Irene ve la repregunta en la bandeja de salida.
    assert.equal((await avisos(s.puerto, 'irene')).filter((n) => n['reiterado'] === true).length, 1);
  } finally { await s.cerrar(); }
});
