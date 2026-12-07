import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mensaje } from './ayudas.ts';
import type {
  Adjunto, DetalleEvento, Esperado, MensajeEntrante, NombreCampo, Pedido, ResultadoIntake,
} from '../../src/intake/tipos.ts';
import { UMBRAL_FUSION } from '../../src/intake/similitud.ts';
import { procesarBandeja } from '../../src/intake/intake.ts';
import { evaluar } from '../../src/intake/evaluar.ts';

// E2E de módulo: las 19 filas de la bandeja de demo (sin c08) armadas en memoria, de punta a punta
// por procesarBandeja y evaluar (CA-7 a CA-21 de la asociación y orquestación).

const L = 'laura.gomez@empresa.test', MR = 'martin.ruiz@empresa.test', S = 'sofia.paz@empresa.test',
      D = 'diego.alvarez@empresa.test', A = 'ana.torres@empresa.test';
const en = (min: number) => new Date(Date.UTC(2026, 10, 16, 12, 0) + min * 60_000).toISOString();
const adj = (sha256: string, nombre: string): Adjunto => ({ nombre, tipoMime: 'application/pdf', sha256, bytes: 1 });

const T_M01 = 'NDA con Acme Logística S.A. para evaluar la integración del sistema de envíos';
const T_C01 = 'Necesito un NDA con Acme Logística para evaluar la integración de envíos, también lo mandé por mail';
const T_M02 = 'Contrato de servicio con Limpiezas Sur S.R.L. Servicio de limpieza de oficinas. Plazo: 12 meses. Para tener las oficinas limpias';
const T_C02 = 'Contrato de servicio con Limpiezas Sur por la limpieza de las oficinas, 12 meses';
const T_M03 = 'Revisar el contrato que nos mandó Gamma Software S.A. por licencias para renovar las licencias de la oficina';
const T_C03 = 'Les paso de nuevo el contrato de Gamma Software S.A. para revisar';
const T_M04 = 'Contrato con proveedor Epsilon Catering S.R.L. para ofrecer catering en eventos internos';
const T_M05 = 'Objeto: catering para eventos\nPlazo: 6 meses';
const T_C04 = 'Necesito un NDA, ¿me ayudan?';
const T_M06 = 'Contraparte: Zeta Seguridad S.A.\nPropósito: compartir los planos del producto nuevo';
const T_C05 = 'Tengo que firmar algo con Omega Datos S.A., ¿me ayudan?';
const T_C06 = 'Es un NDA para compartir el modelo de datos';
const T_M07 = 'NDA con Acme Logística S.A. para compartir el pronóstico de ventas';
const T_M08 = 'NDA con Beta Transportes S.A. para evaluar la integración del sistema de envíos';
const T_C07 = 'Contrato de servicio con Acme Logística, para abastecer el laboratorio\nObjeto: transporte de muestras';
const T_M09 = 'Revisar el acuerdo que nos mandó Delta Consultores S.A. para la consultoría de procesos';
const T_M10 = 'Les adjunto el documento que faltaba';
const T_M12 = '¿En qué quedó el pedido?';

const correo = (n: string, remitente: string, min: number, cuerpo: string, extra: Partial<MensajeEntrante> = {}) =>
  mensaje({ canal: 'correo', idOrigen: `${n}@empresa.test`, remitente, recibidoEn: en(min), cuerpo, ...extra });
const chat = (n: string, remitente: string, min: number, cuerpo: string, extra: Partial<MensajeEntrante> = {}) =>
  mensaje({ canal: 'chat', idOrigen: `chat:${n}`, remitente, recibidoEn: en(min), cuerpo, ...extra });

const M11_MIN = 10 * 14 * 24 * 6;

