import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO } from './rutas-de-prueba.ts';
import { leerBandeja } from '../../src/intake/bandeja.ts';
import { evaluar } from '../../src/intake/evaluar.ts';
import { procesarBandeja } from '../../src/intake/intake.ts';
import type { NombreCampo } from '../../src/intake/tipos.ts';

// E2E de disco: la bandeja de demo leída, procesada y evaluada (CA-1 a CA-21 y CA-23, 04 «Bandeja de demo»).


async function correr() {
  const { mensajes, errores, esperado } = await leerBandeja(DEMO);
  const resultado = procesarBandeja(mensajes);
  assert.ok(esperado, 'la demo trae esperado.json');
  return { mensajes, errores, esperado, resultado, evaluacion: evaluar(resultado, errores, esperado) };
}

test('CA-1…CA-5: lee 19 mensajes y 1 error (c08 autor_desconocido); m03 y c03 con el mismo sha256; m05, m10 y c06 con hiloOrigen', async () => {
  const { mensajes, errores } = await leerBandeja(DEMO);
  assert.equal(mensajes.length, 19);
  assert.deepEqual(errores, [{ archivo: 'chat/c08.json', motivo: 'autor_desconocido' }]);
  const por = (id: string) => {
    const m = mensajes.find((x) => x.idOrigen === id);
    assert.ok(m, `falta ${id}`);
    return m;
  };
  assert.equal(por('m03@empresa.test').adjuntos[0]?.sha256, por('chat:c03').adjuntos[0]?.sha256);
  assert.equal(por('m03@empresa.test').adjuntos[0]?.nombre, 'contrato-gamma.pdf');
  assert.notEqual(por('m10@empresa.test').adjuntos[0]?.sha256, por('m03@empresa.test').adjuntos[0]?.sha256);
  assert.deepEqual(por('m05@empresa.test').hiloOrigen, ['m04@empresa.test']);
  assert.deepEqual(por('m10@empresa.test').hiloOrigen, ['m09@empresa.test']);
  assert.deepEqual(por('chat:c06').hiloOrigen, ['chat:c05']);
  assert.deepEqual(por('m01@empresa.test').hiloOrigen, []);
  assert.equal(por('m01@empresa.test').recibidoEn, '2026-11-16T12:10:00.000Z');
  assert.equal(por('m11@empresa.test').recibidoEn, '2026-11-26T12:30:00.000Z');
  assert.equal(por('chat:c05').remitente, 'laura.gomez@empresa.test');
  assert.ok(mensajes.every((m) => m.remitente.endsWith('@empresa.test')));
});

test('CA-7…CA-21: 11 pedidos P-0001..P-0011; fusiones 4 duplicado (m11 incluido), 3 hilo, 1 id_en_asunto; 1 posible duplicado; 9 derivaciones; 6 con faltantes al ingresar; incompletos P-0009 y P-0011', async () => {
  const { resultado: r } = await correr();
  assert.deepEqual(r.pedidos.map((p) => p.id), Array.from({ length: 11 }, (_, i) => `P-${String(i + 1).padStart(4, '0')}`));
  assert.deepEqual(r.pedidos.map((p) => p.mensajes[0]), [
    'm01@empresa.test', 'm02@empresa.test', 'm03@empresa.test', 'm04@empresa.test', 'chat:c04', 'chat:c05',
    'm07@empresa.test', 'm08@empresa.test', 'chat:c07', 'm09@empresa.test', 'm12@empresa.test',
  ]);
  const fusiones = (motivo: string) => r.fusiones.filter((f) => f.motivo === motivo).map((f) => [f.idOrigen, f.pedidoId]);
  assert.deepEqual(fusiones('duplicado'), [['chat:c01', 'P-0001'], ['chat:c02', 'P-0002'], ['chat:c03', 'P-0003'], ['m11@empresa.test', 'P-0002']]);
  assert.deepEqual(fusiones('hilo'), [['m05@empresa.test', 'P-0004'], ['chat:c06', 'P-0006'], ['m10@empresa.test', 'P-0010']]);
  assert.deepEqual(fusiones('id_en_asunto'), [['m06@empresa.test', 'P-0005']]);
  assert.equal(r.fusiones.length, 8);

  assert.deepEqual(
    r.posiblesDuplicados.map((d) => [d.idOrigen, d.pedidoId, d.candidato]),
    [['m07@empresa.test', 'P-0007', 'P-0001']],
  );
  for (const [id, mid] of [['P-0008', 'm08@empresa.test'], ['P-0009', 'chat:c07'], ['P-0011', 'm12@empresa.test']] as const) {
    assert.deepEqual(r.pedidos.find((p) => p.id === id)?.mensajes, [mid], id);
  }

  const conFaltantes: Record<string, NombreCampo[]> = {
    'P-0004': ['objeto_servicio', 'plazo'], 'P-0005': ['contraparte', 'proposito'], 'P-0006': ['tipo'],
    'P-0009': ['plazo'], 'P-0010': ['documento_adjunto'], 'P-0011': ['tipo'],
  };
  const incompletos = r.eventos.filter((e) => e.accion === 'pedido_incompleto');
  assert.deepEqual(incompletos.map((e) => e.pedidoId), Object.keys(conFaltantes));
  for (const e of incompletos) assert.deepEqual(e.detalle.campos, conFaltantes[e.pedidoId], e.pedidoId);
  assert.ok(!('avisos' in r));   // los pedidos de datos los redacta Notificaciones

  assert.equal(r.derivaciones.length, 9);
  assert.equal(new Set(r.derivaciones.map((d) => d.pedidoId)).size, 9);
  assert.deepEqual(r.pedidos.filter((p) => p.estado === 'incompleto').map((p) => p.id), ['P-0009', 'P-0011']);
  assert.deepEqual(r.pedidos.find((p) => p.id === 'P-0002')?.solicitantes, ['martin.ruiz@empresa.test', 'sofia.paz@empresa.test']);
  assert.equal(r.pedidos.find((p) => p.id === 'P-0006')?.tipo, 'nda');
  assert.equal(r.pedidos.find((p) => p.id === 'P-0011')?.tipo, 'desconocido');
});

test('CA-23: evaluación con precisión y recall de duplicados y faltantes = 1, sin diferencias, errores coinciden; dos corridas dan el mismo JSON', async () => {
  const a = await correr();
  const ev = a.evaluacion;
  assert.deepEqual(ev.pedidos.diferencias, []);
  assert.equal(ev.pedidos.esperados, 11);
  assert.equal(ev.pedidos.obtenidos, 11);
  assert.equal(ev.duplicados.precision, 1);
  assert.equal(ev.duplicados.recall, 1);
  assert.equal(ev.faltantesAlIngresar.precision, 1);
  assert.equal(ev.faltantesAlIngresar.recall, 1);
  assert.deepEqual(ev.posiblesDuplicados, { esperados: 1, marcados: 1, coinciden: 1 });
  assert.deepEqual(ev.erroresLectura, { esperados: 1, obtenidos: 1, coinciden: 1 });

  const b = await correr();
  assert.equal(JSON.stringify(b), JSON.stringify(a));
});
