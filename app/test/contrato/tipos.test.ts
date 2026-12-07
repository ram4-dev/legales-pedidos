import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AREAS, ESTADOS_EN_RUTA, ESTADOS_GESTOR, ESTADOS_INTAKE, ESTADOS_PEDIDO, ESTADO_DE, NOMBRES_CAMPO, ROLES, RUTAS, RUTA_DE,
  FICHAS, esAdmin, esDeLegales, esEstadoEnRuta, linkInterno, normalizarFaltantes,
} from '../../src/contrato/index.ts';
import type {
  Area, CampoVisible, EstadoGestor, EstadoPedido, Faltante, FichaEstado, FuenteHechos, HechoGestor, HechoIntake, HechoPermisos, LecturaEstado, LecturaHechos, LinkInterno, Origen, PersonaLegales, RepositorioDocumentos, ResultadoSubida, Rol, RolSobrePedido, Ruta, Usuario,
  VersionDocumento, ComandoGestor, Decision, ErrorGestor, Gestor, PedidoGestor,
} from '../../src/contrato/index.ts';

const sinRepetidos = (xs: readonly string[]): boolean => new Set(xs).size === xs.length;

test('CA-C6: estados, rutas, roles, áreas, orígenes y faltantes rechazan valores fuera del conjunto (typecheck)', () => {
  // @ts-expect-error ruta fuera del conjunto
  const ruta: Ruta = 'otra';
  // @ts-expect-error estado de Gestor fuera del conjunto
  const gestor: EstadoGestor = 'recibido';
  // @ts-expect-error estado de pedido fuera del conjunto
  const pedido: EstadoPedido = 'cerrado';
  // @ts-expect-error área fuera del conjunto
  const area: Area = 'legales';
  // @ts-expect-error rol fuera del conjunto
  const rol: Rol = 'superusuario';
  // @ts-expect-error faltante fuera del conjunto
  const faltante: Faltante = 'telefono';
  // @ts-expect-error origen fuera del conjunto
  const origen: Origen = 'front';
  // @ts-expect-error la clase de LecturaHechos es cerrada
  const lectura: LecturaHechos<string> = { clase: 'error' };
  // @ts-expect-error rol sobre el pedido fuera del conjunto
  const rolSobre: RolSobrePedido = 'admin';
  // @ts-expect-error campo visible fuera del conjunto
  const campo: CampoVisible = 'comentarios';
  // @ts-expect-error la clase de ResultadoSubida es cerrada
  const subida: ResultadoSubida = { clase: 'fallo' };
  // @ts-expect-error el error de subida es cerrado
  const errorSubida: ResultadoSubida = { clase: 'error', error: 'disco_lleno' };
  assert.ok(ruta && gestor && pedido && area && rol && faltante && origen && lectura && rolSobre && campo && subida && errorSubida);
});

test('CA-C6: PedidoGestor y Usuario rechazan combinaciones inválidas (typecheck)', () => {
  // @ts-expect-error una persona de Legales exige tarea
  const sinTarea: PersonaLegales = { id: 'x', email: 'x@empresa.test', nombre: 'X', rol: 'legales' };
  const solicitanteOtra: Usuario = {
    id: 'y', email: 'y@empresa.test', nombre: 'Y', rol: 'solicitante',
    // @ts-expect-error un solicitante no puede tener área otra
    area: 'otra',
  };
  const base = { id: 'P-0001', tipo: 'nda', falta: [], aplicados: [] } as const;
  // @ts-expect-error completado exige responsable y ruta
  const completadoSinResponsable: PedidoGestor = { ...base, estado: 'completado', ruta: 'plantilla' };
  // @ts-expect-error completado exige ruta
  const completadoSinRuta: PedidoGestor = { ...base, estado: 'completado', responsable: 'carla' };
  // @ts-expect-error en_triage no tiene responsable
  const triageConResponsable: PedidoGestor = { ...base, estado: 'en_triage', responsable: 'carla' };
  // @ts-expect-error en_triage no tiene ruta
  const triageConRuta: PedidoGestor = { ...base, estado: 'en_triage', ruta: 'plantilla' };
  // @ts-expect-error un pedido en ruta exige responsable (o null)
  const enRutaSinResponsable: PedidoGestor = { ...base, estado: 'en_plantilla' };
  // @ts-expect-error el Intake no es un estado del Gestor
  const estadoIntake: PedidoGestor = { ...base, estado: 'recibido' };
  const enCola: PedidoGestor = { ...base, estado: 'en_plantilla', responsable: null };
  assert.ok(sinTarea && solicitanteOtra && enCola);
  assert.ok(completadoSinResponsable && completadoSinRuta && triageConResponsable && triageConRuta && enRutaSinResponsable && estadoIntake);
});

