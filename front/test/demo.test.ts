import test from 'node:test';
import assert from 'node:assert/strict';
import { asignados, enTablero, json, levantar, pedir, tablero } from './ayudas.ts';

const NO_ENCONTRADO = '{"error":"no encontrado"}';
const lista = async (puerto: number, xUser = 'irene'): ReturnType<typeof pedir> => pedir(puerto, { ruta: '/api/simulador/demo', xUser });
const cargar = (puerto: number, cuerpo: unknown, xUser = 'irene'): ReturnType<typeof pedir> =>
  pedir(puerto, { metodo: 'POST', ruta: '/api/simulador/demo', xUser, cuerpo });

test('CA-F9: la lista tiene 20 archivos con canal, en orden, sin asuntos ni cuerpos', async () => {
  const s = await levantar();
  try {
    const r = await lista(s.puerto);
    assert.equal(r.status, 200);
    const archivos = JSON.parse(r.texto) as { archivo: string; canal: string; caso: string }[];
    assert.equal(archivos.length, 20);
    for (const a of archivos) assert.deepEqual(Object.keys(a).sort(), ['archivo', 'canal', 'caso']);
    // Cada archivo dice qué caso prueba; nunca su asunto ni su texto.
    assert.equal(new Set(archivos.map((a) => a.caso)).size, 20);
    assert.deepEqual(archivos[0], { archivo: 'correo/m01.eml', canal: 'correo', caso: 'NDA completo (Laura)' });
    assert.equal(archivos[11]?.archivo, 'correo/m12.eml');
    assert.deepEqual([archivos[12]?.archivo, archivos[12]?.canal], ['chat/c01.json', 'chat']);
    assert.equal(archivos[19]?.archivo, 'chat/c08.json');
    assert.doesNotMatch(r.texto, /@|asunto|cuerpo|Acme|Beta|Gamma|Delta|Omega/);
  } finally { await s.cerrar(); }
});

test('CA-F9: sin identidad válida, la lista y la carga dan el 404 único', async () => {
  const s = await levantar();
  try {
    const sin = await pedir(s.puerto, { ruta: '/api/simulador/demo' });
    assert.equal(sin.status, 404);
    assert.equal(sin.texto, NO_ENCONTRADO);
    const post = await pedir(s.puerto, { metodo: 'POST', ruta: '/api/simulador/demo', cuerpo: {} });
    assert.equal(post.status, 404);
    assert.equal(post.texto, NO_ENCONTRADO);
  } finally { await s.cerrar(); }
});

test('CA-F9: un archivo se procesa con su remitente original y repetido da repetidos 1', async () => {
  const s = await levantar();
  try {
    const a = await cargar(s.puerto, { archivo: 'correo/m01.eml' });
    assert.equal(a.status, 200);
    assert.deepEqual(json(a), { procesados: 1, repetidos: 0, errores: 0 });
    // Lo manda Irene, pero queda a nombre de su remitente original.
    assert.equal((await pedir(s.puerto, { ruta: '/api/simulador/enviados', xUser: 'irene' })).texto, '[]');
    let dueños = 0;
    for (const u of ['laura', 'ana', 'sofia', 'martin', 'diego']) {
      const e = JSON.parse((await pedir(s.puerto, { ruta: '/api/simulador/enviados', xUser: u })).texto) as { mensaje: string; canal: string }[];
      dueños += e.length;
      if (e.length > 0) assert.deepEqual(e.map((x) => [x.mensaje, x.canal]), [['m-1', 'correo']]);
    }
    assert.equal(dueños, 1);
    const b = await cargar(s.puerto, { archivo: 'correo/m01.eml' });
    assert.deepEqual(json(b), { procesados: 0, repetidos: 1, errores: 0 });
    assert.equal(await enTablero(s.puerto), 1);
  } finally { await s.cerrar(); }
});

test('CA-F9: el archivo con autor desconocido cuenta como error de lectura', async () => {
  const s = await levantar();
  try {
    assert.deepEqual(json(await cargar(s.puerto, { archivo: 'chat/c08.json' })), { procesados: 0, repetidos: 0, errores: 1 });
  } finally { await s.cerrar(); }
});

test('CA-F9: archivos fuera de la lista dan el 404 único y no procesan nada', async () => {
  const s = await levantar();
  try {
    for (const archivo of ['../directorio.json', '/etc/passwd', 'correo/x.eml', 'correo/../directorio.json', 'directorio.json', 'correo/m01.eml/', 'CORREO/m01.eml', '']) {
      const r = await cargar(s.puerto, { archivo });
      assert.equal(r.status, 404, archivo);
      assert.equal(r.texto, NO_ENCONTRADO);
    }
    assert.equal(await enTablero(s.puerto), 0);
  } finally { await s.cerrar(); }
});

test('CA-F9: un archivo que no es texto o un cuerpo mal formado da 400 json_invalido', async () => {
  const s = await levantar();
  try {
    for (const cuerpo of [{ archivo: 5 }, [], 'x']) {
      const r = await cargar(s.puerto, cuerpo);
      assert.equal(r.status, 400, JSON.stringify(cuerpo));
      assert.deepEqual(json(r), { clase: 'error', error: 'json_invalido' });
    }
  } finally { await s.cerrar(); }
});

test('CA-F10: cargar todo da 19 procesados y 1 error, 11 pedidos y 9 asignados por el despacho; la segunda carga da 19 repetidos', async () => {
  const s = await levantar();
  try {
    const a = await cargar(s.puerto, {});
    assert.equal(a.status, 200);
    assert.deepEqual(json(a), { procesados: 19, repetidos: 0, errores: 1 });
    const t = await tablero(s.puerto, 'carla');
    const porPersona = await asignados(s.puerto);
    // Plantilla tiene 5 y dos personas: el despacho reparte 3 y 2. Redacción y revisión especializada tienen una cada una.
    assert.deepEqual(Object.fromEntries(Object.entries(porPersona).map(([k, v]) => [k, v.length])), { carla: 3, pablo: 2, julia: 2, tomas: 2 });
    assert.equal(t.incompletos.length, 2);
    const ids = [...t.incompletos.map((f) => f.id), ...Object.values(porPersona).flat()].sort();
    assert.equal(ids.length, 11);
    assert.deepEqual(ids, Array.from({ length: 11 }, (_, i) => `P-${String(i + 1).padStart(4, '0')}`));

    const b = await cargar(s.puerto, {});
    assert.deepEqual(json(b), { procesados: 0, repetidos: 19, errores: 1 });
    assert.deepEqual(await tablero(s.puerto, 'carla'), t);
    assert.deepEqual(await asignados(s.puerto), porPersona);
  } finally { await s.cerrar(); }
});

test('CA-F10: los pedidos cargados son de su remitente: Laura los ve en «mis pedidos» y Beto no', async () => {
  const s = await levantar();
  try {
    await cargar(s.puerto, {});
    const laura = JSON.parse((await pedir(s.puerto, { ruta: '/api/mis-pedidos', xUser: 'laura' })).texto) as string[];
    assert.equal(laura.length, 3);
    assert.equal((await pedir(s.puerto, { ruta: '/api/mis-pedidos', xUser: 'beto' })).texto, '[]');
    assert.equal((await pedir(s.puerto, { ruta: '/api/mis-pedidos', xUser: 'irene' })).texto, '[]');
  } finally { await s.cerrar(); }
});
