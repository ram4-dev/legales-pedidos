import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TIPOS_COMANDO, decidir, huellaDe } from '../../src/contrato/index.ts';
import { USUARIOS, contextoFicticio } from '../permisos-falso.ts';
import type { ComandoGestor, Decision, EstadoGestor, PedidoGestor, Ruta, TipoComando } from '../../src/contrato/index.ts';

const AHORA = '2026-12-02T10:00:00.000Z';
const OTRO_AHORA = '2026-12-09T18:30:00.000Z';
const ctx = contextoFicticio(AHORA);
const ID = 'P-0004';
let n = 0;
const rid = (): string => `req-${(n += 1)}`;

// Un pedido en cada estado, con su responsable. Solo las de ruta tienen la cola vacía de responsable si se pide.
function pedidoEn(estado: EstadoGestor, responsable: string | null = null): PedidoGestor {
  const base = { id: ID, tipo: 'nda', falta: [], aplicados: [] } as const;
  switch (estado) {
    case 'en_triage': return { ...base, estado };
    case 'en_plantilla':
    case 'en_redaccion':
    case 'en_revision_especializada': return { ...base, estado, responsable };
    case 'listo_para_entrega':
    case 'completado': return { ...base, estado, ruta: 'plantilla', responsable: responsable ?? 'carla' };
  }
}
const PROPIETARIO: Readonly<Record<EstadoGestor, string>> = {
  en_triage: 'carla', en_plantilla: 'carla', en_redaccion: 'julia', en_revision_especializada: 'tomas', listo_para_entrega: 'carla', completado: 'carla',
};
const propio = (estado: EstadoGestor): PedidoGestor => pedidoEn(estado, PROPIETARIO[estado]);

function aplicado(d: Decision): Extract<Decision, { clase: 'aplicado' }> {
  assert.equal(d.clase, 'aplicado', JSON.stringify(d));
  if (d.clase !== 'aplicado') throw new Error('no aplicado');
  return d;
}
type ComandoSimple = Extract<ComandoGestor, { readonly tipo: 'tomar' | 'escalar' | 'marcar_listo' | 'completar' }>;
const cmd = (tipo: ComandoSimple['tipo'], por: string): ComandoSimple => ({ tipo, requestId: rid(), pedidoId: ID, por });

