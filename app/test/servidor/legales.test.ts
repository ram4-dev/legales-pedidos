import test from 'node:test';
import assert from 'node:assert/strict';
import { T_INC, T_RESP, accion, asignados, flujoBasico, json, levantar, levantarConPermisos, mandar, pedir, subir, tablero } from './ayudas.ts';

const NO_ENCONTRADO = '{"error":"no encontrado"}';
// Entradas de auditoría del Gestor sobre un pedido, vistas como Irene.
async function delGestor(puerto: number, pedidoId: string): Promise<{ accion: string; quien: { id?: string } }[]> {
  const r = await pedir(puerto, { ruta: `/api/auditoria?pedidoId=${pedidoId}`, xUser: 'irene' });
  return (JSON.parse(r.texto) as { origen: string; accion: string; quien: { id?: string } }[]).filter((e) => e.origen === 'gestor');
}

const COMPLETO = 'Necesito un NDA con Zeta SA para evaluar compras';

async function pedidoEnPlantilla(puerto: number): Promise<string> {
  const r = await mandar(puerto, 'laura', { canal: 'chat', cuerpo: T_INC });
  await mandar(puerto, 'laura', { canal: 'chat', cuerpo: T_RESP, respondeA: r.json['mensaje'] });
  return r.json['pedidoId'] ?? '';
}

test('CA-F13: el tablero vacío tiene incompletos y asignados, sin colas', async () => {
  const s = await levantar();
  try {
    assert.deepEqual(await tablero(s.puerto, 'carla'), { incompletos: [], mios: [] });
  } finally { await s.cerrar(); }
});

test('CA-F12: incompletos y asignados con filas de claves exactas, sin contenido ni adjuntos', async () => {
  const s = await levantar();
  try {
    const inc = (await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_INC })).json['pedidoId'];
    const comp = (await mandar(s.puerto, 'ana', { canal: 'chat', cuerpo: COMPLETO })).json['pedidoId'];
    const t = await tablero(s.puerto, 'pablo');
    assert.deepEqual(t.incompletos, [{ id: inc, tipo: 'nda', estado: 'incompleto', responsable: null, falta: ['contraparte', 'proposito'] }]);
    assert.deepEqual(t.mios, []);
    assert.deepEqual((await tablero(s.puerto, 'carla')).mios, [{ id: comp, tipo: 'nda', estado: 'en_plantilla', responsable: 'carla', falta: [] }]);
    assert.doesNotMatch(JSON.stringify(t), /contenido|adjuntos|Zeta|campos/);
    // Al completarse en el hilo, sale de «Incompletos» y el despacho se lo asigna a Pablo, que tiene menos carga.
    await mandar(s.puerto, 'laura', { canal: 'chat', cuerpo: T_RESP, respondeA: 'm-1' });
    const t2 = await tablero(s.puerto, 'pablo');
    assert.deepEqual(t2.incompletos, []);
    assert.deepEqual(t2.mios.map((f) => f.id), [inc]);
  } finally { await s.cerrar(); }
});

test('CA-F14: el despacho asigna el pedido a Carla con un solo «tomado»; tomar ya no es una acción de Legales', async () => {
  const s = await levantarConPermisos();
  try {
    const id = await pedidoEnPlantilla(s.puerto);
    assert.deepEqual((await tablero(s.puerto, 'carla')).mios, [{ id, tipo: 'nda', estado: 'en_plantilla', responsable: 'carla', falta: [] }]);
    for (const u of ['carla', 'pablo', 'julia']) {
      const r = await accion(s.puerto, u, `r-${u}`, 'tomar', id);
      assert.equal(r.status, 400, u);
      assert.deepEqual(json(r), { clase: 'error', error: 'json_invalido' });
    }
    // Un solo «tomado», a nombre de Carla: lo pidió el despacho.
    const tomados = (await delGestor(s.puerto, id)).filter((e) => e.accion === 'tomado');
    assert.equal(tomados.length, 1);
    assert.equal(tomados[0]?.quien.id, 'carla');
    assert.deepEqual(await asignados(s.puerto), { carla: [id], pablo: [], julia: [], tomas: [] });
  } finally { await s.cerrar(); }
});

