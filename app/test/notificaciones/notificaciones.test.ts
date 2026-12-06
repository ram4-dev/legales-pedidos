import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Hecho, HechoGestor, HechoIntake } from '../../src/contrato/index.ts';
import { crearNotificaciones } from '../../src/notificaciones/index.ts';
import type { Notificacion } from '../../src/notificaciones/index.ts';
import { agregarHecho, fuenteFicticia, fuentesFicticias } from '../ayudas/fuente.ts';
import type { FuentesFicticias } from '../ayudas/fuente.ts';
import { conRepetidos, escenaMixta } from '../ayudas/escena.ts';

const LAURA = 'laura.gomez@empresa.test';
const SOFIA = 'sofia.paz@empresa.test';
const MARTIN = 'martin.ruiz@empresa.test';

const nueva = (f: FuentesFicticias) => crearNotificaciones({ intake: f.intake, gestor: f.gestor });

// La bandeja de la escena de notificaciones (05 §6.2), en el orden (en, origen, número, para).
const ESPERADA: readonly Notificacion[] = [
  { hechoId: 'intake:2', pedidoId: 'P-0004', para: LAURA, en: '2026-12-01T09:01:00.000Z', motivo: 'faltan_datos', estado: 'incompleto', faltan: ['contraparte'] },
  { hechoId: 'gestor:3', pedidoId: 'P-0004', para: LAURA, en: '2026-12-01T09:07:00.000Z', motivo: 'tomado', estado: 'en_plantilla' },
  { hechoId: 'gestor:3', pedidoId: 'P-0004', para: SOFIA, en: '2026-12-01T09:07:00.000Z', motivo: 'tomado', estado: 'en_plantilla' },
  { hechoId: 'intake:6', pedidoId: 'P-0004', para: LAURA, en: '2026-12-01T09:11:00.000Z', motivo: 'faltan_datos', estado: 'incompleto', faltan: ['plazo'] },
  { hechoId: 'intake:6', pedidoId: 'P-0004', para: SOFIA, en: '2026-12-01T09:11:00.000Z', motivo: 'faltan_datos', estado: 'incompleto', faltan: ['plazo'] },
  { hechoId: 'gestor:6', pedidoId: 'P-0004', para: LAURA, en: '2026-12-01T09:13:00.000Z', motivo: 'completado', estado: 'completado' },
  { hechoId: 'gestor:6', pedidoId: 'P-0004', para: SOFIA, en: '2026-12-01T09:13:00.000Z', motivo: 'completado', estado: 'completado' },
  { hechoId: 'gestor:9', pedidoId: 'P-0201', para: MARTIN, en: '2026-12-01T09:20:00.000Z', motivo: 'tomado', estado: 'en_redaccion' },
];

const gestorBase = { origen: 'gestor', actor: { clase: 'usuario', id: 'pablo' } } as const;
function tomadoDe(id: string, pedidoId: string, requestId: string, en: string): HechoGestor {
  return { ...gestorBase, id, en, pedidoId, requestId, de: 'en_plantilla', a: 'en_plantilla', accion: 'tomado' };
}

