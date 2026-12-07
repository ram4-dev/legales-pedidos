import test from 'node:test';
import assert from 'node:assert/strict';
import { USUARIOS } from '../../src/contrato/index.ts';
import { flujoBasico, levantar, levantarConPermisos, pedir } from './ayudas.ts';
import type { ConPermisos } from './ayudas.ts';

const NO_ENCONTRADO = '{"error":"no encontrado"}';
type Registro = Record<string, unknown>;

const leer = async (puerto: number, usuario: string, ruta: string): Promise<{ status: number; texto: string; cuerpo: Registro[] }> => {
  const r = await pedir(puerto, { ruta, xUser: usuario });
  return { status: r.status, texto: r.texto, cuerpo: r.status === 200 ? (JSON.parse(r.texto) as Registro[]) : [] };
};

// Flujo completo más las dos consultas de CA-F20 y CA-F21 (Laura la ve, Beto no).
async function flujoConConsultas(s: ConPermisos): Promise<string> {
  const id = await flujoBasico(s.puerto);
  assert.equal((await pedir(s.permisos, { ruta: `/pedidos/${id}/estado`, xUser: 'laura' })).status, 200);
  assert.equal((await pedir(s.permisos, { ruta: `/pedidos/${id}/estado`, xUser: 'beto' })).status, 404);
  return id;
}

test('CA-F26: Laura tiene faltan_datos, tomado y completado de su pedido y nada más; con claves exactas y el email solo en para', async () => {
  const s = await levantar();
  try {
    const id = await flujoBasico(s.puerto);
    const r = await leer(s.puerto, 'laura', '/api/notificaciones');
    assert.equal(r.status, 200);
    assert.deepEqual(r.cuerpo.map((n) => n['motivo']), ['faltan_datos', 'tomado', 'completado']);
    const claves = r.cuerpo.map((n) => Object.keys(n).sort());
    assert.deepEqual(claves[0], ['canal', 'en', 'estado', 'faltan', 'hechoId', 'mensaje', 'motivo', 'para', 'pedidoId', 'respondido', 'titulo']);
    assert.deepEqual(claves[1], ['canal', 'en', 'estado', 'hechoId', 'mensaje', 'motivo', 'para', 'pedidoId', 'titulo']);
    assert.deepEqual(claves[2], ['adjunto', 'canal', 'en', 'estado', 'hechoId', 'mensaje', 'motivo', 'para', 'pedidoId', 'titulo']);
    // «Completado» sale como respuesta en el chat de Laura, con la versión vigente adjunta.
    assert.equal(r.cuerpo[2]?.['canal'], 'chat');
    assert.deepEqual(r.cuerpo[2]?.['adjunto'], { nombre: `${id}-v1`, bytes: 17, version: 1 });
    assert.equal(r.cuerpo[2]?.['mensaje'], `${id} está completo. Va adjunto ${id}-v1.\n\nLegales`);
    // El aviso de datos faltantes es un mensaje que pide cada dato y se responde en el mismo hilo.
    assert.equal(r.cuerpo[0]?.['titulo'], `${id}: faltan datos`);
    assert.match(String(r.cuerpo[0]?.['mensaje']), /- Contraparte:\n- Propósito:/);
    assert.match(String(r.cuerpo[0]?.['mensaje']), /Respondé este mensaje/);
    // Laura ya respondió en el hilo: el pedido de datos queda respondido.
    assert.equal(r.cuerpo[0]?.['respondido'], true);
    for (const n of r.cuerpo) {
      assert.equal(n['pedidoId'], id);
      assert.equal(n['para'], 'laura.gomez@empresa.test');
    }
    assert.deepEqual(r.cuerpo[0]?.['faltan'], ['contraparte', 'proposito']);
    // Sin contenido ni quién tomó el pedido; el único email es el de `para`.
    assert.doesNotMatch(r.texto, /Acme|evaluar|carla|responsable|borrador/i);
    assert.equal((r.texto.match(/@/g) ?? []).length, 3);
  } finally { await s.cerrar(); }
});