// Orden de la tabla: filas 1 a 19.
function bandeja(): MensajeEntrante[] {
  return [
    correo('m01', L, 10 * 1, T_M01, { asunto: 'NDA con Acme' }),
    chat('c01', L, 10 * 2, T_C01),
    correo('m02', MR, 10 * 3, T_M02, { asunto: 'Contrato de limpieza' }),
    chat('c02', S, 10 * 4, T_C02),
    correo('m03', D, 10 * 5, T_M03, { asunto: 'Contrato Gamma', adjuntos: [adj('aaa', 'contrato-gamma.pdf')] }),
    chat('c03', D, 10 * 6, T_C03, { adjuntos: [adj('aaa', 'contrato-gamma.pdf')] }),
    correo('m04', A, 10 * 7, T_M04, { asunto: 'Contrato de catering' }),
    correo('m05', A, 10 * 8, T_M05, { asunto: 'Re: Contrato de catering', hiloOrigen: ['m04@empresa.test'] }),
    chat('c04', MR, 10 * 9, T_C04),
    correo('m06', MR, 10 * 10, T_M06, { asunto: 'P-0005 datos del NDA' }),
    chat('c05', L, 10 * 11, T_C05),
    chat('c06', L, 10 * 12, T_C06, { hiloOrigen: ['chat:c05'] }),
    correo('m07', D, 10 * 13, T_M07, { asunto: 'Otro NDA con Acme' }),
    correo('m08', S, 10 * 14, T_M08, { asunto: 'NDA con Beta' }),
    chat('c07', MR, 10 * 15, T_C07),
    correo('m09', L, 10 * 16, T_M09, { asunto: 'Revisión del acuerdo con Delta' }),
    correo('m10', L, 10 * 17, T_M10, {
      asunto: 'Re: Revisión del acuerdo con Delta', hiloOrigen: ['m09@empresa.test'],
      adjuntos: [adj('bbb', 'acuerdo-delta.pdf')],
    }),
    correo('m11', MR, M11_MIN, T_M02, { asunto: 'Contrato de limpieza otra vez' }),
    correo('m12', A, M11_MIN + 60, T_M12, { asunto: 'Consulta P-0001' }),
  ];
}

// Como los entrega bandeja.ts: chats primero, después correos.
function mezclada(): MensajeEntrante[] {
  const b = bandeja();
  return [...b.filter((m) => m.canal === 'chat').reverse(), ...b.filter((m) => m.canal === 'correo').reverse()];
}

const origen = (id: string) => ({ idOrigen: id, motivo: 'origen' as const });
const dup = (id: string) => ({ idOrigen: id, motivo: 'duplicado' as const });
const hilo = (id: string) => ({ idOrigen: id, motivo: 'hilo' as const });
const porId = (id: string) => ({ idOrigen: id, motivo: 'id_en_asunto' as const });

const ESPERADO: Esperado = {
  pedidos: [
    { mensajes: [origen('m01@empresa.test'), dup('chat:c01')], tipo: 'nda', estado: 'recibido', solicitantes: [L], faltantesAlIngresar: [], faltantes: [] },
    { mensajes: [origen('m02@empresa.test'), dup('chat:c02'), dup('m11@empresa.test')], tipo: 'proveedor', estado: 'recibido', solicitantes: [MR, S], faltantesAlIngresar: [], faltantes: [] },
    { mensajes: [origen('m03@empresa.test'), dup('chat:c03')], tipo: 'revision_documento', estado: 'recibido', solicitantes: [D], faltantesAlIngresar: [], faltantes: [] },
    { mensajes: [origen('m04@empresa.test'), hilo('m05@empresa.test')], tipo: 'proveedor', estado: 'recibido', solicitantes: [A], faltantesAlIngresar: ['objeto_servicio', 'plazo'], faltantes: [] },
    { mensajes: [origen('chat:c04'), porId('m06@empresa.test')], tipo: 'nda', estado: 'recibido', solicitantes: [MR], faltantesAlIngresar: ['contraparte', 'proposito'], faltantes: [] },
    { mensajes: [origen('chat:c05'), hilo('chat:c06')], tipo: 'nda', estado: 'recibido', solicitantes: [L], faltantesAlIngresar: ['tipo'], faltantes: [] },
    { mensajes: [origen('m07@empresa.test')], tipo: 'nda', estado: 'recibido', solicitantes: [D], faltantesAlIngresar: [], faltantes: [] },
    { mensajes: [origen('m08@empresa.test')], tipo: 'nda', estado: 'recibido', solicitantes: [S], faltantesAlIngresar: [], faltantes: [] },
    { mensajes: [origen('chat:c07')], tipo: 'proveedor', estado: 'incompleto', solicitantes: [MR], faltantesAlIngresar: ['plazo'], faltantes: ['plazo'] },
    { mensajes: [origen('m09@empresa.test'), hilo('m10@empresa.test')], tipo: 'revision_documento', estado: 'recibido', solicitantes: [L], faltantesAlIngresar: ['documento_adjunto'], faltantes: [] },
    { mensajes: [origen('m12@empresa.test')], tipo: 'desconocido', estado: 'incompleto', solicitantes: [A], faltantesAlIngresar: ['tipo'], faltantes: ['tipo'] },
  ],
  posiblesDuplicados: [{ idOrigen: 'm07@empresa.test', candidatoOrigen: 'm01@empresa.test' }],
  erroresLectura: [],
};

