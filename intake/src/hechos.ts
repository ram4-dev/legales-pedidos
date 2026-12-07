import type { HechoIntake } from '../../app/src/contrato/hechos.ts';
import { cursor } from '../../app/src/contrato/hechos.ts';
import { CANALES, MOTIVOS_FUSION, NOMBRES_CAMPO, TIPOS_PEDIDO } from '../../app/src/contrato/vocabulario.ts';
import type { Canal, MotivoFusion, NombreCampo, TipoConocido, TipoPedido } from '../../app/src/contrato/vocabulario.ts';
import type { EventoAuditoria } from './tipos.ts';
import { BaseIncompatible } from './base.ts';

function en<T extends string>(lista: readonly T[], v: unknown): v is T {
  return typeof v === 'string' && (lista as readonly string[]).includes(v);
}

const ID_PEDIDO = /^P-\d{4,}$/;
// Año como lo da toISOString(): 4 dígitos, o ±6 en años extendidos.
const ISO = /^(\d{4}|[+-]\d{6})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const esIdPedido = (v: unknown): v is string => typeof v === 'string' && ID_PEDIDO.test(v);
// La misma regla con que el Intake escribe el remitente (lectores de correo y directorio de chat): tiene «@», sin espacios en los bordes y en minúsculas.
const esEmail = (v: unknown): v is string => typeof v === 'string' && v.includes('@') && v === v.trim().toLowerCase();
const esInstante = (v: unknown): v is string => typeof v === 'string' && ISO.test(v) && !Number.isNaN(Date.parse(v));
const esNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function esNombres(v: unknown): v is NombreCampo[] {
  return Array.isArray(v) && v.every((x) => en(NOMBRES_CAMPO, x));
}

// Arma el hecho campo por campo, sin spread: lo que no se nombra acá no sale del Intake.
// No copia idOrigen. Renombra detalle.campos a faltan o completados, con copia del array.
// Un evento con forma inesperada es un error de la base, y el mensaje no copia nada de la fila.
export function aHecho(orden: number, e: EventoAuditoria, ruta: string): HechoIntake {
  const ilegible = (): BaseIncompatible => new BaseIncompatible(`La base ${ruta} tiene un evento ilegible en eventos (orden ${orden}).`);
  // Los datos vienen de JSON.parse: se verifican en ejecución, no se confía en los tipos.
  if (typeof e !== 'object' || e === null) throw ilegible();
  const suelto = e as { en: unknown; pedidoId: unknown; accion: unknown; detalle: unknown };
  if (!esInstante(suelto.en) || !esIdPedido(suelto.pedidoId)) throw ilegible();
  const d = (typeof suelto.detalle === 'object' && suelto.detalle !== null ? suelto.detalle : {}) as Record<string, unknown>;
  const base = { id: cursor('intake', orden), origen: 'intake', en: suelto.en, pedidoId: suelto.pedidoId } as const;
  const canal = d['canal'];
  const tipo = d['tipo'];
  const motivo = d['motivo'];
  const confianza = d['confianza'];
  const solicitante = d['solicitante'];
  const candidato = d['candidato'];
  const campos = d['campos'];
  switch (suelto.accion) {
    case 'pedido_creado':
      if (!en<Canal>(CANALES, canal) || !en<TipoPedido>(TIPOS_PEDIDO, tipo) || !esEmail(solicitante)) throw ilegible();
      return { ...base, accion: 'pedido_creado', canal, tipo, solicitante };
    case 'mensaje_asociado':
      if (!en<Canal>(CANALES, canal) || !esEmail(solicitante) || !en<MotivoFusion>(MOTIVOS_FUSION, motivo) || !esNumero(confianza)) throw ilegible();
      return { ...base, accion: 'mensaje_asociado', canal, solicitante, motivo, confianza };
    case 'solicitante_agregado':
      if (!esEmail(solicitante) || !en<MotivoFusion>(MOTIVOS_FUSION, motivo) || !esNumero(confianza)) throw ilegible();
      return { ...base, accion: 'solicitante_agregado', solicitante, motivo, confianza };
    case 'pedido_incompleto':
      if (!esNombres(campos)) throw ilegible();
      return { ...base, accion: 'pedido_incompleto', faltan: [...campos] };
    case 'datos_completados':
      if (!en<MotivoFusion>(MOTIVOS_FUSION, motivo) || !esNombres(campos)) throw ilegible();
      return { ...base, accion: 'datos_completados', motivo, completados: [...campos] };
    case 'derivado_a_triage':
      if (!en<TipoPedido>(TIPOS_PEDIDO, tipo) || tipo === 'desconocido') throw ilegible();
      return { ...base, accion: 'derivado_a_triage', tipo: tipo satisfies TipoConocido };
    case 'posible_duplicado':
      if (!esIdPedido(candidato) || !esNumero(confianza)) throw ilegible();
      return { ...base, accion: 'posible_duplicado', candidato, confianza };
    default:
      throw ilegible();
  }
}
