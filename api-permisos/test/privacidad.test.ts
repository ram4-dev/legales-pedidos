import test from 'node:test';
import assert from 'node:assert/strict';
import { CABECERA_FIRMA, FICHAS, RUTA_ACCESO, RUTA_CAMPOS, RUTA_VISIBLES, firmarConCuerpo } from '../../app/src/contrato/index.ts';
import type { FichaEstado } from '../../app/src/contrato/index.ts';
import { SECRETO_TEST, depsFicticias, levantar, pedir } from './ayudas.ts';

test('CA-U14: las consultas internas devuelven solo id, rol y campos, clase o la lista de campos, sin correos, trampas, estados ni faltantes de las fichas recibidas', async () => {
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
      const c = await post(RUTA_CAMPOS, { usuario: u, pedidoId: fichas[3]?.id, ficha: fichas[3] });
      assert.deepEqual(Object.keys(JSON.parse(c) as object), ['clase', 'campos']);
      salidas.push(c);
    }
    const hechos = await d.registro.leerDesde(null);
    assert.ok(hechos.clase === 'ok');
    salidas.push(JSON.stringify(hechos.hechos));
    const estados = [...new Set(fichas.map((f) => f.estado)), 'contraparte'];
    for (const t of salidas) {
      for (const prohibido of ['@', 'trampa', ...estados]) assert.ok(!t.includes(prohibido), `${prohibido} en ${t}`);
    }
  } finally {
    await s.cerrar();
  }
});