// --- CA-C18 ---
interface Fila {
  readonly nombre: string; readonly antes: PedidoGestor | undefined; readonly comando: ComandoGestor;
  readonly estado: EstadoGestor; readonly responsable?: string | null; readonly ruta?: Ruta;
  readonly de: EstadoGestor | null; readonly actor: 'gestor' | 'triage' | string;
}
const FILAS: readonly Fila[] = [
  { nombre: '(no existe) + ingresar → en_triage', antes: undefined, comando: { tipo: 'ingresar', requestId: rid(), pedidoId: ID, tipoPedido: 'nda' },
    estado: 'en_triage', de: null, actor: 'gestor' },
  { nombre: 'en_triage + asignar_ruta plantilla → en_plantilla', antes: pedidoEn('en_triage'), comando: { tipo: 'asignar_ruta', requestId: rid(), pedidoId: ID, ruta: 'plantilla' },
    estado: 'en_plantilla', responsable: null, de: 'en_triage', actor: 'triage' },
  { nombre: 'en_triage + asignar_ruta redaccion → en_redaccion', antes: pedidoEn('en_triage'), comando: { tipo: 'asignar_ruta', requestId: rid(), pedidoId: ID, ruta: 'redaccion' },
    estado: 'en_redaccion', responsable: null, de: 'en_triage', actor: 'triage' },
  { nombre: 'en_triage + asignar_ruta revision_especializada → en_revision_especializada', antes: pedidoEn('en_triage'),
    comando: { tipo: 'asignar_ruta', requestId: rid(), pedidoId: ID, ruta: 'revision_especializada' },
    estado: 'en_revision_especializada', responsable: null, de: 'en_triage', actor: 'triage' },
  { nombre: 'en_plantilla + escalar → en_revision_especializada', antes: propio('en_plantilla'), comando: cmd('escalar', 'carla'),
    estado: 'en_revision_especializada', responsable: null, de: 'en_plantilla', actor: 'carla' },
  { nombre: 'en_plantilla + marcar_listo → listo_para_entrega', antes: propio('en_plantilla'), comando: cmd('marcar_listo', 'carla'),
    estado: 'listo_para_entrega', responsable: 'carla', ruta: 'plantilla', de: 'en_plantilla', actor: 'carla' },
  { nombre: 'en_redaccion + marcar_listo → listo_para_entrega', antes: propio('en_redaccion'), comando: cmd('marcar_listo', 'julia'),
    estado: 'listo_para_entrega', responsable: 'julia', ruta: 'redaccion', de: 'en_redaccion', actor: 'julia' },
  { nombre: 'en_revision_especializada + marcar_listo → listo_para_entrega', antes: propio('en_revision_especializada'), comando: cmd('marcar_listo', 'tomas'),
    estado: 'listo_para_entrega', responsable: 'tomas', ruta: 'revision_especializada', de: 'en_revision_especializada', actor: 'tomas' },
  { nombre: 'listo_para_entrega + completar → completado', antes: propio('listo_para_entrega'), comando: cmd('completar', 'carla'),
    estado: 'completado', responsable: 'carla', ruta: 'plantilla', de: 'listo_para_entrega', actor: 'carla' },
];
for (const f of FILAS) {
  test(`CA-C18: ${f.nombre}`, () => {
    const congelado = f.antes === undefined ? undefined : structuredClone(f.antes);
    const r = aplicado(decidir(f.antes, f.comando, ctx));
    assert.equal(r.pedido.estado, f.estado);
    if (f.responsable !== undefined) assert.equal('responsable' in r.pedido ? r.pedido.responsable : undefined, f.responsable);
    if (f.ruta !== undefined) assert.equal('ruta' in r.pedido ? r.pedido.ruta : undefined, f.ruta);
    assert.equal(r.hecho.de, f.de);
    assert.equal(r.hecho.a, f.estado);
    assert.equal(r.hecho.requestId, f.comando.requestId);
    assert.equal(r.hecho.pedidoId, ID);
    assert.equal(r.hecho.en, AHORA);
    assert.equal('id' in r.hecho, false);
    assert.deepEqual(r.hecho.actor, f.actor === 'gestor' || f.actor === 'triage' ? { clase: 'modulo', modulo: f.actor } : { clase: 'usuario', id: f.actor });
    assert.deepEqual(r.pedido.aplicados.at(-1), { requestId: f.comando.requestId, huella: huellaDe(f.comando) });
    assert.deepEqual(f.antes, congelado);
  });
}

// --- CA-C19 ---
test('CA-C19: tomar, pedir_datos y subir_version no cambian el estado y el hecho tiene de === a', () => {
  const tomar = aplicado(decidir(pedidoEn('en_plantilla'), cmd('tomar', 'carla'), ctx));
  assert.equal(tomar.pedido.estado, 'en_plantilla');
  assert.equal('responsable' in tomar.pedido ? tomar.pedido.responsable : undefined, 'carla');
  assert.equal(tomar.hecho.accion, 'tomado');
  assert.equal(tomar.hecho.de, 'en_plantilla');
  assert.equal(tomar.hecho.a, 'en_plantilla');

  const antes = propio('en_redaccion');
  const pedir = aplicado(decidir(antes, { tipo: 'pedir_datos', requestId: rid(), pedidoId: ID, por: 'julia', faltan: ['plazo'] }, ctx));
  assert.equal(pedir.pedido.estado, 'en_redaccion');
  assert.deepEqual(pedir.pedido.falta, ['plazo']);
  assert.equal('responsable' in pedir.pedido ? pedir.pedido.responsable : undefined, 'julia');
  assert.equal(pedir.hecho.de, pedir.hecho.a);

  const subir = aplicado(decidir(antes, { tipo: 'subir_version', requestId: rid(), pedidoId: ID, por: 'julia', sha256: 'a'.repeat(64), bytes: 10 }, ctx));
  assert.equal(subir.pedido.estado, 'en_redaccion');
  assert.deepEqual({ ...subir.pedido, aplicados: [] }, { ...antes, aplicados: [] });
  assert.equal(subir.pedido.aplicados.length, 1);
  assert.equal(subir.hecho.accion, 'version_subida');
  assert.equal(subir.hecho.de, subir.hecho.a);
});