test('CA-N1: notificaciones lee solo intake y gestor, desde null y luego desde su cursor', async () => {
  const f = fuentesFicticias(escenaMixta);
  const n = nueva(f);
  assert.deepEqual(await n.sincronizar(), { clase: 'ok', nuevos: 20, sinDestinatario: 1 });
  assert.deepEqual(f.intake.llamadas, [null]);
  assert.deepEqual(f.gestor.llamadas, [null]);
  assert.deepEqual(await n.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual(f.intake.llamadas, [null, 'intake:8']);
  assert.deepEqual(f.gestor.llamadas, [null, 'gestor:12']);
  agregarHecho(f, { id: 'intake:9', origen: 'intake', en: '2026-12-01T09:30:00.000Z', pedidoId: 'P-0201', accion: 'derivado_a_triage', tipo: 'proveedor' });
  assert.deepEqual(await n.sincronizar(), { clase: 'ok', nuevos: 1 });
  assert.deepEqual(f.intake.llamadas.at(-1), 'intake:8');
  assert.deepEqual(f.gestor.llamadas.at(-1), 'gestor:12');
  assert.equal(f.permisos.llamadas.length, 0, 'nunca pide nada a la fuente de permisos');
  const vacia = fuentesFicticias();
  const nv = nueva(vacia);
  assert.deepEqual(await nv.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual(await nv.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual(vacia.intake.llamadas, [null, null], 'con la fuente vacía el cursor sigue en null');
  assert.deepEqual(nv.bandeja(), []);
});

test('CA-N1: crearNotificaciones no exige la fuente de permisos (typecheck)', () => {
  const intake = fuenteFicticia<HechoIntake>('intake');
  const gestor = fuenteFicticia<HechoGestor>('gestor');
  const sinPermisos = crearNotificaciones({ intake, gestor });
  // @ts-expect-error falta la fuente del Gestor
  const sinGestor = crearNotificaciones({ intake });
  assert.deepEqual(Object.keys(sinPermisos).sort(), ['bandeja', 'sincronizar']);
  assert.ok(sinGestor);
});

async function bandejaDeTanda(hechos: readonly Hecho[]): Promise<readonly Notificacion[]> {
  const n = nueva(fuentesFicticias(hechos));
  await n.sincronizar();
  return n.bandeja();
}

test('CA-N2: notificaciones: una tanda, tandas de a uno y repetir sincronizar dan la misma bandeja', async () => {
  const tanda = await bandejaDeTanda(escenaMixta);
  assert.deepEqual(tanda, ESPERADA);
  const f = fuentesFicticias();
  const n = nueva(f);
  for (const h of escenaMixta) {
    agregarHecho(f, h);
    await n.sincronizar();
  }
  assert.deepEqual(n.bandeja(), tanda);
  for (let i = 0; i < 3; i += 1) assert.deepEqual(await n.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.deepEqual(n.bandeja(), tanda);
});

test('CA-N2: notificaciones: un hecho del Gestor re-emitido con otro cursor y el mismo requestId no notifica de nuevo', async () => {
  const f = fuentesFicticias(conRepetidos(escenaMixta));
  const n = nueva(f);
  assert.deepEqual(await n.sincronizar(), { clase: 'ok', nuevos: 20, sinDestinatario: 1 });
  assert.deepEqual(n.bandeja(), ESPERADA);
  assert.deepEqual(f.gestor.llamadas, [null]);
  assert.deepEqual(await n.sincronizar(), { clase: 'ok', nuevos: 0 });
});

test('CA-N3: notificaciones: cursor_invalido no confirma nada, ni de los otros orígenes', async () => {
  const f = fuentesFicticias(escenaMixta);
  const n = nueva(f);
  await n.sincronizar();
  f.gestor.vaciar();
  f.intake.agregar({ id: 'intake:9', origen: 'intake', en: '2026-12-01T09:30:00.000Z', pedidoId: 'P-0004', accion: 'pedido_incompleto', faltan: ['tipo'] });
  assert.deepEqual(await n.sincronizar(), { clase: 'cursor_invalido', origen: 'gestor' });
  assert.deepEqual(n.bandeja(), ESPERADA);
  assert.deepEqual(await n.sincronizar(), { clase: 'cursor_invalido', origen: 'gestor' });
  assert.deepEqual(f.intake.llamadas.slice(-2), ['intake:8', 'intake:8'], 'el cursor del Intake no avanzó');
  assert.deepEqual(n.bandeja(), ESPERADA);
  const g = fuentesFicticias(escenaMixta);
  const m = nueva(g);
  await m.sincronizar();
  g.intake.vaciar();
  assert.deepEqual(await m.sincronizar(), { clase: 'cursor_invalido', origen: 'intake' });
});

test('CA-N4: notificaciones: hecho_invalido no confirma nada', async () => {
  const roto = (h: unknown): Hecho => h as Hecho;
  for (const origen of ['intake', 'gestor'] as const) {
    const f = fuentesFicticias(escenaMixta);
    const n = nueva(f);
    await n.sincronizar();
    if (origen === 'intake') {
      f.intake.agregar(
        { id: 'intake:9', origen: 'intake', en: '2026-12-01T09:30:00.000Z', pedidoId: 'P-0004', accion: 'pedido_incompleto', faltan: ['tipo'] },
        roto({ id: 'intake:10', origen: 'intake', en: 'TRAMPA_FECHA', pedidoId: 'P-0004', accion: 'pedido_incompleto', faltan: [] }) as HechoIntake,
      );
    } else {
      f.gestor.agregar(
        tomadoDe('gestor:13', 'P-0004', 'tomar2-0004', '2026-12-01T09:30:00.000Z'),
        roto({ ...tomadoDe('gestor:14', 'P-0004', 'tomar3-0004', '2026-12-01T09:31:00.000Z'), accion: 'TRAMPA_ACCION' }) as HechoGestor,
      );
    }
    const r = await n.sincronizar();
    assert.deepEqual(r, { clase: 'hecho_invalido', origen });
    assert.doesNotMatch(JSON.stringify(r), /TRAMPA/);
    assert.deepEqual(n.bandeja(), ESPERADA);
    assert.deepEqual(await n.sincronizar(), { clase: 'hecho_invalido', origen }, 'sigue fallando: no confirmó nada');
    assert.deepEqual(n.bandeja(), ESPERADA);
  }
});

test('CA-N5: notificaciones: dos sincronizar a la vez comparten la lectura y una fuente que falla deja el estado intacto', async () => {
  const f = fuentesFicticias(escenaMixta);
  const n = nueva(f);
  const a = n.sincronizar();
  const b = n.sincronizar();
  assert.equal(a, b);
  assert.deepEqual(await a, { clase: 'ok', nuevos: 20, sinDestinatario: 1 });
  assert.deepEqual(f.intake.llamadas, [null]);
  assert.deepEqual(f.gestor.llamadas, [null]);
  f.intake.agregar({ id: 'intake:9', origen: 'intake', en: '2026-12-01T09:30:00.000Z', pedidoId: 'P-0004', accion: 'pedido_incompleto', faltan: ['tipo'] });
  f.gestor.falla = new Error('x');
  await assert.rejects(n.sincronizar(), /x/);
  assert.deepEqual(n.bandeja(), ESPERADA);
  f.gestor.falla = null;
  assert.deepEqual(await n.sincronizar(), { clase: 'ok', nuevos: 1 });
  assert.equal(n.bandeja().length, 10);
});

test('CA-N6: pedido_incompleto notifica faltan_datos a los solicitantes acumulados, con el mismo pedidoId', async () => {
  const f = fuentesFicticias(escenaMixta);
  const n = nueva(f);
  await n.sincronizar();
  const faltan = (id: string) => n.bandeja().filter((x) => x.hechoId === id);
  assert.deepEqual(faltan('intake:2').map((x) => [x.para, x.pedidoId, x.motivo, x.estado, x.en]), [
    [LAURA, 'P-0004', 'faltan_datos', 'incompleto', '2026-12-01T09:01:00.000Z'],
  ]);
  assert.deepEqual(faltan('intake:6').map((x) => x.para), [LAURA, SOFIA]);
  assert.equal(n.bandeja().filter((x) => x.motivo === 'faltan_datos').length, 3);
  // un solicitante agregado después del hecho no recibe la notificación anterior
  const antes = n.bandeja();
  f.intake.agregar(
    { id: 'intake:9', origen: 'intake', en: '2026-12-01T09:40:00.000Z', pedidoId: 'P-0004', accion: 'solicitante_agregado', solicitante: 'diego.alvarez@empresa.test', motivo: 'hilo', confianza: 1 },
    { id: 'intake:10', origen: 'intake', en: '2026-12-01T09:41:00.000Z', pedidoId: 'P-0004', accion: 'pedido_incompleto', faltan: ['objeto_servicio', 'tipo'] },
  );
  await n.sincronizar();
  assert.deepEqual(antes.filter((x) => x.para === 'diego.alvarez@empresa.test'), []);
  const nuevas = n.bandeja().filter((x) => x.hechoId === 'intake:10');
  assert.deepEqual(nuevas.map((x) => x.para), ['diego.alvarez@empresa.test', LAURA, SOFIA]);
  assert.deepEqual(n.bandeja().filter((x) => x.para === 'diego.alvarez@empresa.test').map((x) => x.hechoId), ['intake:10']);
  assert.deepEqual(nuevas.map((x) => (x.motivo === 'faltan_datos' ? x.faltan : null)), [['objeto_servicio', 'tipo'], ['objeto_servicio', 'tipo'], ['objeto_servicio', 'tipo']]);
  // el mismo email dado de alta dos veces no duplica la notificación
  f.intake.agregar(
    { id: 'intake:11', origen: 'intake', en: '2026-12-01T09:42:00.000Z', pedidoId: 'P-0004', accion: 'solicitante_agregado', solicitante: LAURA, motivo: 'hilo', confianza: 1 },
    { id: 'intake:12', origen: 'intake', en: '2026-12-01T09:43:00.000Z', pedidoId: 'P-0004', accion: 'pedido_incompleto', faltan: ['plazo'] },
  );
  await n.sincronizar();
  assert.equal(n.bandeja().filter((x) => x.hechoId === 'intake:12').length, 3);
});

test('CA-N7: tomado y completado notifican a los solicitantes con alta hasta el hecho y el resto de los hechos no notifica', async () => {
  const f = fuentesFicticias(escenaMixta);
  const n = nueva(f);
  await n.sincronizar();
  assert.deepEqual(n.bandeja(), ESPERADA);
  assert.equal(n.bandeja().length, 8);
  // el resto de los hechos no genera nada: ni ingresado, ruta_asignada, escalado, listo, datos_pedidos ni version_subida
  assert.deepEqual([...new Set(n.bandeja().map((x) => x.hechoId))], ['intake:2', 'gestor:3', 'intake:6', 'gestor:6', 'gestor:9']);
  // un segundo tomado de otro requestId (otra persona) es otro cambio real
  f.gestor.agregar(tomadoDe('gestor:13', 'P-0004', 'tomar2-0004', '2026-12-01T09:30:00.000Z'));
  assert.deepEqual(await n.sincronizar(), { clase: 'ok', nuevos: 1 });
  assert.deepEqual(n.bandeja().filter((x) => x.hechoId === 'gestor:13').map((x) => [x.para, x.motivo, x.estado]), [
    [LAURA, 'tomado', 'en_plantilla'], [SOFIA, 'tomado', 'en_plantilla'],
  ]);
  assert.equal(n.bandeja().length, 10);
  // un tomado de otro pedido solo notifica a sus solicitantes
  f.gestor.agregar(tomadoDe('gestor:14', 'P-0201', 'tomar2-0201', '2026-12-01T09:31:00.000Z'));
  await n.sincronizar();
  assert.deepEqual(n.bandeja().filter((x) => x.hechoId === 'gestor:14').map((x) => x.para), [MARTIN]);
  // un tomado anterior al alta del solicitante no lo notifica
  f.gestor.agregar(tomadoDe('gestor:15', 'P-0300', 'tomar-0300', '2026-12-01T09:40:00.000Z'));
  f.intake.agregar({ id: 'intake:9', origen: 'intake', en: '2026-12-01T09:41:00.000Z', pedidoId: 'P-0300', accion: 'pedido_creado', canal: 'chat', tipo: 'nda', solicitante: 'ana.torres@empresa.test' });
  assert.deepEqual(await n.sincronizar(), { clase: 'ok', nuevos: 2, sinDestinatario: 1 });
  assert.deepEqual(n.bandeja().filter((x) => x.pedidoId === 'P-0300'), []);
});

test('CA-N8: un hecho del Gestor sin solicitante conocido no notifica y se cuenta una sola vez en sinDestinatario', async () => {
  const f = fuentesFicticias(escenaMixta);
  const n = nueva(f);
  const primero = await n.sincronizar();
  assert.deepEqual(primero, { clase: 'ok', nuevos: 20, sinDestinatario: 1 });
  assert.deepEqual(n.bandeja().filter((x) => x.pedidoId === 'P-0202'), []);
  const segundo = await n.sincronizar();
  assert.deepEqual(segundo, { clase: 'ok', nuevos: 0 });
  assert.equal('sinDestinatario' in segundo, false);
  // también cuentan pedido_incompleto y completado sin solicitante
  f.intake.agregar({ id: 'intake:9', origen: 'intake', en: '2026-12-01T09:30:00.000Z', pedidoId: 'P-0202', accion: 'pedido_incompleto', faltan: ['plazo'] });
  f.gestor.agregar({
    ...gestorBase, id: 'gestor:13', en: '2026-12-01T09:31:00.000Z', pedidoId: 'P-0202', requestId: 'completar-0202',
    de: 'listo_para_entrega', a: 'completado', accion: 'completado',
  });
  assert.deepEqual(await n.sincronizar(), { clase: 'ok', nuevos: 2, sinDestinatario: 2 });
  assert.deepEqual(await n.sincronizar(), { clase: 'ok', nuevos: 0 });
  assert.equal(n.bandeja().length, 8);
});

test('CA-N9: la bandeja es una copia congelada y ordenada, y el módulo expone solo sincronizar y bandeja', async () => {
  const n = nueva(fuentesFicticias(escenaMixta));
  await n.sincronizar();
  const b = n.bandeja();
  assert.ok(Object.isFrozen(b));
  assert.ok(b.every((x) => Object.isFrozen(x)));
  const conFaltan = b.find((x) => x.motivo === 'faltan_datos');
  assert.ok(conFaltan !== undefined && conFaltan.motivo === 'faltan_datos');
  assert.ok(Object.isFrozen(conFaltan.faltan));
  assert.throws(() => (b as unknown as unknown[]).push(1), TypeError);
  assert.throws(() => { (b[0] as unknown as Record<string, unknown>)['para'] = 'otro@empresa.test'; }, TypeError);
  assert.throws(() => { delete (b[0] as unknown as Record<string, unknown>)['en']; }, TypeError);
  assert.throws(() => (conFaltan.faltan as unknown as unknown[]).push('plazo'), TypeError);
  assert.notEqual(n.bandeja(), b, 'cada llamada devuelve una copia');
  assert.deepEqual(n.bandeja(), ESPERADA);
  assert.deepEqual(Object.keys(n).sort(), ['bandeja', 'sincronizar']);
  assert.ok(Object.isFrozen(n));
  assert.throws(() => { (n as unknown as Record<string, unknown>)['enviar'] = () => undefined; }, TypeError);
  assert.deepEqual(Object.keys(n).sort(), ['bandeja', 'sincronizar']);
  // el `en` es el del hecho: dos corridas con los mismos hechos dan la misma bandeja
  assert.deepEqual(await bandejaDeTanda(escenaMixta), b);
});

test('CA-N9: la bandeja es [] antes de sincronizar y sus notificaciones tienen exactamente las claves del tipo', async () => {
  const n = nueva(fuentesFicticias(escenaMixta));
  assert.deepEqual(n.bandeja(), []);
  await n.sincronizar();
  for (const x of n.bandeja()) {
    const esperadas = x.motivo === 'faltan_datos'
      ? ['en', 'estado', 'faltan', 'hechoId', 'motivo', 'para', 'pedidoId']
      : ['en', 'estado', 'hechoId', 'motivo', 'para', 'pedidoId'];
    assert.deepEqual(Object.keys(x).sort(), esperadas);
  }
});
