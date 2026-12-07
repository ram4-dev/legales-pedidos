import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluar, metrica } from '../../src/intake/evaluar.ts';
import type { ErrorLectura, EventoAuditoria, Esperado, Pedido, ResultadoIntake } from '../../src/intake/tipos.ts';

function pedido(p: Partial<Pedido> = {}): Pedido {
  return {
    id: 'P-0001', tipo: 'nda', solicitantes: ['laura.gomez@empresa.test'], estado: 'recibido',
    campos: {}, faltantes: [], mensajes: ['m01@empresa.test'], adjuntos: [], ...p,
  };
}
function resultado(p: Partial<ResultadoIntake> = {}): ResultadoIntake {
  return { pedidos: [], fusiones: [], posiblesDuplicados: [], derivaciones: [], avisos: [], eventos: [], ...p };
}
function esperado(p: Partial<Esperado> = {}): Esperado {
  return { pedidos: [], posiblesDuplicados: [], erroresLectura: [], ...p };
}
function pedEsp(origen: string, p: Partial<Esperado['pedidos'][number]> = {}): Esperado['pedidos'][number] {
  return {
    mensajes: [{ idOrigen: origen, motivo: 'origen' }], tipo: 'nda', estado: 'recibido',
    solicitantes: ['laura.gomez@empresa.test'], faltantesAlIngresar: [], faltantes: [], ...p,
  };
}
function incompleto(pedidoId: string, campos: NonNullable<EventoAuditoria['detalle']['campos']>): EventoAuditoria {
  return { en: '2026-11-16T13:00:00.000Z', actor: 'intake', pedidoId, accion: 'pedido_incompleto', detalle: { campos } };
}
const fus = (pedidoId: string, idOrigen: string, motivo: 'hilo' | 'id_en_asunto' | 'duplicado') =>
  ({ pedidoId, idOrigen, motivo, confianza: 0.9 });

// Un duplicado esperado: m02 duplica a m01.
const espDup = () => esperado({
  pedidos: [pedEsp('m01@empresa.test', {
    mensajes: [{ idOrigen: 'm01@empresa.test', motivo: 'origen' }, { idOrigen: 'm02@empresa.test', motivo: 'duplicado' }],
  })],
});

test('duplicado esperado y obtenido es un VP, sin depender del id', () => {
  const r = resultado({ pedidos: [pedido({ id: 'P-0042' })], fusiones: [fus('P-0042', 'm02@empresa.test', 'duplicado')] });
  assert.equal(evaluar(r, [], espDup()).duplicados.vp, 1);
});

test('VP + FP + FN dan precision 0.5 y recall 0.5', () => {
  const e = esperado({
    pedidos: [pedEsp('m01@empresa.test', {
      mensajes: [
        { idOrigen: 'm01@empresa.test', motivo: 'origen' },
        { idOrigen: 'm02@empresa.test', motivo: 'duplicado' },
        { idOrigen: 'm03@empresa.test', motivo: 'duplicado' },
      ],
    })],
  });
  const r = resultado({
    pedidos: [pedido()],
    fusiones: [fus('P-0001', 'm02@empresa.test', 'duplicado'), fus('P-0001', 'm09@empresa.test', 'duplicado')],
  });
  assert.deepEqual(evaluar(r, [], e).duplicados, { vp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5 });
});

test('sin fusiones ni esperados: 1 y 1 (y variantes solo FP / solo FN)', () => {
  const vacio = evaluar(resultado({ pedidos: [pedido()] }), [], esperado({ pedidos: [pedEsp('m01@empresa.test')] }));
  assert.deepEqual(vacio.duplicados, { vp: 0, fp: 0, fn: 0, precision: 1, recall: 1 });
  const soloFp = evaluar(
    resultado({ pedidos: [pedido()], fusiones: [fus('P-0001', 'm02@empresa.test', 'duplicado')] }),
    [], esperado({ pedidos: [pedEsp('m01@empresa.test')] }),
  );
  assert.equal(soloFp.duplicados.precision, 0);
  assert.equal(soloFp.duplicados.recall, 1);
  const soloFn = evaluar(resultado({ pedidos: [pedido()] }), [], espDup());
  assert.equal(soloFn.duplicados.precision, 1);
  assert.equal(soloFn.duplicados.recall, 0);
});

test('fusiones por hilo o id_en_asunto no cuentan como duplicados', () => {
  const r = resultado({
    pedidos: [pedido()],
    fusiones: [fus('P-0001', 'm02@empresa.test', 'hilo'), fus('P-0001', 'm03@empresa.test', 'id_en_asunto')],
  });
  const e = esperado({
    pedidos: [pedEsp('m01@empresa.test', {
      mensajes: [
        { idOrigen: 'm01@empresa.test', motivo: 'origen' },
        { idOrigen: 'm02@empresa.test', motivo: 'hilo' },
        { idOrigen: 'm03@empresa.test', motivo: 'id_en_asunto' },
      ],
    })],
  });
  assert.deepEqual(evaluar(r, [], e).duplicados, { vp: 0, fp: 0, fn: 0, precision: 1, recall: 1 });
});