const pedido = (r: ResultadoIntake, id: string): Pedido => {
  const p = r.pedidos.find((x) => x.id === id);
  assert.ok(p, `falta ${id}`);
  return p;
};
const fusionesPor = (r: ResultadoIntake, motivo: string) =>
  r.fusiones.filter((f) => f.motivo === motivo).map((f) => [f.idOrigen, f.pedidoId]);
const faltantesAlIngresar = (r: ResultadoIntake, id: string): NombreCampo[] | undefined =>
  r.eventos.find((e) => e.pedidoId === id && e.accion === 'pedido_incompleto')?.detalle.campos;

test('CA-7: 11 pedidos P-0001..P-0011 en el orden de la tabla y dos corridas dan el mismo JSON', () => {
  const r = procesarBandeja(mezclada());
  assert.deepEqual(r.pedidos.map((p) => p.id), Array.from({ length: 11 }, (_, i) => `P-${String(i + 1).padStart(4, '0')}`));
  assert.deepEqual(r.pedidos.map((p) => p.mensajes[0]), [
    'm01@empresa.test', 'm02@empresa.test', 'm03@empresa.test', 'm04@empresa.test', 'chat:c04', 'chat:c05',
    'm07@empresa.test', 'm08@empresa.test', 'chat:c07', 'm09@empresa.test', 'm12@empresa.test',
  ]);
  assert.equal(JSON.stringify(procesarBandeja(mezclada())), JSON.stringify(r));
  assert.equal(JSON.stringify(procesarBandeja(bandeja())), JSON.stringify(r));
});

test('CA-9, CA-11: 6 pedidos con faltantes al ingresar y un aviso por cada pedido_incompleto', () => {
  const r = procesarBandeja(mezclada());
  const esperados: Record<string, NombreCampo[]> = {
    'P-0004': ['objeto_servicio', 'plazo'], 'P-0005': ['contraparte', 'proposito'], 'P-0006': ['tipo'],
    'P-0009': ['plazo'], 'P-0010': ['documento_adjunto'], 'P-0011': ['tipo'],
  };
  const incompletos = r.eventos.filter((e) => e.accion === 'pedido_incompleto');
  assert.deepEqual(incompletos.map((e) => e.pedidoId), Object.keys(esperados));
  for (const [id, campos] of Object.entries(esperados)) assert.deepEqual(faltantesAlIngresar(r, id), campos, id);
  assert.equal(r.avisos.length, 6);
  for (const e of incompletos) {
    const avisos = r.avisos.filter((a) => a.pedidoId === e.pedidoId);
    assert.equal(avisos.length, 1, e.pedidoId);
    assert.deepEqual(avisos[0]?.faltantes, e.detalle.campos);
    assert.deepEqual(Object.keys(avisos[0] ?? {}).sort(), ['canal', 'en', 'faltantes', 'para', 'pedidoId', 'texto']);
  }
  assert.equal(pedido(r, 'P-0006').faltantes.length, 0);
  assert.equal(r.avisos.find((a) => a.pedidoId === 'P-0006')?.canal, 'chat');
});

test('CA-12, CA-13: fusiones por hilo (m05, c06, m10) y por ID en el asunto (m06)', () => {
  const r = procesarBandeja(mezclada());
  assert.deepEqual(fusionesPor(r, 'hilo').sort(), [
    ['chat:c06', 'P-0006'], ['m05@empresa.test', 'P-0004'], ['m10@empresa.test', 'P-0010'],
  ]);
  assert.deepEqual(fusionesPor(r, 'id_en_asunto'), [['m06@empresa.test', 'P-0005']]);
  assert.ok(r.fusiones.filter((f) => f.motivo !== 'duplicado').every((f) => f.confianza === 1));
});

test('CA-16, CA-17: fusiones por duplicado y solicitantes de P-0001, P-0002 y P-0003', () => {
  const r = procesarBandeja(mezclada());
  assert.deepEqual(fusionesPor(r, 'duplicado').sort(), [
    ['chat:c01', 'P-0001'], ['chat:c02', 'P-0002'], ['chat:c03', 'P-0003'], ['m11@empresa.test', 'P-0002'],
  ]);
  assert.deepEqual(pedido(r, 'P-0002').solicitantes, [MR, S]);
  assert.deepEqual(pedido(r, 'P-0001').solicitantes, [L]);
  assert.deepEqual(pedido(r, 'P-0003').solicitantes, [D]);
  const agregados = r.eventos.filter((e) => e.accion === 'solicitante_agregado');
  assert.ok(agregados.some((e) => e.pedidoId === 'P-0002' && e.detalle.solicitante === S && e.detalle.motivo === 'duplicado'));
  assert.ok(!agregados.some((e) => e.pedidoId === 'P-0001' || e.pedidoId === 'P-0003'));
});

