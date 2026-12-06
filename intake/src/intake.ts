import type {
  AccionAuditoria, Adjunto, Aviso, Campos, CampoExtraible, DetalleEvento, Derivacion, EventoAuditoria,
  Fusion, MensajeEntrante, MotivoFusion, NombreCampo, Pedido, PosibleDuplicado, ResultadoIntake,
  TipoConocido, VistaPedido,
} from './tipos.ts';
import { textoDe } from './normalizar.ts';
import { clasificar } from './clasificar.ts';
import { extraerCampos } from './extraer.ts';
import { camposFaltantes } from './validar.ts';
import { asociar } from './asociar.ts';

export interface Estado {
  pedidos: Pedido[];
  mensajesPorId: Map<string, MensajeEntrante>;
  siguiente: number;
  derivados: Set<string>;
  fusiones: Fusion[];
  posiblesDuplicados: PosibleDuplicado[];
  derivaciones: Derivacion[];
  avisos: Aviso[];
  eventos: EventoAuditoria[];
}

export function formatearId(n: number): string {
  return `P-${String(n).padStart(4, '0')}`;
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

function mensajesDe(e: Estado, p: Pedido): MensajeEntrante[] {
  const out: MensajeEntrante[] = [];
  for (const id of p.mensajes) {
    const x = e.mensajesPorId.get(id);
    if (x !== undefined) out.push(x);
  }
  return out;
}

function vistaDe(e: Estado, p: Pedido): VistaPedido {
  const v: VistaPedido = {
    id: p.id, tipo: p.tipo, solicitantes: p.solicitantes,
    mensajes: mensajesDe(e, p),
    hashes: new Set(p.adjuntos.map((a) => a.sha256)),
  };
  if (p.campos.contraparte !== undefined) v.contraparte = p.campos.contraparte;
  return v;
}

function emitir(e: Estado, m: MensajeEntrante, pedidoId: string, accion: AccionAuditoria, detalle: DetalleEvento): void {
  e.eventos.push({ en: m.recibidoEn, actor: 'intake', pedidoId, accion, detalle });
}

function canalDe(e: Estado, p: Pedido, solicitante: string, m: MensajeEntrante) {
  for (let i = p.mensajes.length - 1; i >= 0; i--) {
    const id = p.mensajes[i];
    const x = id === undefined ? undefined : e.mensajesPorId.get(id);
    if (x !== undefined && x.remitente === solicitante) return x.canal;
  }
  return m.canal;
}

// Emite pedido_incompleto y un aviso por solicitante, en el orden de `solicitantes`.
function marcarIncompleto(e: Estado, m: MensajeEntrante, p: Pedido): void {
  emitir(e, m, p.id, 'pedido_incompleto', { campos: [...p.faltantes] });
  const texto = `Pedido ${p.id}: faltan datos (${p.faltantes.join(', ')}). Responda en este mismo hilo o incluya ${p.id} en el asunto o el texto.`;
  for (const para of p.solicitantes) {
    e.avisos.push({ pedidoId: p.id, para, canal: canalDe(e, p, para, m), faltantes: [...p.faltantes], texto, en: m.recibidoEn });
  }
}

function derivar(e: Estado, m: MensajeEntrante, p: Pedido): void {
  if (e.derivados.has(p.id) || p.tipo === 'desconocido') return;
  const tipo: TipoConocido = p.tipo;
  e.derivados.add(p.id);
  e.derivaciones.push({ pedidoId: p.id, tipo, en: m.recibidoEn });
  emitir(e, m, p.id, 'derivado_a_triage', { tipo });
}

function crearPedido(e: Estado, m: MensajeEntrante, posible?: { candidato: string; confianza: number }): void {
  const texto = textoDe(m);
  const tipo = clasificar(texto);
  const campos = extraerCampos(texto);
  const adjuntos = sinRepetir(m.adjuntos);
  const faltantes = camposFaltantes(tipo, campos, adjuntos.length);
  const pedido: Pedido = {
    id: formatearId(e.siguiente), tipo, solicitantes: [m.remitente],
    estado: faltantes.length > 0 ? 'incompleto' : 'recibido',
    campos, faltantes, mensajes: [m.idOrigen], adjuntos,
  };
  e.siguiente += 1;
  e.pedidos.push(pedido);
  emitir(e, m, pedido.id, 'pedido_creado', { idOrigen: m.idOrigen, canal: m.canal, tipo, solicitante: m.remitente });
  if (posible) {
    emitir(e, m, pedido.id, 'posible_duplicado', { idOrigen: m.idOrigen, candidato: posible.candidato, confianza: posible.confianza });
    e.posiblesDuplicados.push({ pedidoId: pedido.id, candidato: posible.candidato, idOrigen: m.idOrigen, confianza: posible.confianza });
  }
  if (faltantes.length > 0) marcarIncompleto(e, m, pedido);
  else derivar(e, m, pedido);
}

function aplicarExistente(e: Estado, m: MensajeEntrante, pedido: Pedido, motivo: MotivoFusion, confianza: number): void {
  // 1. Asociar el mensaje.
  const cantidadAdjuntosAntes = pedido.adjuntos.length;
  pedido.mensajes.push(m.idOrigen);
  pedido.adjuntos.push(...sinRepetir(m.adjuntos, pedido.adjuntos));
  e.fusiones.push({ pedidoId: pedido.id, idOrigen: m.idOrigen, motivo, confianza });
  emitir(e, m, pedido.id, 'mensaje_asociado', { idOrigen: m.idOrigen, canal: m.canal, motivo, confianza });
  // 2. Sumar al remitente si no era solicitante (hilo o duplicado).
  if (!pedido.solicitantes.includes(m.remitente)) {
    pedido.solicitantes.push(m.remitente);
    emitir(e, m, pedido.id, 'solicitante_agregado', { solicitante: m.remitente, motivo, confianza });
  }
  // 3. Reclasificar solo si es desconocido.
  const antes = [...pedido.faltantes];
  let antesParaCompletados: NombreCampo[] = antes;
  if (pedido.tipo === 'desconocido') {
    const nuevo = clasificar(mensajesDe(e, pedido).map(textoDe).join('\n'));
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
  if (completados.length > 0) emitir(e, m, pedido.id, 'datos_completados', { idOrigen: m.idOrigen, motivo, campos: completados });
  // 6. Estado, derivación y avisos.
  if (pedido.faltantes.length === 0) {
    pedido.estado = 'recibido';
    derivar(e, m, pedido);
  } else {
    pedido.estado = 'incompleto';
    if (antes.join() !== pedido.faltantes.join()) marcarIncompleto(e, m, pedido);
  }
}

export type PasoMensaje =
  | { clase: 'procesado'; idOrigen: string; pedidoId: string; mensaje: MensajeEntrante }
  | { clase: 'ya_procesado'; idOrigen: string };

export function estadoInicial(previo?: { resultado: ResultadoIntake; mensajes: readonly MensajeEntrante[] }): Estado {
  if (previo === undefined) {
    return {
      pedidos: [], mensajesPorId: new Map(), siguiente: 1, derivados: new Set(),
      fusiones: [], posiblesDuplicados: [], derivaciones: [], avisos: [], eventos: [],
    };
  }
  const r = previo.resultado;
  return {
    pedidos: structuredClone(r.pedidos),
    mensajesPorId: new Map(previo.mensajes.map((m) => [m.idOrigen, m])),
    siguiente: r.pedidos.length + 1,
    derivados: new Set(r.derivaciones.map((d) => d.pedidoId)),
    fusiones: [...r.fusiones], posiblesDuplicados: [...r.posiblesDuplicados],
    derivaciones: [...r.derivaciones], avisos: [...r.avisos], eventos: [...r.eventos],
  };
}

export function avanzar(e: Estado, mensajes: readonly MensajeEntrante[]): PasoMensaje[] {
  const pasos: PasoMensaje[] = [];
  for (const m of [...mensajes].sort(comparar)) {
    if (e.mensajesPorId.has(m.idOrigen)) {
      pasos.push({ clase: 'ya_procesado', idOrigen: m.idOrigen });
      continue;
    }
    e.mensajesPorId.set(m.idOrigen, m);
    const a = asociar(m, e.pedidos.map((p) => vistaDe(e, p)));
    if (a.clase === 'nuevo') {
      crearPedido(e, m, a.posibleDuplicado);
      pasos.push({ clase: 'procesado', idOrigen: m.idOrigen, pedidoId: e.pedidos.at(-1)!.id, mensaje: m });
    } else {
      const pedido = e.pedidos.find((p) => p.id === a.pedidoId);
      if (pedido) aplicarExistente(e, m, pedido, a.motivo, a.confianza);
      pasos.push({ clase: 'procesado', idOrigen: m.idOrigen, pedidoId: a.pedidoId, mensaje: m });
    }
  }
  return pasos;
}

export function resultadoDe(e: Estado): ResultadoIntake {
  return {
    pedidos: e.pedidos, fusiones: e.fusiones, posiblesDuplicados: e.posiblesDuplicados,
    derivaciones: e.derivaciones, avisos: e.avisos, eventos: e.eventos,
  };
}

export function procesarBandeja(mensajes: readonly MensajeEntrante[]): ResultadoIntake {
  const e = estadoInicial();
  avanzar(e, mensajes);
  return resultadoDe(e);
}
