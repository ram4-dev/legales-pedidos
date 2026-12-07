import { HECHOS_EJEMPLO, ORIGENES, ESTADO_DE, cursor, numeroDeCursor } from '../../src/contrato/index.ts';
import type { Actor, EstadoGestor, Hecho, HechoGestor, Ruta, UsuarioId } from '../../src/contrato/index.ts';

type SinId<H> = H extends unknown ? Omit<H, 'id'> : never;
export type HechoSinId = SinId<Hecho>;

const T0 = Date.parse('2026-12-07T09:00:00.000Z');   // un lunes UTC

// ISO del instante T0 más `m` minutos (m puede ser negativo).
export function enMin(m: number): string {
  return new Date(T0 + m * 60_000).toISOString();
}

// Ordena dentro de cada origen por `en` (estable: ante empate, el orden recibido) y asigna intake:1…, gestor:1…, permisos:1….
// Devuelve primero los hechos del Intake, después los del Gestor y al final los de permisos.
export function numerar(hechos: readonly HechoSinId[]): Hecho[] {
  const salida: Hecho[] = [];
  for (const origen of ORIGENES) {
    const deOrigen = hechos.filter((h) => h.origen === origen).sort((a, b) => Date.parse(a.en) - Date.parse(b.en));
    deOrigen.forEach((h, k) => { salida.push({ ...h, id: cursor(origen, k + 1) } as Hecho); });
  }
  return salida;
}

// --- Escena de notificaciones y auditoría: 23 hechos de 2026-12-01 ---------------------------------------------

const en1 = (minuto: number): string => `2026-12-01T09:${String(minuto).padStart(2, '0')}:00.000Z`;
const modulo = (m: 'gestor' | 'triage'): Actor => ({ clase: 'modulo', modulo: m });
const usuario = (id: UsuarioId): Actor => ({ clase: 'usuario', id });

export const escenaMixta: readonly Hecho[] = [
  ...HECHOS_EJEMPLO,
  { id: 'intake:6', origen: 'intake', en: en1(11), pedidoId: 'P-0004', accion: 'pedido_incompleto', faltan: ['plazo'] },
  {
    id: 'gestor:5', origen: 'gestor', en: en1(12), pedidoId: 'P-0004', requestId: 'listo-0004',
    actor: usuario('carla'), de: 'en_plantilla', a: 'listo_para_entrega', accion: 'listo',
  },
  {
    id: 'gestor:6', origen: 'gestor', en: en1(13), pedidoId: 'P-0004', requestId: 'completar-0004',
    actor: usuario('carla'), de: 'listo_para_entrega', a: 'completado', accion: 'completado',
  },
  { id: 'intake:7', origen: 'intake', en: en1(14), pedidoId: 'P-0201', accion: 'pedido_creado', canal: 'correo', tipo: 'proveedor', solicitante: 'martin.ruiz@empresa.test' },
  { id: 'intake:8', origen: 'intake', en: en1(15), pedidoId: 'P-0201', accion: 'derivado_a_triage', tipo: 'proveedor' },
  {
    id: 'gestor:7', origen: 'gestor', en: en1(16), pedidoId: 'P-0201', requestId: 'intake:8',
    actor: modulo('gestor'), de: null, a: 'en_triage', accion: 'ingresado', tipo: 'proveedor',
  },
  {
    id: 'gestor:8', origen: 'gestor', en: en1(17), pedidoId: 'P-0201', requestId: 'triage-0201',
    actor: modulo('triage'), de: 'en_triage', a: 'en_redaccion', accion: 'ruta_asignada', ruta: 'redaccion',
  },
  {
    id: 'gestor:9', origen: 'gestor', en: en1(20), pedidoId: 'P-0201', requestId: 'tomar-0201',
    actor: usuario('julia'), de: 'en_redaccion', a: 'en_redaccion', accion: 'tomado',
  },
  {
    id: 'gestor:10', origen: 'gestor', en: en1(21), pedidoId: 'P-0202', requestId: 'intake:99',
    actor: modulo('gestor'), de: null, a: 'en_triage', accion: 'ingresado', tipo: 'nda',
  },
  {
    id: 'gestor:11', origen: 'gestor', en: en1(22), pedidoId: 'P-0202', requestId: 'triage-0202',
    actor: modulo('triage'), de: 'en_triage', a: 'en_plantilla', accion: 'ruta_asignada', ruta: 'plantilla',
  },
  {
    id: 'gestor:12', origen: 'gestor', en: en1(23), pedidoId: 'P-0202', requestId: 'tomar-0202',
    actor: usuario('carla'), de: 'en_plantilla', a: 'en_plantilla', accion: 'tomado',
  },
  { id: 'permisos:3', origen: 'permisos', en: en1(11), pedidoId: 'P-0201', usuario: null, accion: 'acceso_denegado' },
];

