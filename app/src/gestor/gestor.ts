import { ESTADO_DE, FICHAS, HECHOS_EJEMPLO, huellaDe } from '../contrato/index.ts';
import type {
  ComandoGestor, DatosHechoGestor, EstadoGestor, Gestor, HechoGestor, LecturaEstado, PedidoGestor, Ruta,
} from '../contrato/index.ts';

const AHORA_FIJO = '2026-12-01T09:00:00.000Z';
const HECHOS_GESTOR = HECHOS_EJEMPLO.filter((h): h is HechoGestor => h.origen === 'gestor');

const COLAS: Readonly<Record<Ruta, readonly string[]>> = {
  plantilla: ['P-0001', 'P-0005', 'P-0006', 'P-0007', 'P-0008'],
  redaccion: ['P-0002', 'P-0004'],
  revision_especializada: ['P-0003', 'P-0010'],
};

function pedidoDe(c: ComandoGestor): PedidoGestor {
  const base = { id: c.pedidoId, tipo: c.tipo === 'ingresar' ? c.tipoPedido : 'nda', falta: [], aplicados: [{ requestId: c.requestId, huella: huellaDe(c) }] } as const;
  switch (c.tipo) {
    case 'ingresar': return { ...base, estado: 'en_triage' };
    case 'asignar_ruta': return { ...base, estado: ESTADO_DE[c.ruta], responsable: null };
    case 'tomar':
    case 'subir_version': return { ...base, estado: 'en_plantilla', responsable: c.por };
    case 'pedir_datos': return { ...base, falta: c.faltan, estado: 'en_plantilla', responsable: c.por };
    case 'escalar': return { ...base, estado: 'en_revision_especializada', responsable: null };
    case 'marcar_listo': return { ...base, estado: 'listo_para_entrega', ruta: 'plantilla', responsable: c.por };
    case 'completar': return { ...base, estado: 'completado', ruta: 'plantilla', responsable: c.por };
  }
}

function hechoDe(c: ComandoGestor, a: EstadoGestor, en: string): DatosHechoGestor {
  const base = { origen: 'gestor', en, pedidoId: c.pedidoId, requestId: c.requestId, de: null, a } as const;
  switch (c.tipo) {
    case 'ingresar': return { ...base, actor: { clase: 'modulo', modulo: 'gestor' }, accion: 'ingresado', tipo: c.tipoPedido };
    case 'asignar_ruta': return { ...base, actor: { clase: 'modulo', modulo: 'triage' }, accion: 'ruta_asignada', ruta: c.ruta };
    case 'tomar': return { ...base, actor: { clase: 'usuario', id: c.por }, accion: 'tomado' };
    case 'escalar': return { ...base, actor: { clase: 'usuario', id: c.por }, accion: 'escalado' };
    case 'pedir_datos': return { ...base, actor: { clase: 'usuario', id: c.por }, accion: 'datos_pedidos', faltan: c.faltan };
    case 'subir_version': return { ...base, actor: { clase: 'usuario', id: c.por }, accion: 'version_subida' };
    case 'marcar_listo': return { ...base, actor: { clase: 'usuario', id: c.por }, accion: 'listo' };
    case 'completar': return { ...base, actor: { clase: 'usuario', id: c.por }, accion: 'completado' };
  }
}

// Mock sin estado: cada respuesta sale del input o de datos ficticios fijos.
export function crearGestor(o: { readonly ahora?: () => string } = {}): Gestor & LecturaEstado {
  const ahora = o.ahora ?? (() => AHORA_FIJO);
  return {
    async ejecutar(c) {
      const pedido = pedidoDe(c);
      return { clase: 'aplicado', pedido, hecho: hechoDe(c, pedido.estado, ahora()) };
    },
    async cola(ruta) {
      return COLAS[ruta].map((id): PedidoGestor => ({
        id, tipo: 'nda', falta: [], aplicados: [], estado: ESTADO_DE[ruta], responsable: null,
      }));
    },
    async ficha(id) {
      return Object.values(FICHAS).find((f) => f.id === id);
    },
    async leerDesde(desde) {
      if (desde !== null) return { clase: 'ok', hechos: [], cursor: desde };
      return { clase: 'ok', hechos: HECHOS_GESTOR, cursor: HECHOS_GESTOR.at(-1)?.id ?? null };
    },
  };
}