test('CA-F15: escalar lo pasa a revisión especializada y el despacho se lo asigna a Tomás; el mismo requestId no repite', async () => {
  const s = await levantarConPermisos();
  try {
    const id = await pedidoEnPlantilla(s.puerto);
    assert.equal((await accion(s.puerto, 'carla', 'e-2', 'escalar', id)).status, 200);
    assert.deepEqual((await tablero(s.puerto, 'tomas')).mios, [{ id, tipo: 'nda', estado: 'en_revision_especializada', responsable: 'tomas', falta: [] }]);
    assert.deepEqual((await tablero(s.puerto, 'carla')).mios, []);
    const repetido = await accion(s.puerto, 'carla', 'e-2', 'escalar', id);
    assert.equal(repetido.status, 200);
    assert.deepEqual(json(repetido), { clase: 'sin_cambio' });
    const reusado = await accion(s.puerto, 'carla', 'e-2', 'marcar_listo', id);
    assert.equal(reusado.status, 409);
    assert.equal(json(reusado)['error'], 'request_id_reusado');
    const fuera = await accion(s.puerto, 'tomas', 'e-4', 'escalar', id);
    assert.equal(fuera.status, 409);
    assert.deepEqual(json(fuera), { clase: 'error', error: 'transicion_invalida', estado: 'en_revision_especializada', comando: 'escalar' });
    assert.deepEqual((await delGestor(s.puerto, id)).filter((e) => e.accion === 'tomado').map((e) => e.quien.id), ['carla', 'tomas']);
  } finally { await s.cerrar(); }
});

test('CA-F16: versiones 1 y 2, vacío 400, más de 1 MiB 413, no responsable 409 y el repositorio no guarda de más', async () => {
  const s = await levantarConPermisos();
  try {
    const id = await pedidoEnPlantilla(s.puerto);
    const v1 = await subir(s.puerto, 'carla', 'v-1', id, 'uno');
    assert.equal(v1.status, 200);
    assert.deepEqual(json(v1), { clase: 'aplicado', version: 1 });
    assert.deepEqual(json(await subir(s.puerto, 'carla', 'v-2', id, 'dos dos')), { clase: 'aplicado', version: 2 });
    assert.deepEqual(json(await subir(s.puerto, 'carla', 'v-2', id, 'dos dos')), { clase: 'sin_cambio' });

    const vacio = await subir(s.puerto, 'carla', 'v-3', id, '');
    assert.equal(vacio.status, 400);
    assert.equal(json(vacio)['error'], 'contenido_vacio');
    const exacto = await subir(s.puerto, 'carla', 'v-4', id, new Uint8Array(1024 * 1024).fill(65));
    assert.equal(exacto.status, 200);
    assert.equal(json(exacto)['version'], 3);
    const grande = await subir(s.puerto, 'carla', 'v-5', id, new Uint8Array(1024 * 1024 + 1).fill(65));
    assert.equal(grande.status, 413);
    assert.deepEqual(json(grande), { clase: 'error', error: 'muy_grande' });
    const enorme = await subir(s.puerto, 'carla', 'v-6', id, new Uint8Array(1_200_000).fill(65));
    assert.equal(enorme.status, 413);

    const ajena = await subir(s.puerto, 'pablo', 'v-7', id, 'de Pablo');
    assert.equal(ajena.status, 409);
    assert.equal(json(ajena)['error'], 'no_es_responsable');

    const detalle = json(await pedir(s.permisos, { ruta: `/pedidos/${id}`, xUser: 'carla' }));
    const versiones = (detalle['contenido'] as { versiones: { version: number; bytes: number; subidoPor: string }[] }).versiones;
    assert.deepEqual(versiones.map((v) => [v.version, v.subidoPor]), [[1, 'carla'], [2, 'carla'], [3, 'carla']]);
  } finally { await s.cerrar(); }
});

test('CA-F16: base64 inválido y cuerpo mal formado dan 400 json_invalido', async () => {
  const s = await levantar();
  try {
    const id = await pedidoEnPlantilla(s.puerto);
    for (const cuerpo of [
      { requestId: 'b-1', pedidoId: id, contenidoBase64: '@@@@' },
      { requestId: 'b-1', pedidoId: id, contenidoBase64: 'abc' },
      { requestId: 'b-1', pedidoId: id },
      { requestId: '', pedidoId: id, contenidoBase64: 'YQ==' },
      { requestId: 'x'.repeat(101), pedidoId: id, contenidoBase64: 'YQ==' },
      { requestId: 'b-1', pedidoId: 'P-1', contenidoBase64: 'YQ==' },
    ]) {
      const r = await pedir(s.puerto, { metodo: 'POST', ruta: '/api/legales/versiones', xUser: 'carla', cuerpo });
      assert.equal(r.status, 400, JSON.stringify(cuerpo).slice(0, 80));
      assert.deepEqual(json(r), { clase: 'error', error: 'json_invalido' });
    }
  } finally { await s.cerrar(); }
});

