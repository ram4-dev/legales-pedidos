// Lo que viaja entre app y la API de permisos: estados del pedido, nombres de campo y tareas de Legales.
export const ESTADOS_INTAKE = ['recibido', 'incompleto'] as const;
export type EstadoIntake = (typeof ESTADOS_INTAKE)[number];
export const ESTADOS_GESTOR = [
  'en_triage', 'en_plantilla', 'en_redaccion', 'en_revision_especializada', 'listo_para_entrega', 'completado',
] as const;
export type EstadoGestor = (typeof ESTADOS_GESTOR)[number];
export type EstadoPedido = EstadoIntake | EstadoGestor;
export const ESTADOS_PEDIDO: readonly EstadoPedido[] = [...ESTADOS_INTAKE, ...ESTADOS_GESTOR];
export const NOMBRES_CAMPO = ['contraparte', 'proposito', 'objeto_servicio', 'plazo', 'documento_adjunto', 'tipo'] as const;
export type NombreCampo = (typeof NOMBRES_CAMPO)[number];
export type Faltante = NombreCampo;   // lista cerrada
export const RUTAS = ['plantilla', 'redaccion', 'revision_especializada'] as const;
export type Ruta = (typeof RUTAS)[number];