test('CA-C7: las listas no tienen repetidos, ESTADOS_PEDIDO son 2 + 6 y RUTA_DE y ESTADO_DE son inversas', () => {
  for (const lista of [RUTAS, ESTADOS_EN_RUTA, ESTADOS_GESTOR, ESTADOS_PEDIDO, NOMBRES_CAMPO, AREAS, ROLES]) {
    assert.ok(sinRepetidos(lista));
  }
  assert.equal(ESTADOS_INTAKE.length, 2);
  assert.equal(ESTADOS_GESTOR.length, 6);
  assert.equal(ESTADOS_PEDIDO.length, 8);
  assert.deepEqual(ESTADOS_PEDIDO, [...ESTADOS_INTAKE, ...ESTADOS_GESTOR]);
  assert.equal(RUTAS.length, 3);
  for (const ruta of RUTAS) assert.equal(RUTA_DE[ESTADO_DE[ruta]], ruta);
  for (const estado of ESTADOS_EN_RUTA) assert.equal(ESTADO_DE[RUTA_DE[estado]], estado);
  assert.deepEqual(ESTADOS_GESTOR.filter(esEstadoEnRuta), [...ESTADOS_EN_RUTA]);
});

test('normalizarFaltantes quita repetidos, ordena como NOMBRES_CAMPO y devuelve un array nuevo', () => {
  const entrada: readonly Faltante[] = ['plazo', 'contraparte', 'plazo'];
  const r = normalizarFaltantes(entrada);
  assert.deepEqual(r, ['contraparte', 'plazo']);
  assert.notEqual(r, entrada);
  assert.deepEqual(entrada, ['plazo', 'contraparte', 'plazo']);
  assert.deepEqual(normalizarFaltantes([]), []);
});

test('Admin es un Usuario válido y esAdmin lo distingue', () => {
  const admin: Usuario = { id: 'irene', email: 'irene.blanco@empresa.test', nombre: 'Irene', rol: 'admin' };
  const legales: Usuario = { id: 'carla', email: 'carla.rios@empresa.test', nombre: 'Carla', rol: 'legales', tarea: 'plantilla' };
  assert.equal(esAdmin(admin), true);
  assert.equal(esAdmin(legales), false);
  assert.deepEqual([...ROLES], ['solicitante', 'legales', 'empleado', 'admin']);
});

test('esDeLegales distingue a Legales por rol', () => {
  const legales: Usuario = { id: 'carla', email: 'carla.rios@empresa.test', nombre: 'Carla', rol: 'legales', tarea: 'plantilla' };
  const empleado: Usuario = { id: 'beto', email: 'beto.sosa@empresa.test', nombre: 'Beto', rol: 'empleado', area: 'otra' };
  assert.equal(esDeLegales(legales), true);
  assert.equal(esDeLegales(empleado), false);
});

