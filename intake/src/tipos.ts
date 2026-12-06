export type Canal = 'correo' | 'chat';
export type TipoPedido = 'nda' | 'proveedor' | 'revision_documento' | 'desconocido';
export type TipoConocido = Exclude<TipoPedido, 'desconocido'>;
export type EstadoIntake = 'recibido' | 'incompleto';
export type MotivoFusion = 'hilo' | 'id_en_asunto' | 'duplicado';   // id_en_asunto cubre asunto o texto
export type NombreCampo = 'contraparte' | 'proposito' | 'objeto_servicio' | 'plazo' | 'documento_adjunto' | 'tipo';
export type CampoExtraible = 'contraparte' | 'proposito' | 'objeto_servicio' | 'plazo';
export type Campos = Partial<Record<CampoExtraible, string>>;

export interface Adjunto { nombre: string; tipoMime: string; sha256: string; bytes: number }

export interface MensajeEntrante {
  canal: Canal;
  idOrigen: string;          // correo: Message-ID sin <>; chat: 'chat:<id>'
  hiloOrigen: string[];      // correo: In-Reply-To + References sin <>; chat: ['chat:<hilo>'] o []
  remitente: string;         // email en minúsculas
  recibidoEn: string;        // ISO 8601 UTC (toISOString)
  asunto?: string;
  cuerpo: string;
  adjuntos: Adjunto[];
}

export interface Pedido {
  id: string;                // 'P-0001'
  tipo: TipoPedido;
  solicitantes: string[];
  estado: EstadoIntake;
  campos: Campos;
  faltantes: NombreCampo[];
  mensajes: string[];        // idOrigen, en orden de llegada; [0] es el origen
  adjuntos: Adjunto[];       // sin repetir sha256
}

export interface Fusion { pedidoId: string; idOrigen: string; motivo: MotivoFusion; confianza: number }
export interface PosibleDuplicado { pedidoId: string; candidato: string; idOrigen: string; confianza: number }
export interface Derivacion { pedidoId: string; tipo: TipoConocido; en: string }
export interface Aviso { pedidoId: string; para: string; canal: Canal; faltantes: NombreCampo[]; texto: string; en: string }

export type AccionAuditoria =
  | 'pedido_creado' | 'mensaje_asociado' | 'solicitante_agregado' | 'pedido_incompleto'
  | 'datos_completados' | 'derivado_a_triage' | 'posible_duplicado';

// Lista cerrada de claves (CA-21): no hay forma de meter cuerpo, asunto ni adjuntos por tipos.
export interface DetalleEvento {
  idOrigen?: string; canal?: Canal; motivo?: MotivoFusion; confianza?: number;
  campos?: NombreCampo[]; solicitante?: string; candidato?: string; tipo?: TipoPedido;
  // Claves de contenido prohibidas con never: cierra el hueco de asignar una variable o spread de MensajeEntrante.
  cuerpo?: never; asunto?: never; adjuntos?: never;
}
export interface EventoAuditoria { en: string; actor: 'intake'; pedidoId: string; accion: AccionAuditoria; detalle: DetalleEvento }

export type MotivoErrorLectura =
  | 'eml_invalido' | 'sin_remitente' | 'sin_fecha'
  | 'json_invalido' | 'campo_faltante' | 'autor_desconocido';
export interface ErrorLectura { archivo: string; motivo: MotivoErrorLectura }   // archivo: 'correo/m01.eml'

export type Directorio = Readonly<Record<string, string>>;

export interface ResultadoIntake {
  pedidos: Pedido[];
  fusiones: Fusion[];
  posiblesDuplicados: PosibleDuplicado[];
  derivaciones: Derivacion[];
  avisos: Aviso[];
  eventos: EventoAuditoria[];
}

// Asociación (asociar.ts): lo que asociar le pregunta a la base, sin cargar todos los pedidos.
export interface Parecido {
  pedidoId: string;
  jaccard: number;     // el mayor Jaccard de palabras contra los mensajes del pedido
  adjunto: boolean;    // el pedido tiene algún adjunto con el mismo sha256
}
export interface ConsultasAsociacion {
  // El pedido creado antes entre los que tienen alguno de esos mensajes.
  pedidoDeHilo(ids: readonly string[]): string | undefined;
  pedido(id: string): Pedido | undefined;
  // Pedidos con alguna palabra o algún adjunto en común, en orden de creación.
  parecidos(palabras: ReadonlySet<string>, hashes: ReadonlySet<string>): Parecido[];
}
export type Asociacion =
  | { clase: 'existente'; pedidoId: string; motivo: MotivoFusion; confianza: number }
  | { clase: 'nuevo'; posibleDuplicado?: { candidato: string; confianza: number } };

// Esperado y evaluación (evaluar.ts)
export interface Esperado {
  pedidos: {
    mensajes: { idOrigen: string; motivo: 'origen' | MotivoFusion }[];
    tipo: TipoPedido; estado: EstadoIntake; solicitantes: string[];
    faltantesAlIngresar: NombreCampo[]; faltantes: NombreCampo[];
  }[];
  posiblesDuplicados: { idOrigen: string; candidatoOrigen: string }[];
  erroresLectura: ErrorLectura[];
}
export interface Metrica { vp: number; fp: number; fn: number; precision: number; recall: number }
export interface Diferencia { origen: string; pedidoId?: string; problema: string }  // solo IDs, tipos, estados, nombres de campos y emails
export interface Evaluacion {
  duplicados: Metrica;
  posiblesDuplicados: { esperados: number; marcados: number; coinciden: number };
  faltantesAlIngresar: Metrica;
  pedidos: { esperados: number; obtenidos: number; diferencias: Diferencia[] };
  erroresLectura: { esperados: number; obtenidos: number; coinciden: number };
}

export interface Reporte extends ResultadoIntake {
  mensajesLeidos: number;
  erroresLectura: ErrorLectura[];
  evaluacion: Evaluacion | null;
}