// Los hechos más, al final, una copia de cada hecho del Gestor con el mismo pedido, requestId y `en`, pero con un id nuevo
// que sigue al último cursor del Gestor. Simula un productor que re-emite.
export function conRepetidos(hechos: readonly Hecho[]): Hecho[] {
  let ultimo = 0;
  for (const h of hechos) {
    if (h.origen === 'gestor') ultimo = Math.max(ultimo, numeroDeCursor('gestor', h.id) ?? 0);
  }
  const copias: HechoGestor[] = [];
  for (const h of hechos) {
    if (h.origen === 'gestor') {
      ultimo += 1;
      copias.push({ ...h, id: cursor('gestor', ultimo) });
    }
  }
  return [...hechos, ...copias];
}

// --- Escena de métricas: 81 hechos a partir de una tabla de pedidos -------------------------------------------------

interface Fila {
  readonly pedido: string;
  readonly ingreso: number | null;                              // minutos desde T0; null: sin hechos del Intake ni `ingresado`
  readonly incompletos?: number;                                // cantidad de `pedido_incompleto`
  readonly duplicadoDe?: string;
  readonly ruta?: readonly [number, Ruta];
  readonly tomado?: readonly [number, UsuarioId];
  readonly escalado?: readonly [number, UsuarioId];
  readonly segundoTomado?: readonly [number, UsuarioId];
  readonly completado?: readonly [number, UsuarioId];
}

const FILAS: readonly Fila[] = [
  { pedido: 'P-0101', ingreso: 0, ruta: [10, 'plantilla'], tomado: [20, 'carla'], completado: [60, 'carla'] },
  { pedido: 'P-0102', ingreso: 5, incompletos: 1, ruta: [15, 'plantilla'], tomado: [35, 'carla'], completado: [125, 'carla'] },
  { pedido: 'P-0103', ingreso: 10, duplicadoDe: 'P-0101', ruta: [20, 'plantilla'], tomado: [50, 'pablo'], segundoTomado: [55, 'carla'], completado: [190, 'pablo'] },
  { pedido: 'P-0104', ingreso: 15, ruta: [25, 'plantilla'], tomado: [65, 'pablo'], completado: [255, 'pablo'] },
  { pedido: 'P-0105', ingreso: 20, ruta: [30, 'plantilla'], tomado: [50, 'carla'], escalado: [70, 'carla'], segundoTomado: [130, 'tomas'], completado: [320, 'tomas'] },
  { pedido: 'P-0106', ingreso: 25, incompletos: 2, ruta: [35, 'redaccion'], tomado: [65, 'julia'], completado: [425, 'julia'] },
  { pedido: 'P-0107', ingreso: 10080, ruta: [10090, 'redaccion'], tomado: [10180, 'julia'], completado: [10680, 'julia'] },
  { pedido: 'P-0108', ingreso: 30, ruta: [40, 'revision_especializada'], tomado: [80, 'tomas'], completado: [130, 'tomas'] },
  { pedido: 'P-0109', ingreso: 35, incompletos: 1, ruta: [45, 'redaccion'] },
  { pedido: 'P-0110', ingreso: 40, duplicadoDe: 'P-0102' },
  { pedido: 'P-0111', ingreso: null, completado: [-1440, 'carla'] },
];