// --- CA-C20 (matriz literal, no derivada de ESTADOS_DONDE_VALE) ---
const INVALIDOS: readonly (readonly [TipoComando, readonly EstadoGestor[]])[] = [
  ['asignar_ruta', ['en_plantilla', 'en_redaccion', 'en_revision_especializada', 'listo_para_entrega', 'completado']],
  ['tomar', ['en_triage', 'listo_para_entrega', 'completado']],
  ['escalar', ['en_triage', 'en_redaccion', 'en_revision_especializada', 'listo_para_entrega', 'completado']],
  ['pedir_datos', ['en_triage', 'listo_para_entrega', 'completado']],
  ['subir_version', ['en_triage', 'listo_para_entrega', 'completado']],
  ['marcar_listo', ['en_triage', 'listo_para_entrega', 'completado']],
  ['completar', ['en_triage', 'en_plantilla', 'en_redaccion', 'en_revision_especializada', 'completado']],
];
function comandoDe(tipo: TipoComando, por: string): ComandoGestor {
  const base = { requestId: rid(), pedidoId: ID };
  switch (tipo) {
    case 'ingresar': return { ...base, tipo, tipoPedido: 'nda' };
    case 'asignar_ruta': return { ...base, tipo, ruta: 'plantilla' };
    case 'pedir_datos': return { ...base, tipo, por, faltan: ['plazo'] };
    case 'subir_version': return { ...base, tipo, por, sha256: 'b'.repeat(64), bytes: 1 };
    default: return { ...base, tipo, por };
  }
}
for (const [comando, estados] of INVALIDOS) {
  for (const estado of estados) {
    test(`CA-C20: ${estado} + ${comando} da transicion_invalida`, () => {
      const d = decidir(propio(estado), comandoDe(comando, PROPIETARIO[estado]), ctx);
      assert.deepEqual(d, { clase: 'error', error: 'transicion_invalida', estado, comando });
    });
  }
}

// --- CA-C21 ---
test('CA-C21: usuario_desconocido, no_es_de_legales, otra_tarea, ya_tomado y no_es_responsable', () => {
  const enPlantilla = propio('en_plantilla');
  const sinDueno = pedidoEn('en_plantilla');
  assert.deepEqual(decidir(enPlantilla, cmd('tomar', 'nadie'), ctx), { clase: 'error', error: 'usuario_desconocido' });
  for (const por of ['laura', 'beto']) {
    assert.deepEqual(decidir(enPlantilla, cmd('tomar', por), ctx), { clase: 'error', error: 'no_es_de_legales' }, por);
  }
  assert.deepEqual(decidir(sinDueno, cmd('tomar', 'julia'), ctx), { clase: 'error', error: 'otra_tarea', tarea: 'redaccion', ruta: 'plantilla' });
  assert.deepEqual(decidir(enPlantilla, cmd('tomar', 'pablo'), ctx), { clase: 'error', error: 'ya_tomado', responsable: 'carla' });
  for (const tipo of ['escalar', 'marcar_listo'] as const) {
    assert.deepEqual(decidir(enPlantilla, cmd(tipo, 'pablo'), ctx), { clase: 'error', error: 'no_es_responsable' }, tipo);
    assert.deepEqual(decidir(sinDueno, cmd(tipo, 'carla'), ctx), { clase: 'error', error: 'no_es_responsable' }, `${tipo} sin responsable`);
  }
  assert.deepEqual(decidir(enPlantilla, comandoDe('pedir_datos', 'pablo'), ctx), { clase: 'error', error: 'no_es_responsable' });
  assert.deepEqual(decidir(enPlantilla, comandoDe('subir_version', 'pablo'), ctx), { clase: 'error', error: 'no_es_responsable' });
  for (const tipo of ['pedir_datos', 'subir_version'] as const) {
    assert.deepEqual(decidir(sinDueno, comandoDe(tipo, 'carla'), ctx), { clase: 'error', error: 'no_es_responsable' }, `${tipo} sin responsable`);
  }
  assert.deepEqual(decidir(propio('listo_para_entrega'), cmd('completar', 'pablo'), ctx), { clase: 'error', error: 'no_es_responsable' });
});