test('CA-F26: Carla, Pablo y Beto no ven avisos ajenos; Irene ve la bandeja completa', async () => {
  const s = await levantar();
  try {
    await flujoBasico(s.puerto);
    const laura = await leer(s.puerto, 'laura', '/api/notificaciones');
    for (const u of USUARIOS.map((x) => x.id).filter((x) => x !== 'laura' && x !== 'irene')) {
      const r = await leer(s.puerto, u, '/api/notificaciones');
      assert.equal(r.status, 200, u);
      assert.deepEqual(r.cuerpo, [], u);
    }
    const irene = await leer(s.puerto, 'irene', '/api/notificaciones');
    assert.deepEqual(irene.cuerpo, laura.cuerpo);
  } finally { await s.cerrar(); }
});

test('CA-F26: la bandeja de Irene incluye los avisos de todos los solicitantes, cada uno con su para', async () => {
  const s = await levantar();
  try {
    await pedir(s.puerto, { metodo: 'POST', ruta: '/api/simulador/mensajes', xUser: 'laura', cuerpo: { canal: 'chat', cuerpo: 'Necesito un NDA' } });
    await pedir(s.puerto, { metodo: 'POST', ruta: '/api/simulador/mensajes', xUser: 'diego', cuerpo: { canal: 'chat', cuerpo: 'Quiero un NDA para un proveedor nuevo' } });
    const irene = await leer(s.puerto, 'irene', '/api/notificaciones');
    assert.deepEqual(irene.cuerpo.map((n) => n['para']).sort(), ['diego.alvarez@empresa.test', 'laura.gomez@empresa.test']);
    assert.equal((await leer(s.puerto, 'diego', '/api/notificaciones')).cuerpo.length, 1);
  } finally { await s.cerrar(); }
});

test('CA-F26: sin identidad válida los avisos dan el 404 único', async () => {
  const s = await levantar();
  try {
    for (const xUser of [undefined, 'Laura', 'nadie']) {
      const r = await pedir(s.puerto, xUser === undefined ? { ruta: '/api/notificaciones' } : { ruta: '/api/notificaciones', xUser });
      assert.equal(r.status, 404);
      assert.equal(r.texto, NO_ENCONTRADO);
    }
  } finally { await s.cerrar(); }
});

test('CA-F27: auditoría y métricas dan el 404 único a las 10 identidades que no son admin', async () => {
  const s = await levantarConPermisos();
  try {
    const id = await flujoConConsultas(s);
    const otras = USUARIOS.filter((u) => u.rol !== 'admin');
    assert.equal(otras.length, 10);
    for (const u of otras) {
      for (const ruta of ['/api/auditoria', `/api/auditoria?pedidoId=${id}`, '/api/metricas']) {
        const r = await pedir(s.puerto, { ruta, xUser: u.id });
        assert.equal(r.status, 404, `${u.id} ${ruta}`);
        assert.equal(r.texto, NO_ENCONTRADO);
      }
    }
    for (const ruta of ['/api/auditoria', '/api/metricas']) assert.equal((await pedir(s.puerto, { ruta })).status, 404);
  } finally { await s.cerrar(); }
});

test('CA-F28: la auditoría filtrada contiene la subsecuencia del flujo en orden, sin contenido', async () => {
  const s = await levantarConPermisos();
  try {
    const id = await flujoConConsultas(s);
    const r = await leer(s.puerto, 'irene', `/api/auditoria?pedidoId=${id}`);
    assert.equal(r.status, 200);
    const quien = (e: Registro): string => {
      const q = e['quien'] as { clase: string; id?: string };
      return q.clase === 'usuario' ? (q.id ?? '') : '';
    };
    const esperado: [string, string, string][] = [
      ['intake', 'pedido_creado', ''], ['intake', 'pedido_incompleto', ''], ['intake', 'mensaje_asociado', ''],
      ['intake', 'datos_completados', ''], ['intake', 'derivado_a_triage', ''],
      ['gestor', 'ingresado', ''], ['gestor', 'ruta_asignada', ''], ['gestor', 'tomado', 'carla'],
      ['gestor', 'version_subida', 'carla'], ['gestor', 'listo', 'carla'], ['gestor', 'completado', 'carla'],
      ['permisos', 'acceso_permitido', 'laura'], ['permisos', 'acceso_denegado', 'beto'],
    ];
    let i = 0;
    for (const e of r.cuerpo) {
      const [origen, accion, q] = esperado[i] ?? [];
      if (e['origen'] === origen && e['accion'] === accion && (q === '' || quien(e) === q)) i++;
    }
    assert.equal(i, esperado.length, `subsecuencia incompleta: ${r.cuerpo.map((e) => `${String(e['origen'])}:${String(e['accion'])}`).join(' ')}`);
    for (const e of r.cuerpo) {
      assert.equal(e['pedidoId'], id);
      for (const k of Object.keys(e)) assert.ok(['id', 'origen', 'en', 'pedidoId', 'quien', 'accion', 'de', 'a'].includes(k), k);
    }
    assert.doesNotMatch(r.texto, /Acme|evaluar|borrador|@/);
    const todas = await leer(s.puerto, 'irene', '/api/auditoria');
    assert.ok(todas.cuerpo.length >= r.cuerpo.length);
    assert.equal((await leer(s.puerto, 'irene', '/api/auditoria?pedidoId=P-9999')).cuerpo.length, 0);
  } finally { await s.cerrar(); }
});