function hechosDeFila(f: Fila): HechoSinId[] {
  const salida: HechoSinId[] = [];
  const { pedido } = f;
  if (f.ingreso !== null) {
    const ingreso = f.ingreso;
    salida.push({ origen: 'intake', en: enMin(ingreso - 10), pedidoId: pedido, accion: 'pedido_creado', canal: 'correo', tipo: 'nda', solicitante: 'laura.gomez@empresa.test' });
    for (let i = 0; i < (f.incompletos ?? 0); i += 1) {
      salida.push({ origen: 'intake', en: enMin(ingreso - 8 + 2 * i), pedidoId: pedido, accion: 'pedido_incompleto', faltan: ['contraparte'] });
    }
    if (f.duplicadoDe !== undefined) {
      salida.push({ origen: 'intake', en: enMin(ingreso - 5), pedidoId: pedido, accion: 'posible_duplicado', candidato: f.duplicadoDe, confianza: 0.9 });
    }
    salida.push({ origen: 'intake', en: enMin(ingreso - 1), pedidoId: pedido, accion: 'derivado_a_triage', tipo: 'nda' });
    salida.push({
      origen: 'gestor', en: enMin(ingreso), pedidoId: pedido, requestId: `${pedido}-ingresado-1`,
      actor: modulo('gestor'), de: null, a: 'en_triage', accion: 'ingresado', tipo: 'nda',
    });
  }
  let rutaVigente: Ruta | null = null;
  if (f.ruta !== undefined) {
    const [min, ruta] = f.ruta;
    rutaVigente = ruta;
    salida.push({
      origen: 'gestor', en: enMin(min), pedidoId: pedido, requestId: `${pedido}-ruta_asignada-1`,
      actor: modulo('triage'), de: 'en_triage', a: ESTADO_DE[ruta], accion: 'ruta_asignada', ruta,
    });
  }
  const tomar = (min: number, quien: UsuarioId, k: number): void => {
    if (rutaVigente === null) return;
    const estado = ESTADO_DE[rutaVigente];
    salida.push({
      origen: 'gestor', en: enMin(min), pedidoId: pedido, requestId: `${pedido}-tomado-${k}`,
      actor: usuario(quien), de: estado, a: estado, accion: 'tomado',
    });
  };
  if (f.tomado !== undefined) tomar(f.tomado[0], f.tomado[1], 1);
  if (f.escalado !== undefined && rutaVigente !== null) {
    salida.push({
      origen: 'gestor', en: enMin(f.escalado[0]), pedidoId: pedido, requestId: `${pedido}-escalado-1`,
      actor: usuario(f.escalado[1]), de: ESTADO_DE[rutaVigente], a: 'en_revision_especializada', accion: 'escalado',
    });
    rutaVigente = 'revision_especializada';
  }
  if (f.segundoTomado !== undefined) tomar(f.segundoTomado[0], f.segundoTomado[1], 2);
  if (f.completado !== undefined) {
    const [min, quien] = f.completado;
    if (rutaVigente !== null) {
      salida.push({
        origen: 'gestor', en: enMin(min - 5), pedidoId: pedido, requestId: `${pedido}-listo-1`,
        actor: usuario(quien), de: ESTADO_DE[rutaVigente], a: 'listo_para_entrega', accion: 'listo',
      });
    }
    salida.push({
      origen: 'gestor', en: enMin(min), pedidoId: pedido, requestId: `${pedido}-completado-1`,
      actor: usuario(quien), de: 'listo_para_entrega', a: 'completado', accion: 'completado',
    });
  }
  return salida;
}

const ACCESOS: readonly (readonly [UsuarioId | null, 'acceso_permitido' | 'acceso_denegado'])[] = [
  ['laura', 'acceso_permitido'], ['laura', 'acceso_permitido'], ['ana', 'acceso_permitido'], ['carla', 'acceso_permitido'],
  ['pablo', 'acceso_permitido'], ['tomas', 'acceso_permitido'], ['beto', 'acceso_denegado'], [null, 'acceso_denegado'],
];

export const escenaMetricas: readonly Hecho[] = numerar([
  ...FILAS.flatMap(hechosDeFila),
  ...ACCESOS.map(([u, accion], k): HechoSinId => ({ origen: 'permisos', en: enMin(500 + k), pedidoId: 'P-0101', usuario: u, accion })),
]);

// --- Escena trampa: 27 hechos que cubren todas las acciones, cada uno con claves de contenido de más ---------------

const MAS: readonly Hecho[] = [
  { id: 'intake:9', origen: 'intake', en: en1(24), pedidoId: 'P-0201', accion: 'mensaje_asociado', canal: 'correo', solicitante: 'laura.gomez@empresa.test', motivo: 'hilo', confianza: 0.9 },
  { id: 'intake:10', origen: 'intake', en: en1(25), pedidoId: 'P-0201', accion: 'posible_duplicado', candidato: 'P-0004', confianza: 0.8 },
  {
    id: 'gestor:13', origen: 'gestor', en: en1(26), pedidoId: 'P-0202', requestId: 'escalar-0202',
    actor: usuario('carla'), de: 'en_plantilla', a: 'en_revision_especializada', accion: 'escalado',
  },
  {
    id: 'gestor:14', origen: 'gestor', en: en1(27), pedidoId: 'P-0202', requestId: 'pedir-0202',
    actor: usuario('tomas'), de: 'en_revision_especializada', a: 'en_revision_especializada', accion: 'datos_pedidos', faltan: ['plazo'],
  },
];

// Copia del hecho con claves de contenido y valores TRAMPA_* que el tipo prohíbe (por eso el cast).
export function conTrampa(h: Hecho): Hecho {
  const trampa: Record<string, unknown> = {
    ...h,
    asunto: 'TRAMPA_ASUNTO',
    cuerpo: 'TRAMPA_CUERPO',
    campos: { contraparte: 'TRAMPA_CAMPOS' },
    adjuntos: [{ nombre: 'TRAMPA_ADJUNTO.pdf' }],
    texto: 'TRAMPA_TEXTO',
    idOrigen: 'TRAMPA_IDORIGEN',
    detalle: 'TRAMPA_DETALLE',
    extra: 'TRAMPA_EXTRA',
  };
  if (h.origen === 'gestor') trampa['requestId'] = `TRAMPA_REQ_${h.id}`;
  if (h.origen === 'intake' && h.accion === 'posible_duplicado') trampa['candidato'] = 'TRAMPA_CANDIDATO';
  return trampa as unknown as Hecho;
}

export const escenaTrampa: readonly Hecho[] = [...escenaMixta, ...MAS].map(conTrampa);