test('CA-18: m07 crea P-0007 con posible duplicado de P-0001', () => {
  const r = procesarBandeja(mezclada());
  assert.equal(r.posiblesDuplicados.length, 1);
  const p = r.posiblesDuplicados[0];
  assert.equal(p?.pedidoId, 'P-0007');
  assert.equal(p?.candidato, 'P-0001');
  assert.equal(p?.idOrigen, 'm07@empresa.test');
  assert.deepEqual(pedido(r, 'P-0001').mensajes, ['m01@empresa.test', 'chat:c01']);
});

test('m11, el mismo pedido de m02 catorce días después, se fusiona con P-0002: la fecha no cuenta', () => {
  const r = procesarBandeja(mezclada());
  assert.deepEqual(pedido(r, 'P-0002').mensajes, ['m02@empresa.test', 'chat:c02', 'm11@empresa.test']);
  const f = r.fusiones.find((x) => x.idOrigen === 'm11@empresa.test');
  assert.equal(f?.motivo, 'duplicado');
  assert.ok((f?.confianza ?? 0) >= UMBRAL_FUSION);
  assert.equal(r.derivaciones.filter((d) => d.pedidoId === 'P-0002').length, 1);
});

test('CA-19: m08 y c07 crean P-0008 y P-0009 sin fusión ni posible duplicado', () => {
  const r = procesarBandeja(mezclada());
  for (const [id, mid] of [['P-0008', 'm08@empresa.test'], ['P-0009', 'chat:c07']] as const) {
    assert.deepEqual(pedido(r, id).mensajes, [mid], id);
    assert.ok(!r.fusiones.some((f) => f.idOrigen === mid), mid);
    assert.ok(!r.posiblesDuplicados.some((d) => d.idOrigen === mid), mid);
  }
});

test('CA-14b: P-0011 es desconocido y P-0001 conserva solo a Laura', () => {
  const r = procesarBandeja(mezclada());
  assert.equal(pedido(r, 'P-0011').tipo, 'desconocido');
  assert.deepEqual(pedido(r, 'P-0011').solicitantes, [A]);
  assert.deepEqual(pedido(r, 'P-0001').solicitantes, [L]);
  assert.ok(!r.fusiones.some((f) => f.idOrigen === 'm12@empresa.test'));
});

test('CA-15: P-0006 termina nda y recibido, con la contraparte de c05', () => {
  const p = pedido(procesarBandeja(mezclada()), 'P-0006');
  assert.equal(p.tipo, 'nda');
  assert.equal(p.estado, 'recibido');
  assert.deepEqual(p.faltantes, []);
  assert.match(p.campos.contraparte ?? '', /Omega Datos/);
});

test('CA-20: 9 derivaciones con pedidoId distintos y dos incompletos finales', () => {
  const r = procesarBandeja(mezclada());
  assert.equal(r.derivaciones.length, 9);
  assert.equal(new Set(r.derivaciones.map((d) => d.pedidoId)).size, 9);
  assert.equal(r.eventos.filter((e) => e.accion === 'derivado_a_triage').length, 9);
  assert.deepEqual(r.pedidos.filter((p) => p.estado === 'incompleto').map((p) => p.id), ['P-0009', 'P-0011']);
  const sinDerivar = r.pedidos.map((p) => p.id).filter((id) => !r.derivaciones.some((d) => d.pedidoId === id));
  assert.deepEqual(sinDerivar, ['P-0009', 'P-0011']);
});

