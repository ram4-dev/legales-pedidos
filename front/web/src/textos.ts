// Etiquetas de estados y mensajes de error. El texto siempre va escrito, nunca solo el color.
export const SIN_CONEXION = 'No se pudo conectar con el servidor';
export const NO_ENCONTRADO = 'No encontrado';

const ERRORES: Readonly<Record<string, string>> = {
  otra_tarea: 'Es de otra tarea',
  no_es_responsable: 'Solo puede hacerlo quien lo tomó',
  transicion_invalida: 'No se puede en este estado',
  faltan_datos: 'Faltan datos',
  request_id_reusado: 'Pedido repetido con otros datos',
  pedido_inexistente: 'No encontrado',
  contenido_vacio: 'El archivo está vacío',
  muy_grande: 'El archivo supera 1 MB',
  cuerpo_vacio: 'El mensaje está vacío',
  sin_datos: 'Completá al menos un dato',
};

export const ESTADOS: Readonly<Record<string, string>> = {
  recibido: 'Recibido',
  incompleto: 'Incompleto',
  en_triage: 'En Triage',
  en_plantilla: 'En plantilla',
  en_redaccion: 'En redacción',
  en_revision_especializada: 'En revisión especializada',
  listo_para_entrega: 'Listo para entrega',
  completado: 'Completado',
};

export const FALTANTES: Readonly<Record<string, string>> = {
  contraparte: 'contraparte',
  proposito: 'propósito',
  objeto_servicio: 'objeto del servicio',
  plazo: 'plazo',
  documento_adjunto: 'documento adjunto',
  tipo: 'tipo de pedido',
};

export const CANALES: Readonly<Record<string, string>> = { correo: 'Correo', chat: 'Chat' };

export const ROLES: Readonly<Record<string, string>> = {
  solicitante: 'solicitante',
  legales: 'Legales',
  empleado: 'empleado',
  admin: 'admin',
};

export const VISTAS: Readonly<Record<string, string>> = {
  simulador: 'Simulador',
  'mis-pedidos': 'Mis pedidos',
  legales: 'Legales',
  avisos: 'Avisos',
  auditoria: 'Auditoría',
  metricas: 'Métricas',
};

// `ya_tomado` lleva el nombre de quien tomó el pedido.
export function textoError(clave: string, quien?: string): string {
  if (clave === 'ya_tomado') return `Ya lo tomó ${quien ?? 'otra persona'}`;
  return ERRORES[clave] ?? 'No se pudo completar la acción';
}

export function textoStatus(status: number): string {
  if (status === 0) return SIN_CONEXION;
  if (status === 404) return NO_ENCONTRADO;
  return 'No se pudo completar la acción';
}

export const TIPOS: Readonly<Record<string, string>> = {
  nda: 'NDA',
  proveedor: 'Contrato con proveedor',
  revision_documento: 'Revisión de documento',
  desconocido: 'Sin tipo',
};

// Etiqueta de cada dato que el solicitante puede completar desde la pantalla, con su ayuda.
export const CAMPOS_FORMULARIO: Readonly<Record<string, { readonly etiqueta: string; readonly ayuda: string }>> = {
  tipo: { etiqueta: 'Tipo de pedido', ayuda: 'Qué necesitás de Legales' },
  contraparte: { etiqueta: 'Contraparte', ayuda: 'La empresa o persona con quien se firma' },
  proposito: { etiqueta: 'Propósito', ayuda: 'Para qué se necesita el contrato' },
  objeto_servicio: { etiqueta: 'Objeto del servicio', ayuda: 'Qué servicio o suministro se contrata' },
  plazo: { etiqueta: 'Plazo', ayuda: 'Por ejemplo, 12 meses' },
};

export const ESTADOS_ABIERTOS = ['incompleto'];