test('empareja por mensaje de origen aunque el id difiera', () => {
  const ev = evaluar(resultado({ pedidos: [pedido({ id: 'P-0009' })] }), [], esperado({ pedidos: [pedEsp('m01@empresa.test')] }));
  assert.deepEqual(ev.pedidos.diferencias, []);
});

test('faltantes al ingresar salen del primer pedido_incompleto', () => {
  const r = resultado({
    pedidos: [pedido({ estado: 'incompleto', faltantes: ['plazo'] })],
    eventos: [incompleto('P-0001', ['plazo', 'contraparte']), incompleto('P-0001', ['plazo'])],
  });
  const e = esperado({ pedidos: [pedEsp('m01@empresa.test', { estado: 'incompleto', faltantes: ['plazo'], faltantesAlIngresar: ['plazo', 'proposito'] })] });
  assert.deepEqual(evaluar(r, [], e).faltantesAlIngresar, { vp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5 });
});

test('pedido sin pedido_incompleto aporta 0 pares', () => {
  const sin = evaluar(resultado({ pedidos: [pedido()] }), [], esperado({ pedidos: [pedEsp('m01@empresa.test')] }));
  assert.deepEqual(sin.faltantesAlIngresar, { vp: 0, fp: 0, fn: 0, precision: 1, recall: 1 });
  const fn = evaluar(resultado({ pedidos: [pedido()] }), [], esperado({ pedidos: [pedEsp('m01@empresa.test', { faltantesAlIngresar: ['plazo'] })] }));
  assert.equal(fn.faltantesAlIngresar.fn, 1);
  assert.equal(fn.faltantesAlIngresar.recall, 0);
});

test('pedido sobrante con pedido_incompleto suma FP de faltantes', () => {
  const r = resultado({ pedidos: [pedido({ mensajes: ['m77@empresa.test'] })], eventos: [incompleto('P-0001', ['plazo'])] });
  const ev = evaluar(r, [], esperado());
  assert.equal(ev.faltantesAlIngresar.fp, 1);
  assert.equal(ev.faltantesAlIngresar.precision, 0);
});

test('falta pedido y pedido sobrante', () => {
  const ev = evaluar(resultado({ pedidos: [pedido({ mensajes: ['m77@empresa.test'] })] }), [], esperado({ pedidos: [pedEsp('m01@empresa.test')] }));
  assert.equal(ev.pedidos.esperados, 1);
  assert.equal(ev.pedidos.obtenidos, 1);
  assert.deepEqual(ev.pedidos.diferencias, [
    { origen: 'm01@empresa.test', problema: 'falta pedido' },
    { origen: 'm77@empresa.test', pedidoId: 'P-0001', problema: 'pedido sobrante' },
  ]);
  assert.ok(!('pedidoId' in ev.pedidos.diferencias[0]!));
});

test('diferencia de tipo con el texto exacto', () => {
  const ev = evaluar(resultado({ pedidos: [pedido({ tipo: 'desconocido' })] }), [], esperado({ pedidos: [pedEsp('m01@empresa.test')] }));
  assert.deepEqual(ev.pedidos.diferencias, [
    { origen: 'm01@empresa.test', pedidoId: 'P-0001', problema: 'tipo: esperado nda, obtenido desconocido' },
  ]);
});

test('diferencias de estado, solicitantes (orden) y faltantes (conjunto)', () => {
  const a = 'a@empresa.test';
  const b = 'b@empresa.test';
  const dif = (p: Partial<Pedido>, q: Partial<Esperado['pedidos'][number]>) =>
    evaluar(resultado({ pedidos: [pedido(p)] }), [], esperado({ pedidos: [pedEsp('m01@empresa.test', q)] })).pedidos.diferencias.map((d) => d.problema);
  assert.deepEqual(dif({ estado: 'incompleto' }, {}), ['estado: esperado recibido, obtenido incompleto']);
  assert.deepEqual(dif({ solicitantes: [b, a] }, { solicitantes: [a, b] }), [`solicitantes: esperado [${a}, ${b}], obtenido [${b}, ${a}]`]);
  assert.deepEqual(dif({ solicitantes: [a] }, { solicitantes: [b] }), [`solicitantes: esperado [${b}], obtenido [${a}]`]);
  assert.deepEqual(dif({ faltantes: [] }, { faltantes: ['plazo', 'contraparte'] }), ['faltantes: esperado [plazo, contraparte], obtenido []']);
  assert.deepEqual(dif({ faltantes: ['contraparte', 'plazo'] }, { faltantes: ['plazo', 'contraparte'] }), []);
});

test('varias diferencias en orden; sin diferencias → []', () => {
  const ev = evaluar(resultado({ pedidos: [pedido({ tipo: 'proveedor', estado: 'incompleto' })] }), [], esperado({ pedidos: [pedEsp('m01@empresa.test')] }));
  assert.deepEqual(ev.pedidos.diferencias.map((d) => d.problema), [
    'tipo: esperado nda, obtenido proveedor',
    'estado: esperado recibido, obtenido incompleto',
  ]);
  const ok = evaluar(resultado({ pedidos: [pedido()] }), [], esperado({ pedidos: [pedEsp('m01@empresa.test')] }));
  assert.deepEqual(ok.pedidos.diferencias, []);
});