test('CA-C21: tomar lo propio e ingresar lo existente dan sin_cambio ya_estaba; lo inexistente da pedido_inexistente', () => {
  const enPlantilla = propio('en_plantilla');
  assert.deepEqual(decidir(enPlantilla, cmd('tomar', 'carla'), ctx), { clase: 'sin_cambio', motivo: 'ya_estaba', pedido: enPlantilla });
  const existente = pedidoEn('en_triage');
  assert.deepEqual(decidir(existente, comandoDe('ingresar', 'x'), ctx), { clase: 'sin_cambio', motivo: 'ya_estaba', pedido: existente });
  for (const tipo of TIPOS_COMANDO.filter((t) => t !== 'ingresar')) {
    assert.deepEqual(decidir(undefined, comandoDe(tipo, 'carla'), ctx), { clase: 'error', error: 'pedido_inexistente' }, tipo);
  }
});

// --- CA-C22 ---
test('CA-C22: escalar deja el pedido en la cola de revisión; carla no puede tomarlo y tomas sí', () => {
  const antes: PedidoGestor = { ...propio('en_plantilla'), falta: ['plazo'] };
  const escalado = aplicado(decidir(antes, cmd('escalar', 'carla'), ctx)).pedido;
  assert.equal(escalado.estado, 'en_revision_especializada');
  assert.equal('responsable' in escalado ? escalado.responsable : 'x', null);
  assert.deepEqual(escalado.falta, ['plazo']);
  assert.deepEqual(decidir(escalado, cmd('tomar', 'carla'), ctx), { clase: 'error', error: 'otra_tarea', tarea: 'plantilla', ruta: 'revision_especializada' });
  const tomado = aplicado(decidir(escalado, cmd('tomar', 'tomas'), ctx)).pedido;
  assert.equal('responsable' in tomado ? tomado.responsable : 'x', 'tomas');
});

// --- CA-C23 ---
test('CA-C23: pedir_datos normaliza, repetirlo da ya_estaba, [] borra y marcar_listo con falta da faltan_datos', () => {
  const pedir = (p: PedidoGestor, faltan: readonly ('plazo' | 'contraparte')[]): Decision =>
    decidir(p, { tipo: 'pedir_datos', requestId: rid(), pedidoId: ID, por: 'carla', faltan }, ctx);
  const r = aplicado(pedir(propio('en_plantilla'), ['plazo', 'contraparte', 'plazo']));
  assert.deepEqual(r.pedido.falta, ['contraparte', 'plazo']);
  assert.ok(r.hecho.accion === 'datos_pedidos' && JSON.stringify(r.hecho.faltan) === JSON.stringify(['contraparte', 'plazo']));
  for (const lista of [['contraparte', 'plazo'], ['plazo', 'contraparte'], ['plazo', 'plazo', 'contraparte']] as const) {
    assert.deepEqual(pedir(r.pedido, lista), { clase: 'sin_cambio', motivo: 'ya_estaba', pedido: r.pedido }, lista.join());
  }
  assert.deepEqual(decidir(r.pedido, cmd('marcar_listo', 'carla'), ctx), { clase: 'error', error: 'faltan_datos', falta: ['contraparte', 'plazo'] });
  const limpio = aplicado(pedir(r.pedido, []));
  assert.deepEqual(limpio.pedido.falta, []);
  assert.equal(aplicado(decidir(limpio.pedido, cmd('marcar_listo', 'carla'), ctx)).pedido.estado, 'listo_para_entrega');
});