test('CA-F17: completar antes de listo da transicion_invalida; otra persona de Legales da no_es_responsable', async () => {
  const s = await levantarConPermisos();
  try {
    const id = await pedidoEnPlantilla(s.puerto);
    const antes = await accion(s.puerto, 'carla', 'l-1', 'completar', id);
    assert.equal(antes.status, 409);
    assert.deepEqual(json(antes), { clase: 'error', error: 'transicion_invalida', estado: 'en_plantilla', comando: 'completar' });
    const ajeno = await accion(s.puerto, 'pablo', 'l-2', 'marcar_listo', id);
    assert.equal(ajeno.status, 409);
    assert.equal(json(ajeno)['error'], 'no_es_responsable');
    // Sin versión no hay nada para entregar.
    const vacio = await accion(s.puerto, 'carla', 'l-2b', 'marcar_listo', id);
    assert.equal(vacio.status, 409);
    assert.deepEqual(json(vacio), { clase: 'error', error: 'sin_version' });
    assert.equal((await subir(s.puerto, 'carla', 'l-2c', id, 'documento final')).status, 200);
    assert.equal((await accion(s.puerto, 'carla', 'l-3', 'marcar_listo', id)).status, 200);
    assert.equal(json(await pedir(s.permisos, { ruta: `/pedidos/${id}/estado`, xUser: 'laura' }))['estado'], 'listo_para_entrega');
    assert.equal(json(await accion(s.puerto, 'pablo', 'l-4', 'completar', id))['error'], 'no_es_responsable');
    assert.equal((await accion(s.puerto, 'carla', 'l-5', 'completar', id)).status, 200);
    const mios = (await tablero(s.puerto, 'carla')).mios;
    assert.deepEqual(mios.map((f) => f.estado), ['completado']);
  } finally { await s.cerrar(); }
});

test('CA-F18: Laura, Beto e Irene reciben el 404 único en las tres rutas, con ID existente o inexistente, y nada cambia', async () => {
  const s = await levantarConPermisos();
  try {
    const id = await pedidoEnPlantilla(s.puerto);
    const antesDelGestor = (await delGestor(s.puerto, id)).map((e) => e.accion);
    for (const u of ['laura', 'beto', 'irene']) {
      for (const pid of [id, 'P-9999']) {
        const rs = [
          await pedir(s.puerto, { ruta: '/api/legales/tablero', xUser: u }),
          await accion(s.puerto, u, `n-${u}`, 'marcar_listo', pid),
          await subir(s.puerto, u, `n-${u}`, pid, 'x'),
          await pedir(s.puerto, { metodo: 'POST', ruta: '/api/legales/acciones', xUser: u, cuerpo: { basura: 1 } }),
        ];
        for (const r of rs) {
          assert.equal(r.status, 404, `${u} ${pid}`);
          assert.equal(r.texto, NO_ENCONTRADO);
        }
      }
    }
    assert.deepEqual((await tablero(s.puerto, 'carla')).mios.map((f) => [f.id, f.estado]), [[id, 'en_plantilla']]);
    // Los 404 no sumaron entradas del Gestor: solo el ingreso, la ruta y la asignación del despacho.
    assert.deepEqual((await delGestor(s.puerto, id)).map((e) => e.accion), antesDelGestor);
    assert.deepEqual(antesDelGestor, ['ingresado', 'ruta_asignada', 'tomado']);
    assert.equal(json(await pedir(s.permisos, { ruta: `/pedidos/${id}/estado`, xUser: 'laura' }))['estado'], 'en_plantilla');
  } finally { await s.cerrar(); }
});

