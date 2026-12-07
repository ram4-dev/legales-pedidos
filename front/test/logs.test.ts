import test from 'node:test';
import assert from 'node:assert/strict';
import { TRAMPAS, T_RESP, accion, lanzar, mandar, pedir, puertoLibre, subir } from './ayudas.ts';

// Lo único que puede salir por stderr: líneas fijas del front y de api-permisos y el aviso de Node sobre lo experimental.
const LINEA_FIJA = /^(front: [^@]*|api-permisos: [^@]*|\(node:\d+\) ExperimentalWarning: [^@]*|\(Use `node --trace-warnings \.\.\.` to show where the warning was created\))$/;

test('CA-F32: stdout es solo la línea de arranque y stderr solo líneas fijas, sin trampas, valores, IDs ni @', async () => {
  const puerto = await puertoLibre();
  const p = lanzar({ PUERTO: String(puerto) });
  await p.linea;
  const prohibidos = [TRAMPAS.asunto, TRAMPAS.cuerpo, 'Acme', 'integracion', 'borrador', 'laura.gomez', /P-\d{4}/, /@/];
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
    for (const [u, ruta] of [['laura', `/pedidos/${id}/estado`], ['beto', `/pedidos/${id}/estado`], ['beto', '/pedidos/P-9999'], ['carla', `/pedidos/${id}`],
      ['irene', '/api/auditoria'], ['irene', '/api/metricas'], ['laura', '/api/notificaciones'], ['carla', '/api/legales/tablero'], ['beto', '/api/legales/tablero']] as const) {
      await pedir(puerto, { ruta, xUser: u });
    }
    await pedir(puerto, { metodo: 'POST', ruta: '/api/simulador/mensajes', xUser: 'laura', cuerpo: 'esto no es un objeto' });
    await pedir(puerto, { metodo: 'POST', ruta: '/api/simulador/demo', xUser: 'irene', cuerpo: {} });
  } finally {
    const salida = await p.terminar();
    assert.equal(salida.stdout, `front escuchando en http://127.0.0.1:${puerto}\n`);
    for (const linea of salida.stderr.split('\n').filter((l) => l !== '')) assert.match(linea, LINEA_FIJA, linea);
    for (const texto of [salida.stdout, salida.stderr]) {
      for (const x of prohibidos) {
        if (typeof x === 'string') assert.ok(!texto.includes(x), x);
        else if (x.source !== '@') assert.doesNotMatch(texto, x);
      }
    }
    assert.doesNotMatch(salida.stderr, /@/);
  }
});