test('CA-21: claves de detalle válidas, sin undefined y sin asuntos, cuerpos ni valores de campos', () => {
  const entrada = mezclada();
  const r = procesarBandeja(entrada);
  const permitidas: ReadonlySet<keyof DetalleEvento> = new Set<keyof DetalleEvento>([
    'idOrigen', 'canal', 'motivo', 'confianza', 'campos', 'solicitante', 'candidato', 'tipo',
  ]);
  const horas = new Set(entrada.map((m) => m.recibidoEn));
  for (const e of r.eventos) {
    assert.equal(e.actor, 'intake');
    assert.ok(horas.has(e.en), `${e.accion} en ${e.en}`);
    for (const [k, v] of Object.entries(e.detalle)) {
      assert.ok(permitidas.has(k as keyof DetalleEvento), `clave ${k} en ${e.accion}`);
      assert.notEqual(v, undefined, `${k} undefined en ${e.accion}`);
    }
  }
  for (const a of r.avisos) for (const v of Object.values(a)) assert.notEqual(v, undefined);
  const salida = JSON.stringify(r.eventos) + JSON.stringify(r.avisos);
  const prohibidos = new Set<string>();
  for (const m of entrada) {
    if (m.asunto !== undefined) prohibidos.add(m.asunto);
    for (const linea of m.cuerpo.split('\n')) if (linea.length > 12) prohibidos.add(linea);
  }
  for (const p of r.pedidos) for (const v of Object.values(p.campos)) prohibidos.add(v);
  for (const s of prohibidos) assert.ok(!salida.includes(s), `filtra: ${s}`);
});

test('evaluar: duplicados y faltantes al ingresar con precisión y recall 1, sin diferencias de pedidos', () => {
  const ev = evaluar(procesarBandeja(mezclada()), [], ESPERADO);
  assert.deepEqual(ev.pedidos.diferencias, []);
  assert.equal(ev.pedidos.esperados, 11);
  assert.equal(ev.pedidos.obtenidos, 11);
  assert.equal(ev.duplicados.precision, 1);
  assert.equal(ev.duplicados.recall, 1);
  assert.equal(ev.duplicados.vp, 4);
  assert.equal(ev.faltantesAlIngresar.precision, 1);
  assert.equal(ev.faltantesAlIngresar.recall, 1);
  assert.equal(ev.faltantesAlIngresar.vp, 8);
  assert.deepEqual(ev.posiblesDuplicados, { esperados: 1, marcados: 1, coinciden: 1 });
});

test('CA-14a: Ana responde en el hilo de m01 y se suma a P-0001 por hilo, aun con el texto idéntico', () => {
  const base = () => [
    correo('m01', L, 10, T_M01, { asunto: 'NDA con Acme' }),
    chat('c01', L, 20, T_C01),
  ];
  for (const cuerpo of [T_M12, T_M01]) {
    const r = procesarBandeja([
      ...base(),
      correo('r-ana', A, 30, cuerpo, { asunto: 'Re: NDA Acme', hiloOrigen: ['m01@empresa.test'] }),
    ]);
    assert.equal(r.pedidos.length, 1);
    assert.deepEqual(pedido(r, 'P-0001').solicitantes, [L, A]);
    assert.deepEqual(r.fusiones.map((f) => [f.idOrigen, f.motivo]), [['chat:c01', 'duplicado'], ['r-ana@empresa.test', 'hilo']]);
    assert.equal(r.fusiones[1]?.confianza, 1);
    assert.equal(r.posiblesDuplicados.length, 0);
    const agregados = r.eventos.filter((e) => e.accion === 'solicitante_agregado');
    assert.equal(agregados.length, 1);
    assert.deepEqual(agregados[0]?.detalle, { solicitante: A, motivo: 'hilo', confianza: 1 });
  }
});

test('CA-14b: ID de P-0001 en el asunto de Ana no asocia por ID y sin parecido no la suma; con texto duplicado sí, por duplicado', () => {
  const m01 = correo('m01', L, 10, T_M01, { asunto: 'NDA con Acme' });
  const sinParecido = procesarBandeja([m01, correo('a1', A, 20, T_M12, { asunto: 'Consulta P-0001' })]);
  assert.equal(sinParecido.pedidos.length, 2);
  assert.deepEqual(pedido(sinParecido, 'P-0001').solicitantes, [L]);
  assert.equal(sinParecido.fusiones.length, 0);

  const conTexto = procesarBandeja([m01, correo('a2', A, 20, T_C01, { asunto: 'P-0001' })]);
  assert.equal(conTexto.pedidos.length, 1);
  assert.deepEqual(conTexto.fusiones.map((f) => f.motivo), ['duplicado']);
  assert.deepEqual(pedido(conTexto, 'P-0001').solicitantes, [L, A]);
  const agregado = conTexto.eventos.find((e) => e.accion === 'solicitante_agregado');
  assert.equal(agregado?.detalle.motivo, 'duplicado');
  assert.equal(agregado?.detalle.solicitante, A);
});