test('CA-F28: las métricas reflejan el flujo', async () => {
  const s = await levantarConPermisos();
  try {
    await flujoConConsultas(s);
    const r = await pedir(s.puerto, { ruta: '/api/metricas', xUser: 'irene' });
    assert.equal(r.status, 200);
    const m = JSON.parse(r.texto) as {
      completadosPorPersonaSemana: { usuario: string; completados: number }[];
      incompletosAlIngresar: { numerador: number }; accesosDenegados: { numerador: number };
    };
    assert.ok((m.completadosPorPersonaSemana.find((x) => x.usuario === 'carla')?.completados ?? 0) >= 1);
    assert.ok(m.incompletosAlIngresar.numerador >= 1);
    assert.ok(m.accesosDenegados.numerador >= 1);
    assert.deepEqual(Object.keys(m).sort(), ['accesosDenegados', 'cicloPorRuta', 'colaPorRuta', 'completadosPorPersonaSemana', 'duplicadosDetectados', 'escalamientos', 'incompletosAlIngresar', 'resueltosPorPlantilla']);
  } finally { await s.cerrar(); }
});

test('CA-F28: otro método en auditoría, métricas y avisos da el 404 único', async () => {
  const s = await levantarConPermisos();
  try {
    for (const ruta of ['/api/auditoria', '/api/metricas', '/api/notificaciones']) {
      const r = await pedir(s.puerto, { metodo: 'POST', ruta, xUser: 'irene', cuerpo: {} });
      assert.equal(r.status, 404, ruta);
      assert.equal(r.texto, NO_ENCONTRADO);
    }
  } finally { await s.cerrar(); }
});

test('CA-F26: un pedido de datos sigue pendiente hasta que el solicitante responde lo que falta', async () => {
  const s = await levantar();
  try {
    const r1 = await pedir(s.puerto, { metodo: 'POST', ruta: '/api/simulador/mensajes', xUser: 'sofia', cuerpo: { canal: 'chat', cuerpo: 'Hola, necesito ayuda con un contrato' } });
    const { pedidoId, mensaje } = JSON.parse(r1.texto) as { pedidoId: string; mensaje: string };
    const antes = await leer(s.puerto, 'sofia', '/api/notificaciones');
    assert.deepEqual(antes.cuerpo.map((n) => [n['pedidoId'], n['faltan'], n['respondido']]), [[pedidoId, ['tipo'], false]]);
    // Responde solo el tipo: el primer pedido queda respondido y llega otro con lo que falta del NDA.
    await pedir(s.puerto, { metodo: 'POST', ruta: '/api/simulador/mensajes', xUser: 'sofia', cuerpo: { canal: 'chat', cuerpo: 'Es un NDA', respondeA: mensaje } });
    const medio = await leer(s.puerto, 'sofia', '/api/notificaciones');
    assert.deepEqual(medio.cuerpo.map((n) => [n['faltan'], n['respondido']]), [[['tipo'], true], [['contraparte', 'proposito'], false]]);
    await pedir(s.puerto, { metodo: 'POST', ruta: '/api/simulador/mensajes', xUser: 'sofia', cuerpo: { canal: 'chat', cuerpo: 'Contraparte: Beta SRL\nPropósito: evaluar una alianza', respondeA: mensaje } });
    const fin = await leer(s.puerto, 'sofia', '/api/notificaciones');
    assert.ok(fin.cuerpo.filter((n) => n['motivo'] === 'faltan_datos').every((n) => n['respondido'] === true));
  } finally { await s.cerrar(); }
});