test('CA-C6: los hechos de los tres orígenes rechazan claves de contenido (typecheck)', () => {
  const baseIntake = { id: 'intake:1', origen: 'intake', en: '2026-12-01T09:00:00.000Z', pedidoId: 'P-0001' } as const;
  const intake: HechoIntake = { ...baseIntake, accion: 'derivado_a_triage', tipo: 'nda' };
  // @ts-expect-error el hecho del Intake no lleva cuerpo
  const conCuerpo: HechoIntake = { ...intake, cuerpo: 'x' };
  // @ts-expect-error ni asunto
  const conAsunto: HechoIntake = { ...intake, asunto: 'x' };
  // @ts-expect-error ni campos
  const conCampos: HechoIntake = { ...intake, campos: {} };
  // @ts-expect-error ni adjuntos
  const conAdjuntos: HechoIntake = { ...intake, adjuntos: [] };
  // @ts-expect-error ni texto
  const conTexto: HechoIntake = { ...intake, texto: 'x' };
  // @ts-expect-error ni idOrigen
  const conIdOrigen: HechoIntake = { ...intake, idOrigen: 'x' };

  const gestor: HechoGestor = {
    id: 'gestor:1', origen: 'gestor', en: '2026-12-01T09:00:00.000Z', pedidoId: 'P-0001', requestId: 'r1',
    actor: { clase: 'modulo', modulo: 'gestor' }, de: null, a: 'en_triage', accion: 'ingresado', tipo: 'nda',
  };
  // @ts-expect-error el hecho del Gestor no lleva cuerpo
  const gestorConCuerpo: HechoGestor = { ...gestor, cuerpo: 'x' };
  // @ts-expect-error ni adjuntos
  const gestorConAdjuntos: HechoGestor = { ...gestor, adjuntos: [] };

  const permisos: HechoPermisos = {
    id: 'permisos:1', origen: 'permisos', en: '2026-12-01T09:00:00.000Z', pedidoId: 'P-0001', usuario: 'laura', accion: 'acceso_permitido',
  };
  // @ts-expect-error el hecho de permisos no lleva texto
  const permisosConTexto: HechoPermisos = { ...permisos, texto: 'x' };
  // @ts-expect-error ni asunto
  const permisosConAsunto: HechoPermisos = { ...permisos, asunto: 'x' };

  assert.ok(conCuerpo && conAsunto && conCampos && conAdjuntos && conTexto && conIdOrigen);
  assert.ok(gestorConCuerpo && gestorConAdjuntos && permisosConTexto && permisosConAsunto);
});

test('CA-C30: RepositorioDocumentos tiene una vigente, link interno y resultados como valores (typecheck)', async () => {
  const v: VersionDocumento = {
    pedidoId: 'P-0004', version: 1, sha256: 'a'.repeat(64), bytes: 3, subidoPor: 'carla', en: '2026-12-01T09:00:00.000Z', link: linkInterno('P-0004', 1),
  };
  // @ts-expect-error un https:// no es un LinkInterno
  const publico: LinkInterno = 'https://ejemplo.empresa.test/doc';
  // @ts-expect-error ni siquiera dentro de una versión
  const conHttps: VersionDocumento = { ...v, link: 'https://ejemplo.empresa.test/doc' };
  const repo: RepositorioDocumentos = {
    subirVersion: async () => ({ clase: 'subida', version: v }),
    vigente: async () => v,
    historial: async () => [v],
    contenido: async () => new Uint8Array([1, 2, 3]),
  };
  // la vigente es una sola versión, no una lista
  const vigente: VersionDocumento | undefined = await repo.vigente('P-0004');
  assert.equal(vigente?.version, 1);
  const r = await repo.subirVersion({ requestId: 'r1', pedidoId: 'P-0004', por: 'carla', contenido: new Uint8Array([1]) });
  assert.equal(r.clase, 'subida');
  const vacio: ResultadoSubida = { clase: 'error', error: 'contenido_vacio' };
  const repetido: ResultadoSubida = { clase: 'sin_cambio', motivo: 'repetido', version: v };
  assert.ok(publico && conHttps && vacio && repetido);
});