// --- CA-C24 ---
const CASOS_REPETIDO: readonly (readonly [string, PedidoGestor | undefined, ComandoGestor])[] = [
  ['ingresar', undefined, { tipo: 'ingresar', requestId: 'r-ing', pedidoId: ID, tipoPedido: 'nda' }],
  ['asignar_ruta', pedidoEn('en_triage'), { tipo: 'asignar_ruta', requestId: 'r-asig', pedidoId: ID, ruta: 'redaccion' }],
  ['tomar', pedidoEn('en_plantilla'), { tipo: 'tomar', requestId: 'r-tom', pedidoId: ID, por: 'carla' }],
  ['escalar', propio('en_plantilla'), { tipo: 'escalar', requestId: 'r-esc', pedidoId: ID, por: 'carla' }],
  ['pedir_datos', propio('en_plantilla'), { tipo: 'pedir_datos', requestId: 'r-ped', pedidoId: ID, por: 'carla', faltan: ['plazo'] }],
  ['subir_version', propio('en_plantilla'), { tipo: 'subir_version', requestId: 'r-sub', pedidoId: ID, por: 'carla', sha256: 'c'.repeat(64), bytes: 5 }],
  ['marcar_listo', propio('en_plantilla'), { tipo: 'marcar_listo', requestId: 'r-lis', pedidoId: ID, por: 'carla' }],
  ['completar', propio('listo_para_entrega'), { tipo: 'completar', requestId: 'r-com', pedidoId: ID, por: 'carla' }],
];
for (const [nombre, antes, comando] of CASOS_REPETIDO) {
  test(`CA-C24: ${nombre} repetido con el mismo requestId da sin_cambio repetido y el mismo pedido`, () => {
    const primero = aplicado(decidir(antes, comando, ctx));
    const segundo = decidir(primero.pedido, comando, contextoFicticio(OTRO_AHORA));
    assert.deepEqual(segundo, { clase: 'sin_cambio', motivo: 'repetido', pedido: primero.pedido });
    assert.equal('hecho' in segundo, false);
  });
}

test('CA-C24: un requestId repetido después de que el pedido avanzó sigue siendo repetido', () => {
  const tomar = cmd('tomar', 'carla');
  const p1 = aplicado(decidir(pedidoEn('en_plantilla'), tomar, ctx)).pedido;
  const p2 = aplicado(decidir(p1, cmd('marcar_listo', 'carla'), ctx)).pedido;
  assert.equal(p2.estado, 'listo_para_entrega');
  assert.deepEqual(decidir(p2, tomar, ctx), { clase: 'sin_cambio', motivo: 'repetido', pedido: p2 });
});

test('CA-C24: el mismo requestId con otro contenido da request_id_reusado', () => {
  const reusado = { clase: 'error', error: 'request_id_reusado' };
  const tomar = cmd('tomar', 'carla');
  const p = aplicado(decidir(pedidoEn('en_plantilla'), tomar, ctx)).pedido;
  assert.deepEqual(decidir(p, { ...tomar, por: 'pablo' }, ctx), reusado);
  const ruta = aplicado(decidir(pedidoEn('en_triage'), { tipo: 'asignar_ruta', requestId: 'rr', pedidoId: ID, ruta: 'plantilla' }, ctx)).pedido;
  assert.deepEqual(decidir(ruta, { tipo: 'asignar_ruta', requestId: 'rr', pedidoId: ID, ruta: 'redaccion' }, ctx), reusado);
  const pedir = aplicado(decidir(propio('en_plantilla'), { tipo: 'pedir_datos', requestId: 'rf', pedidoId: ID, por: 'carla', faltan: ['plazo'] }, ctx)).pedido;
  assert.deepEqual(decidir(pedir, { tipo: 'pedir_datos', requestId: 'rf', pedidoId: ID, por: 'carla', faltan: ['contraparte'] }, ctx), reusado);
  // otro tipo de comando con el mismo requestId también es otro contenido
  assert.deepEqual(decidir(p, { ...tomar, tipo: 'escalar' }, ctx), reusado);
});

test('CA-C24: huellaDe ignora requestId y el orden de faltan', () => {
  const a = cmd('tomar', 'carla');
  assert.equal(huellaDe(a), huellaDe({ ...a, requestId: 'otro' }));
  assert.notEqual(huellaDe(a), huellaDe({ ...a, por: 'pablo' }));
  const f = (faltan: readonly ('plazo' | 'contraparte')[]): ComandoGestor => ({ tipo: 'pedir_datos', requestId: rid(), pedidoId: ID, por: 'carla', faltan });
  assert.equal(huellaDe(f(['plazo', 'contraparte'])), huellaDe(f(['contraparte', 'plazo', 'plazo'])));
  assert.notEqual(huellaDe(f(['plazo'])), huellaDe(f(['contraparte'])));
  assert.notEqual(huellaDe(comandoDe('tomar', 'carla')), huellaDe(comandoDe('escalar', 'carla')));
  assert.equal(typeof huellaDe(comandoDe('subir_version', 'carla')), 'string');
});

