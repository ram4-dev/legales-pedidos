import type {
  AccionAuditoria, Adjunto, Aviso, Campos, CampoExtraible, DetalleEvento, Derivacion, EventoAuditoria,
  ConsultasAsociacion, Fusion, MensajeEntrante, MotivoFusion, NombreCampo, Pedido, PosibleDuplicado,
  ResultadoIntake, TipoConocido,
} from './tipos.ts';
import { textoDe } from './normalizar.ts';
import { clasificar } from './clasificar.ts';
import { extraerCampos } from './extraer.ts';
import { camposFaltantes } from './validar.ts';
import { asociar } from './asociar.ts';
import { abrirBaseEnMemoria, leerResultado, RepoSqlite } from './base.ts';

// Lo que el Intake necesita de la base. La implementación es SQL (base.ts): nada se carga entero en memoria.
export interface Listas {
  fusiones: Fusion; posiblesDuplicados: PosibleDuplicado; derivaciones: Derivacion; avisos: Aviso; eventos: EventoAuditoria;
}
export interface Repo extends ConsultasAsociacion {
  existeMensaje(idOrigen: string): boolean;
  guardarMensaje(m: MensajeEntrante, pedidoId: string): void;
  mensajesDe(pedidoId: string): MensajeEntrante[];   // en orden de llegada
  guardarPedido(p: Pedido): void;                     // crea o reemplaza
  siguienteId(): string;
  fueDerivado(pedidoId: string): boolean;
  agregar<K extends keyof Listas>(lista: K, x: Listas[K]): void;
}

function comparar(a: MensajeEntrante, b: MensajeEntrante): number {
  if (a.recibidoEn !== b.recibidoEn) return a.recibidoEn < b.recibidoEn ? -1 : 1;
  if (a.idOrigen !== b.idOrigen) return a.idOrigen < b.idOrigen ? -1 : 1;
  return 0;
}

function sinRepetir(adjuntos: readonly Adjunto[], previos: readonly Adjunto[] = []): Adjunto[] {
  const vistos = new Set(previos.map((a) => a.sha256));
  const nuevos: Adjunto[] = [];
  for (const a of adjuntos) {
    if (vistos.has(a.sha256)) continue;
    vistos.add(a.sha256);
    nuevos.push(a);
  }
  return nuevos;
}

function emitir(r: Repo, m: MensajeEntrante, pedidoId: string, accion: AccionAuditoria, detalle: DetalleEvento): void {
  r.agregar('eventos', { en: m.recibidoEn, actor: 'intake', pedidoId, accion, detalle });
}

// El canal del último mensaje de ese solicitante en el pedido; si no tiene, el del mensaje actual.
function canalDe(mensajes: readonly MensajeEntrante[], solicitante: string, m: MensajeEntrante) {
  for (let i = mensajes.length - 1; i >= 0; i--) {
    const x = mensajes[i];
    if (x !== undefined && x.remitente === solicitante) return x.canal;
  }
  return m.canal;
}

// Emite pedido_incompleto y un aviso por solicitante, en el orden de `solicitantes`.
function marcarIncompleto(r: Repo, m: MensajeEntrante, p: Pedido): void {
  emitir(r, m, p.id, 'pedido_incompleto', { campos: [...p.faltantes] });
  const texto = `Pedido ${p.id}: faltan datos (${p.faltantes.join(', ')}). Responda en este mismo hilo o incluya ${p.id} en el asunto o el texto.`;
  const mensajes = r.mensajesDe(p.id);
  for (const para of p.solicitantes) {
    r.agregar('avisos', { pedidoId: p.id, para, canal: canalDe(mensajes, para, m), faltantes: [...p.faltantes], texto, en: m.recibidoEn });
  }
}

function derivar(r: Repo, m: MensajeEntrante, p: Pedido): void {
  if (p.tipo === 'desconocido' || r.fueDerivado(p.id)) return;
  const tipo: TipoConocido = p.tipo;
  r.agregar('derivaciones', { pedidoId: p.id, tipo, en: m.recibidoEn });
  emitir(r, m, p.id, 'derivado_a_triage', { tipo });
}

function crearPedido(r: Repo, m: MensajeEntrante, id: string, posible?: { candidato: string; confianza: number }): void {
  const texto = textoDe(m);
  const tipo = clasificar(texto);
  const campos = extraerCampos(texto);
  const adjuntos = sinRepetir(m.adjuntos);
  const faltantes = camposFaltantes(tipo, campos, adjuntos.length);
  const pedido: Pedido = {
    id, tipo, solicitantes: [m.remitente],
    estado: faltantes.length > 0 ? 'incompleto' : 'recibido',
    campos, faltantes, mensajes: [m.idOrigen], adjuntos,
  };
  r.guardarPedido(pedido);
  emitir(r, m, pedido.id, 'pedido_creado', { idOrigen: m.idOrigen, canal: m.canal, tipo, solicitante: m.remitente });
  if (posible) {
    emitir(r, m, pedido.id, 'posible_duplicado', { idOrigen: m.idOrigen, candidato: posible.candidato, confianza: posible.confianza });
    r.agregar('posiblesDuplicados', { pedidoId: pedido.id, candidato: posible.candidato, idOrigen: m.idOrigen, confianza: posible.confianza });
  }
  if (faltantes.length > 0) marcarIncompleto(r, m, pedido);
  else derivar(r, m, pedido);
}