test('CA-C30: linkInterno arma interno:documentos/<pedido>/v<n>', () => {
  assert.equal(linkInterno('P-0001', 2), 'interno:documentos/P-0001/v2');
  assert.equal(linkInterno('P-0004', 10), 'interno:documentos/P-0004/v10');
});

test('CA-C31: las interfaces entre módulos devuelven Promise y una LecturaEstado en memoria sobre FICHAS funciona', async () => {
  const lectura: LecturaEstado = {
    ficha: async (id) => Object.values(FICHAS).find((f) => f.id === id),
  };
  const p: Promise<FichaEstado | undefined> = lectura.ficha('P-0004');
  assert.ok(p instanceof Promise);
  assert.equal((await p)?.estado, 'en_plantilla');
  assert.equal(await lectura.ficha('P-9999'), undefined);
  // FichaEstado.estado acepta estados del Intake y del Gestor
  const estados: readonly EstadoPedido[] = [FICHAS.recibido.estado, FICHAS.completado.estado];
  assert.equal(estados.length, 2);
  const fuente: FuenteHechos<string> = { leerDesde: async () => ({ clase: 'cursor_invalido' }) };
  assert.ok(fuente.leerDesde(null) instanceof Promise);
});

test('CA-C6: todo ComandoGestor exige requestId y los resultados son uniones por clase (typecheck)', () => {
  // @ts-expect-error ingresar exige requestId
  const ingresar: ComandoGestor = { tipo: 'ingresar', pedidoId: 'P-1', tipoPedido: 'nda' };
  // @ts-expect-error asignar_ruta exige requestId
  const asignar: ComandoGestor = { tipo: 'asignar_ruta', pedidoId: 'P-1', ruta: 'plantilla' };
  // @ts-expect-error tomar exige requestId
  const tomar: ComandoGestor = { tipo: 'tomar', pedidoId: 'P-1', por: 'carla' };
  // @ts-expect-error pedir_datos exige requestId
  const pedir: ComandoGestor = { tipo: 'pedir_datos', pedidoId: 'P-1', por: 'carla', faltan: [] };
  // @ts-expect-error subir_version exige requestId
  const subir: ComandoGestor = { tipo: 'subir_version', pedidoId: 'P-1', por: 'carla', sha256: 'a', bytes: 1 };
  // @ts-expect-error el tipo de comando es cerrado
  const otro: ComandoGestor = { tipo: 'borrar', requestId: 'r', pedidoId: 'P-1', por: 'carla' };
  // @ts-expect-error la clase de Decision es cerrada
  const clase: Decision = { clase: 'fallo' };
  // @ts-expect-error el error de ErrorGestor es cerrado
  const error: ErrorGestor = { error: 'desconocido' };
  // @ts-expect-error un error es de clase error y lleva su motivo
  const sinError: Decision = { clase: 'error' };
  assert.ok(ingresar && asignar && tomar && pedir && subir && otro && clase && error && sinError);
  // una unión por clase se estrecha sin campos auxiliares
  const describir = (d: Decision): string => (d.clase === 'aplicado' ? d.hecho.accion : d.clase === 'sin_cambio' ? d.motivo : d.error);
  assert.equal(describir({ clase: 'error', error: 'no_es_responsable' }), 'no_es_responsable');
});

test('CA-C31: Gestor extiende FuenteHechos<HechoGestor> y devuelve Promise (typecheck)', async () => {
  const gestor: Gestor = {
    leerDesde: async () => ({ clase: 'ok', hechos: [], cursor: null }),
    ejecutar: async () => ({ clase: 'error', error: 'pedido_inexistente' }),
    cola: async () => [],
  };
  const fuente: FuenteHechos<HechoGestor> = gestor;
  assert.ok(fuente.leerDesde(null) instanceof Promise);
  assert.ok(gestor.ejecutar({ tipo: 'completar', requestId: 'r', pedidoId: 'P-1', por: 'carla' }) instanceof Promise);
  assert.deepEqual(await gestor.cola('plantilla'), []);
});