test('CA-F22: GET /pedidos/{id} de Carla trae los campos y la versión subida; Pablo y Laura 4 claves', async () => {
  const s = await levantarConPermisos();
  try {
    const id = await pedidoEnPlantilla(s.puerto);
    await subir(s.puerto, 'carla', 'd-2', id, 'borrador ficticio');
    const carla = await pedir(s.permisos, { ruta: `/pedidos/${id}`, xUser: 'carla' });
    assert.equal(carla.status, 200);
    const c = json(carla) as { contenido: { campos: unknown; versiones: Record<string, unknown>[] }; adjuntos: unknown[] };
    assert.deepEqual(Object.keys(c).sort(), ['adjuntos', 'contenido', 'estado', 'falta', 'id', 'responsable']);
    assert.deepEqual(c.contenido.campos, { contraparte: 'Acme SA', proposito: 'evaluar integracion' });
    assert.deepEqual(c.adjuntos, []);
    assert.equal(c.contenido.versiones.length, 1);
    assert.deepEqual(Object.keys(c.contenido.versiones[0] ?? {}).sort(), ['bytes', 'en', 'link', 'pedidoId', 'sha256', 'subidoPor', 'version']);
    assert.doesNotMatch(carla.texto, /borrador ficticio/);
    for (const u of ['pablo', 'laura']) {
      const r = await pedir(s.permisos, { ruta: `/pedidos/${id}`, xUser: u });
      assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(json(r)).sort(), ['estado', 'falta', 'id', 'responsable'], u);
      assert.doesNotMatch(r.texto, /Acme|evaluar/);
    }
    assert.equal((await pedir(s.permisos, { ruta: `/pedidos/${id}`, xUser: 'beto' })).status, 404);
  } finally { await s.cerrar(); }
});

test('CA-F20: tras el flujo, Laura ve completado y responsable carla por /estado, sin contenido', async () => {
  const s = await levantarConPermisos();
  try {
    const id = await flujoBasico(s.puerto);
    const r = await pedir(s.permisos, { ruta: `/pedidos/${id}/estado`, xUser: 'laura' });
    assert.deepEqual(json(r), { id, estado: 'completado', responsable: 'carla', falta: [] });
    assert.doesNotMatch(r.texto, /Acme|evaluar/);
  } finally { await s.cerrar(); }
});

test('CA-F13: otro método en las rutas de Legales da el 404 único', async () => {
  const s = await levantar();
  try {
    for (const [metodo, ruta] of [['POST', '/api/legales/tablero'], ['GET', '/api/legales/acciones'], ['GET', '/api/legales/versiones'], ['PUT', '/api/legales/acciones']] as const) {
      const r = await pedir(s.puerto, { metodo, ruta, xUser: 'carla' });
      assert.equal(r.status, 404, `${metodo} ${ruta}`);
      assert.equal(r.texto, NO_ENCONTRADO);
    }
  } finally { await s.cerrar(); }
});

test('CA-F16: tras cualquier respuesta, cada version_subida de la auditoría tiene su versión en el repositorio y viceversa', async () => {
  const s = await levantarConPermisos();
  try {
    const a = await pedidoEnPlantilla(s.puerto);
    const b = (await mandar(s.puerto, 'ana', { canal: 'chat', cuerpo: COMPLETO })).json['pedidoId'] ?? '';
    // El despacho reparte: el primero a Carla y el segundo a Pablo.
    const responsable: Record<string, string> = { [a]: 'carla', [b]: 'pablo' };
    assert.deepEqual(await asignados(s.puerto), { carla: [a], pablo: [b], julia: [], tomas: [] });

    const versiones = async (p: string): Promise<number> =>
      ((json(await pedir(s.permisos, { ruta: `/pedidos/${p}`, xUser: responsable[p] ?? '' }))['contenido'] as { versiones: unknown[] }).versiones).length;
    const coherente = async (paso: string): Promise<void> => {
      for (const p of [a, b]) {
        const subidas = (await delGestor(s.puerto, p)).filter((e) => e.accion === 'version_subida').length;
        assert.equal(await versiones(p), subidas, `${paso}: ${p}`);
      }
    };
    const pasos: [string, string, string, string, number][] = [
      // [descripción, usuario, requestId, pedido, status esperado]
      ['R en el primero', 'carla', 'R', a, 200],
      ['el mismo R en el segundo con otro contenido', 'pablo', 'R', b, 200],
      ['R repetido en el segundo con otro contenido', 'pablo', 'R', b, 409],
      ['un no responsable', 'pablo', 'R2', a, 409],
      ['R repetido en el primero', 'carla', 'R', a, 200],
    ];
    const contenidos: Record<string, string> = { [a]: 'uno', [b]: 'dos' };
    for (const [paso, usuario, requestId, p, status] of pasos) {
      const cuerpo = paso.includes('otro contenido') && status === 409 ? 'distinto' : (contenidos[p] ?? '');
      const r = await subir(s.puerto, usuario, requestId, p, cuerpo);
      assert.equal(r.status, status, `${paso}: ${r.texto}`);
      await coherente(paso);
    }
    const vacio = await subir(s.puerto, 'carla', 'R3', a, '');
    assert.equal(vacio.status, 400);
    await coherente('vacío');
    assert.equal(await versiones(a), 1);
    assert.equal(await versiones(b), 1);
  } finally { await s.cerrar(); }
});