function aplicarExistente(r: Repo, m: MensajeEntrante, pedido: Pedido, motivo: MotivoFusion, confianza: number): void {
  // 1. Asociar el mensaje.
  const cantidadAdjuntosAntes = pedido.adjuntos.length;
  pedido.mensajes.push(m.idOrigen);
  pedido.adjuntos.push(...sinRepetir(m.adjuntos, pedido.adjuntos));
  r.agregar('fusiones', { pedidoId: pedido.id, idOrigen: m.idOrigen, motivo, confianza });
  emitir(r, m, pedido.id, 'mensaje_asociado', { idOrigen: m.idOrigen, canal: m.canal, solicitante: m.remitente, motivo, confianza });
  // 2. Sumar al remitente si no era solicitante (hilo o duplicado).
  if (!pedido.solicitantes.includes(m.remitente)) {
    pedido.solicitantes.push(m.remitente);
    emitir(r, m, pedido.id, 'solicitante_agregado', { solicitante: m.remitente, motivo, confianza });
  }
  // 3. Reclasificar solo si es desconocido.
  const antes = [...pedido.faltantes];
  let antesParaCompletados: NombreCampo[] = antes;
  if (pedido.tipo === 'desconocido') {
    const nuevo = clasificar(r.mensajesDe(pedido.id).map(textoDe).join('\n'));
    if (nuevo !== 'desconocido') {
      // Los faltantes del tipo recién fijado, con los datos que había antes de este mensaje.
      antesParaCompletados = [...antes, ...camposFaltantes(nuevo, pedido.campos, cantidadAdjuntosAntes)];
      pedido.tipo = nuevo;
    }
  }
  // 4. Campos nuevos, sin pisar.
  const extraidos = extraerCampos(textoDe(m));
  for (const k of Object.keys(extraidos) as CampoExtraible[]) {
    const valor = extraidos[k];
    if (valor !== undefined && pedido.campos[k] === undefined) (pedido.campos as Campos)[k] = valor;
  }
  // 5. Revalidar.
  pedido.faltantes = camposFaltantes(pedido.tipo, pedido.campos, pedido.adjuntos.length);
  const completados = antesParaCompletados.filter((f, i, a) => a.indexOf(f) === i && !pedido.faltantes.includes(f));
  if (completados.length > 0) emitir(r, m, pedido.id, 'datos_completados', { idOrigen: m.idOrigen, motivo, campos: completados });
  // 6. Estado, derivación y avisos.
  if (pedido.faltantes.length === 0) {
    pedido.estado = 'recibido';
    derivar(r, m, pedido);
  } else {
    pedido.estado = 'incompleto';
    if (antes.join() !== pedido.faltantes.join()) marcarIncompleto(r, m, pedido);
  }
  r.guardarPedido(pedido);
}

export type PasoMensaje =
  | { clase: 'procesado'; idOrigen: string; pedidoId: string }
  | { clase: 'ya_procesado'; idOrigen: string };

// Procesa una tanda contra lo que ya está en la base. Cada mensaje ve lo que dejaron los anteriores de la misma tanda.
export function avanzar(r: Repo, mensajes: readonly MensajeEntrante[]): PasoMensaje[] {
  const pasos: PasoMensaje[] = [];
  for (const m of [...mensajes].sort(comparar)) {
    if (r.existeMensaje(m.idOrigen)) {
      pasos.push({ clase: 'ya_procesado', idOrigen: m.idOrigen });
      continue;
    }
    const a = asociar(m, r);
    if (a.clase === 'nuevo') {
      const id = r.siguienteId();
      r.guardarMensaje(m, id);
      crearPedido(r, m, id, a.posibleDuplicado);
      pasos.push({ clase: 'procesado', idOrigen: m.idOrigen, pedidoId: id });
    } else {
      const pedido = r.pedido(a.pedidoId);
      r.guardarMensaje(m, a.pedidoId);
      if (pedido) aplicarExistente(r, m, pedido, a.motivo, a.confianza);
      pasos.push({ clase: 'procesado', idOrigen: m.idOrigen, pedidoId: a.pedidoId });
    }
  }
  return pasos;
}

// La bandeja de demo usa el mismo motor, con una base en memoria que se descarta al terminar.
export function procesarBandeja(mensajes: readonly MensajeEntrante[]): ResultadoIntake {
  const db = abrirBaseEnMemoria();
  try {
    db.exec('BEGIN');
    avanzar(new RepoSqlite(db), mensajes);
    db.exec('COMMIT');
    return leerResultado(db, ':memory:');
  } finally {
    db.close();
  }
}