test('posibles duplicados: candidato resuelto por id de pedido; inexistente no lanza', () => {
  const e = esperado({ posiblesDuplicados: [{ idOrigen: 'm05@empresa.test', candidatoOrigen: 'm01@empresa.test' }] });
  const pd = (candidato: string) => resultado({
    pedidos: [pedido()],
    posiblesDuplicados: [{ pedidoId: 'P-0002', candidato, idOrigen: 'm05@empresa.test', confianza: 0.7 }],
  });
  assert.deepEqual(evaluar(pd('P-0001'), [], e).posiblesDuplicados, { esperados: 1, marcados: 1, coinciden: 1 });
  assert.deepEqual(evaluar(pd('P-0099'), [], e).posiblesDuplicados, { esperados: 1, marcados: 1, coinciden: 0 });
  const distinto = resultado({
    pedidos: [pedido(), pedido({ id: 'P-0002', mensajes: ['m02@empresa.test'] })],
    posiblesDuplicados: [{ pedidoId: 'P-0003', candidato: 'P-0002', idOrigen: 'm05@empresa.test', confianza: 0.7 }],
  });
  assert.deepEqual(evaluar(distinto, [], e).posiblesDuplicados, { esperados: 1, marcados: 1, coinciden: 0 });
});

test('D5: fusión duplicado con pedidoId inexistente no lanza y cuenta FP', () => {
  const r = resultado({ pedidos: [pedido()], fusiones: [fus('P-0404', 'm02@empresa.test', 'duplicado')] });
  const ev = evaluar(r, [], esperado({ pedidos: [pedEsp('m01@empresa.test')] }));
  assert.equal(ev.duplicados.fp, 1);
});

test('errores de lectura coinciden por archivo y motivo', () => {
  const esp: ErrorLectura[] = [{ archivo: 'correo/m01.eml', motivo: 'sin_fecha' }, { archivo: 'correo/m02.eml', motivo: 'sin_remitente' }];
  const obt: ErrorLectura[] = [{ archivo: 'correo/m01.eml', motivo: 'sin_fecha' }, { archivo: 'correo/m02.eml', motivo: 'eml_invalido' }];
  assert.deepEqual(evaluar(resultado(), obt, esperado({ erroresLectura: esp })).erroresLectura, { esperados: 2, obtenidos: 2, coinciden: 1 });
});

test('la evaluación no contiene contenido', () => {
  const r = resultado({
    pedidos: [pedido({
      tipo: 'proveedor',
      campos: { contraparte: 'SECRETO-CAMPO', proposito: 'SECRETO-PROPOSITO', plazo: 'SECRETO-PLAZO' },
      adjuntos: [{ nombre: 'SECRETO-ADJUNTO.pdf', tipoMime: 'application/pdf', sha256: 'h', bytes: 1 }],
    })],
    avisos: [{ pedidoId: 'P-0001', para: 'laura.gomez@empresa.test', canal: 'correo', faltantes: ['plazo'], texto: 'SECRETO-AVISO', en: '2026-11-16T13:00:00.000Z' }],
  });
  const ev = JSON.stringify(evaluar(r, [], esperado({ pedidos: [pedEsp('m01@empresa.test')] })));
  assert.ok(!ev.includes('SECRETO'));
});

test('metrica: denominadores 0 y valores', () => {
  assert.deepEqual(metrica(0, 0, 0), { vp: 0, fp: 0, fn: 0, precision: 1, recall: 1 });
  assert.deepEqual(metrica(1, 1, 1), { vp: 1, fp: 1, fn: 1, precision: 0.5, recall: 0.5 });
  const m = metrica(0, 2, 0);
  assert.equal(m.precision, 0);
  assert.equal(m.recall, 1);
});

test('entradas vacías', () => {
  const ev = evaluar(resultado(), [], esperado());
  assert.deepEqual(ev, {
    duplicados: metrica(0, 0, 0),
    posiblesDuplicados: { esperados: 0, marcados: 0, coinciden: 0 },
    faltantesAlIngresar: metrica(0, 0, 0),
    pedidos: { esperados: 0, obtenidos: 0, diferencias: [] },
    erroresLectura: { esperados: 0, obtenidos: 0, coinciden: 0 },
  });
});

test('no muta los argumentos', () => {
  const r = resultado({ pedidos: [pedido({ tipo: 'proveedor' })], fusiones: [fus('P-0001', 'm02@empresa.test', 'duplicado')], eventos: [incompleto('P-0001', ['plazo'])] });
  const errs: ErrorLectura[] = [{ archivo: 'correo/m01.eml', motivo: 'sin_fecha' }];
  const e = espDup();
  const copias = [structuredClone(r), structuredClone(errs), structuredClone(e)];
  evaluar(r, errs, e);
  assert.deepEqual([r, errs, e], copias);
});