// --- CA-C25 ---
function congelar<T>(x: T): T {
  if (typeof x === 'object' && x !== null) {
    for (const v of Object.values(x)) congelar(v);
    Object.freeze(x);
  }
  return x;
}
test('CA-C25: decidir nunca lanza, no muta sus argumentos y es determinista en todo estado × comando × usuario', () => {
  const estados: readonly (EstadoGestor | 'no_existe')[] = [
    'no_existe', 'en_triage', 'en_plantilla', 'en_redaccion', 'en_revision_especializada', 'listo_para_entrega', 'completado',
  ];
  const usuarios = [...USUARIOS.map((u) => u.id), 'nadie'];
  let casos = 0;
  for (const estado of estados) {
    for (const tipo of TIPOS_COMANDO) {
      for (const por of usuarios) {
        for (const responsable of [null, 'carla']) {
          const pedido = estado === 'no_existe' ? undefined : congelar(pedidoEn(estado, responsable));
          const comando = congelar(comandoDe(tipo, por));
          const a = decidir(pedido, comando, ctx);
          const b = decidir(pedido, comando, ctx);
          assert.ok(['aplicado', 'sin_cambio', 'error'].includes(a.clase));
          assert.deepEqual(a, b);
          casos += 1;
        }
      }
    }
  }
  assert.equal(casos, 7 * 8 * 12 * 2);
});

// --- CA-C26 ---
test('CA-C26: con varias reglas violadas devuelve el primer error del orden fijo', () => {
  const error = (e: string): object => ({ clase: 'error', error: e });
  const triage = pedidoEn('en_triage');
  // usuario que no es de Legales antes que transición inválida
  assert.deepEqual(decidir(triage, cmd('completar', 'beto'), ctx), error('no_es_de_legales'));
  // usuario desconocido antes que transición inválida
  assert.deepEqual(decidir(triage, cmd('completar', 'nadie'), ctx), error('usuario_desconocido'));
  // pedido inexistente antes que usuario
  assert.deepEqual(decidir(undefined, cmd('tomar', 'nadie'), ctx), error('pedido_inexistente'));
  // requestId reusado antes que todo lo demás
  const base = aplicado(decidir(triage, { tipo: 'asignar_ruta', requestId: 'reuso', pedidoId: ID, ruta: 'plantilla' }, ctx)).pedido;
  assert.deepEqual(decidir(base, { tipo: 'tomar', requestId: 'reuso', pedidoId: ID, por: 'beto' }, ctx), error('request_id_reusado'));
  // transición inválida antes que tarea
  assert.deepEqual(decidir(triage, cmd('tomar', 'julia'), ctx), { clase: 'error', error: 'transicion_invalida', estado: 'en_triage', comando: 'tomar' });
  // tarea antes que responsable
  assert.deepEqual(decidir(propio('en_plantilla'), cmd('tomar', 'julia'), ctx), { clase: 'error', error: 'otra_tarea', tarea: 'redaccion', ruta: 'plantilla' });
  // responsable antes que qué falta
  const conFalta: PedidoGestor = { ...propio('en_plantilla'), falta: ['plazo'] };
  assert.deepEqual(decidir(conFalta, cmd('marcar_listo', 'pablo'), ctx), error('no_es_responsable'));
  assert.deepEqual(decidir(conFalta, cmd('marcar_listo', 'carla'), ctx), { clase: 'error', error: 'faltan_datos', falta: ['plazo'] });
});

test('CA-F5: decidir con por irene (admin) da no_es_de_legales', () => {
  const r = decidir(pedidoEn('en_plantilla', null), comandoDe('tomar', 'irene'), ctx);
  assert.equal(r.clase, 'error');
  assert.equal(r.clase === 'error' ? r.error : '', 'no_es_de_legales');
});
