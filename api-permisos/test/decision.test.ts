import test from 'node:test';
import assert from 'node:assert/strict';
import { FICHAS } from '../../app/src/contrato/index.ts';
import { AVISO_REGISTRO } from '../src/consulta.ts';
import { decidirAcceso, decidirLote } from '../src/decision.ts';
import { depsFicticias } from './ayudas.ts';

test('CA-U16: si el registro falla, decidirLote y decidirAcceso dan undefined y avisan una línea fija aunque la decisión fuera permitir', async () => {
  const avisos: string[] = [];
  const deps = {
    registro: { registrar: async () => { throw new Error('registro-trampa-7c2e P-0004 carla@empresa.test'); } },
    avisar: (l: string) => { avisos.push(l); },
  };
  assert.equal(await decidirLote({ usuario: 'carla', fichas: [FICHAS.en_plantilla] }, deps), undefined);
  assert.deepEqual(avisos, [AVISO_REGISTRO]);
  assert.equal(await decidirAcceso({ acceso: 'adjunto', usuario: 'carla', ficha: FICHAS.en_plantilla }, deps), undefined);
  assert.deepEqual(avisos, [AVISO_REGISTRO, AVISO_REGISTRO]);
  assert.equal(AVISO_REGISTRO, 'api-permisos: falló el registro de auditoría');
});

test('CA-U16: con registro sano, decidirLote registra un listado y decidirAcceso un hecho de acceso, y responden solo decisiones', async () => {
  const { deps, registro } = depsFicticias();
  const lote = await decidirLote({ usuario: 'carla', fichas: [FICHAS.en_plantilla, FICHAS.en_redaccion, FICHAS.recibido] }, deps);
  assert.deepEqual(lote, { clase: 'ok', visibles: [
    { id: 'P-0004', rol: 'legales_responsable', campos: ['estado', 'responsable', 'falta', 'contenido', 'adjuntos'] },
    { id: 'P-0005', rol: 'legales_otro', campos: ['estado', 'responsable', 'falta'] },
    { id: 'P-0001', rol: 'legales_otro', campos: ['estado', 'responsable', 'falta'] },
  ] });
  assert.deepEqual(await decidirAcceso({ acceso: 'entrega', usuario: 'ana', ficha: FICHAS.completado }, deps), { clase: 'permitido' });
  assert.deepEqual(await decidirAcceso({ acceso: 'entrega', usuario: 'pablo', ficha: FICHAS.completado }, deps), { clase: 'denegado' });
  const l = await registro.leerDesde(null);
  assert.ok(l.clase === 'ok');
  assert.deepEqual(l.hechos.map((h) => [h.accion, h.usuario, h.accion === 'listado' ? h.cantidad : h.pedidoId]), [
    ['listado', 'carla', 3], ['acceso_permitido', 'ana', 'P-0008'], ['acceso_denegado', 'pablo', 'P-0008'],
  ]);
});
