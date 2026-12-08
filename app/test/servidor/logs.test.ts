import test from 'node:test';
import assert from 'node:assert/strict';
import { TRAMPAS, T_RESP, accion, lanzar, lanzarPermisos, mandar, nuevoSecreto, pedir, puertoLibre, subir } from './ayudas.ts';

// Lo único que puede salir por stderr de app: sus líneas fijas y el aviso de Node sobre lo experimental.
const LINEA_FIJA = /^(app: [^@]*|\(node:\d+\) ExperimentalWarning: [^@]*|\(Use `node --trace-warnings \.\.\.` to show where the warning was created\))$/;

test('CA-F32: stdout de app es solo la línea de arranque y stderr solo líneas fijas, sin trampas, valores, IDs ni @', async () => {
  const secreto = nuevoSecreto();
  const puerto = await puertoLibre();
  const puertoPermisos = await puertoLibre();
  const p = lanzar({ PUERTO: String(puerto), URL_PERMISOS: `http://127.0.0.1:${puertoPermisos}`, SECRETO_SERVICIOS: secreto });
  await p.linea;
  const prohibidos = [TRAMPAS.asunto, TRAMPAS.cuerpo, 'Acme', 'integracion', 'borrador', 'laura.gomez', secreto, /P-\d{4}/, /@/];
  // Primero sin la API de permisos: sin su registro de personas app no reconoce a nadie y niega con el 404.
  assert.equal((await pedir(puerto, { ruta: '/api/auditoria', xUser: 'irene' })).status, 404);
  const permisos = await lanzarPermisos(secreto, puertoPermisos);   // en el puerto que app ya conoce
  try {
    const a = await mandar(puerto, 'laura', { canal: 'correo', asunto: TRAMPAS.asunto, cuerpo: `${TRAMPAS.cuerpo}. Necesito un NDA` });
    const id = a.json['pedidoId'] ?? '';
    await mandar(puerto, 'laura', { canal: 'chat', cuerpo: T_RESP, respondeA: a.json['mensaje'] });
    await mandar(puerto, 'beto', { canal: 'chat', cuerpo: `${TRAMPAS.cuerpo} sobre ${id}`, respondeA: 'm-1' });
    await mandar(puerto, 'beto', { canal: 'chat', cuerpo: '' });
    await mandar(puerto, 'irene', { canal: 'chat', cuerpo: TRAMPAS.cuerpo });
    await accion(puerto, 'julia', 'l-0', 'tomar', id);   // ya no es una acción: 400
    await accion(puerto, 'pablo', 'l-2', 'marcar_listo', id);   // no es responsable: 409
    await subir(puerto, 'carla', 'l-3', id, `bytes ${TRAMPAS.cuerpo}`);
    await subir(puerto, 'carla', 'l-4', id, '');
    await accion(puerto, 'carla', 'l-5', 'marcar_listo', id);
    await accion(puerto, 'carla', 'l-6', 'completar', id);
    for (const [u, ruta] of [['laura', `/pedidos/${id}/estado`], ['beto', `/pedidos/${id}/estado`], ['beto', '/pedidos/P-9999'], ['carla', `/pedidos/${id}`]] as const) {
      assert.notEqual((await pedir(permisos.puerto, { ruta, xUser: u })).status, 500, `${u} ${ruta}`);
    }
    for (const [u, ruta] of [['irene', '/api/auditoria'], ['irene', '/api/metricas'], ['laura', '/api/notificaciones'], ['carla', '/api/legales/tablero'], ['beto', '/api/legales/tablero']] as const) {
      await pedir(puerto, { ruta, xUser: u });
    }
    assert.equal((await pedir(puerto, { ruta: '/api/auditoria', xUser: 'irene' })).status, 200);
    await pedir(puerto, { metodo: 'POST', ruta: '/api/simulador/mensajes', xUser: 'laura', cuerpo: 'esto no es un objeto' });
    await pedir(puerto, { metodo: 'POST', ruta: '/api/simulador/demo', xUser: 'irene', cuerpo: {} });
    await pedir(puerto, { ruta: `/interno/pedidos/${id}/ficha` });
    // Se cae permisos: app sigue reconociendo a irene por su última copia del registro, y auditoría da 500 con la línea fija.
    await permisos.terminar();
    assert.equal((await pedir(puerto, { ruta: '/api/auditoria', xUser: 'irene' })).status, 500);
  } finally {
    await permisos.terminar();
    const salida = await p.terminar();
    assert.equal(salida.stdout, `app escuchando en http://127.0.0.1:${puerto}\n`);
    const lineas = salida.stderr.split('\n').filter((l) => l !== '');
    assert.ok(lineas.includes('app: error inesperado'), 'el 500 sin permisos deja su línea fija');
    for (const linea of lineas) assert.match(linea, LINEA_FIJA, linea);
    for (const texto of [salida.stdout, salida.stderr]) {
      for (const x of prohibidos) {
        if (typeof x === 'string') assert.ok(!texto.includes(x), x);
        else assert.doesNotMatch(texto, x);
      }
    }
  }
});
