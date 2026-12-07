import test from 'node:test';
import assert from 'node:assert/strict';
import { consultarEstado, consultarPedido } from '../src/consulta.ts';
import { CABECERA_FIRMA, FICHAS, RUTA_ACCESO, RUTA_VISIBLES, firmarConCuerpo } from '../../app/src/contrato/index.ts';
import type { FichaEstado } from '../../app/src/contrato/index.ts';
import { SECRETO_TEST } from './app-falso.ts';
import { TRAMPAS, TRAMPAS_CONTENIDO, contenidoFicticio, contenidoTrampa, depsFicticias, lecturaTrampa, levantar, pedir } from './ayudas.ts';

const CONSULTAS = [['ana', 'P-0003'], ['beto', 'P-0003'], ['carla', 'P-0004'], ['julia', 'P-0004']] as const;
const SALIDAS_PROHIBIDAS = [TRAMPAS.contenido, TRAMPAS.adjunto, TRAMPAS.cuerpo, '@'];

test('CA-P9: una ficha con contenido, adjuntos y cuerpo trampa no los deja salir en la respuesta de ningún rol, ni solicitantes ni correos', async () => {
  const { deps } = depsFicticias({ lectura: lecturaTrampa() });
  for (const [u, id] of CONSULTAS) {
    const r = await consultarEstado(id, u, deps);
    const texto = JSON.stringify(r.clase === 'ok' ? r.cuerpo : {});
    for (const prohibido of SALIDAS_PROHIBIDAS) assert.ok(!texto.includes(prohibido), `${u}: ${prohibido}`);
    for (const clave of ['contenido', 'adjuntos', 'cuerpo', 'solicitantes']) assert.ok(!texto.includes(`"${clave}"`), `${u}: ${clave}`);
  }
});

test('CA-P17: los hechos tienen exactamente id, origen, en, pedidoId, usuario y accion, sin cadenas trampa, correos ni el X-User desconocido', async () => {
  const { deps, registro } = depsFicticias({ lectura: lecturaTrampa() });
  for (const [u, id] of CONSULTAS) await consultarEstado(id, u, deps);
  await consultarEstado('P-0003', TRAMPAS.usuario, deps);
  await consultarEstado('P-0003', undefined, deps);
  const l = await registro.leerDesde(null);
  assert.ok(l.clase === 'ok');
  assert.equal(l.hechos.length, 6);
  for (const h of l.hechos) assert.deepEqual(Object.keys(h).sort(), ['accion', 'en', 'id', 'origen', 'pedidoId', 'usuario']);
  const texto = JSON.stringify(l.hechos);
  for (const prohibido of [...Object.values(TRAMPAS), '@']) assert.ok(!texto.includes(prohibido), prohibido);
});

test('CA-F23: /estado no trae contenido ni adjuntos para nadie, ni para el responsable, aunque haya fuente conectada', async () => {
  const { deps } = depsFicticias({ contenido: contenidoTrampa() });
  const r = await consultarEstado('P-0004', 'carla', deps);
  assert.ok(r.clase === 'ok');
  assert.deepEqual(Object.keys(r.cuerpo).sort(), ['estado', 'falta', 'id', 'responsable']);
  const { deps: d2 } = depsFicticias({ contenido: contenidoFicticio() });
  const r2 = await consultarEstado('P-0004', 'carla', d2);
  assert.ok(r2.clase === 'ok');
  assert.ok(!('contenido' in r2.cuerpo) && !('adjuntos' in r2.cuerpo));
});

test('CA-F31: los hechos de consultarPedido tienen las seis claves y ningún texto del contenido', async () => {
  const { deps, registro } = depsFicticias({ contenido: contenidoTrampa() });
  for (const [u, id] of CONSULTAS) await consultarPedido(id, u, deps);
  const l = await registro.leerDesde(null);
  assert.ok(l.clase === 'ok');
  assert.equal(l.hechos.length, CONSULTAS.length);
  for (const h of l.hechos) assert.deepEqual(Object.keys(h).sort(), ['accion', 'en', 'id', 'origen', 'pedidoId', 'usuario']);
  const texto = JSON.stringify(l.hechos);
  for (const prohibido of [...Object.values(TRAMPAS_CONTENIDO), 'Acme', '@']) assert.ok(!texto.includes(prohibido), prohibido);
});

test('CA-U14: las consultas internas devuelven solo id, rol y campos o clase, sin correos, trampas, estados ni faltantes de las fichas recibidas', async () => {
  const d = depsFicticias();
  const s = await levantar({ ...d.deps, interno: { secreto: SECRETO_TEST, hechos: d.registro } });
  try {
    const trampa = (f: FichaEstado): FichaEstado => ({
      ...f, solicitantes: ['trampa-7c2e@empresa.test'], responsable: f.responsable === null ? null : 'responsable-trampa-7c2e', contenido: 'contenido-trampa-7c2e',
    } as FichaEstado);
    const fichas = Object.values(FICHAS).map(trampa);
    const post = async (ruta: string, cuerpo: unknown): Promise<string> => {
      const bytes = Buffer.from(JSON.stringify(cuerpo));
      const firma = await firmarConCuerpo(SECRETO_TEST, 'POST', ruta, bytes, Math.floor(Date.now() / 1000));
      const r = await pedir(s.puerto, { metodo: 'POST', ruta, headers: { [CABECERA_FIRMA]: firma }, cuerpo: bytes });
      assert.equal(r.status, 200, ruta);
      return r.cuerpo;
    };
    const salidas: string[] = [];
    for (const u of ['ana', 'beto', 'carla', 'pablo', 'laura', 'irene', 'zoe', null]) {
      const lote = await post(RUTA_VISIBLES, { usuario: u, fichas });
      salidas.push(lote);
      const visibles = (JSON.parse(lote) as { visibles: object[] }).visibles;
      for (const v of visibles) assert.deepEqual(Object.keys(v).sort(), ['campos', 'id', 'rol']);
      for (const acceso of ['adjunto', 'entrega']) {
        const p = await post(RUTA_ACCESO, { acceso, usuario: u, ficha: fichas[3] });
        assert.deepEqual(Object.keys(JSON.parse(p) as object), ['clase']);
        salidas.push(p);
      }
    }
    const estados = [...new Set(fichas.map((f) => f.estado)), 'contraparte'];
    for (const t of salidas) {
      for (const prohibido of ['@', 'trampa', ...estados]) assert.ok(!t.includes(prohibido), `${prohibido} en ${t}`);
    }
  } finally {
    await s.cerrar();
  }
});
