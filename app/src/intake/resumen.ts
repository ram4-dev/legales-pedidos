import type { EstadoIntake, Metrica, MotivoFusion, Reporte, TipoPedido } from './tipos.ts';

// Orden de las categorías: el de las uniones de tipos.ts. Van siempre, con 0 si no hay.
const ESTADOS: readonly EstadoIntake[] = ['recibido', 'incompleto'];
const TIPOS: readonly TipoPedido[] = ['nda', 'proveedor', 'revision_documento', 'desconocido'];
const MOTIVOS: readonly MotivoFusion[] = ['hilo', 'id_en_asunto', 'duplicado'];

function conteos<T extends string>(categorias: readonly T[], valores: readonly T[]): string {
  return categorias.map((c) => `${c} ${valores.filter((v) => v === c).length}`).join(', ');
}

function unicos(xs: readonly string[]): string[] {
  return [...new Set(xs)];
}

function metrica(nombre: string, m: Metrica): string {
  return `  ${nombre}: vp ${m.vp}, fp ${m.fp}, fn ${m.fn}, precisión ${m.precision.toFixed(2)}, recall ${m.recall.toFixed(2)}`;
}

// Solo cantidades, IDs, tipos, estados, motivos, nombres de campos y de archivos de la bandeja, y métricas (05 §5.10, §6).
export function resumen(reporte: Reporte): string {
  const l: string[] = [];
  l.push(`${reporte.mensajesLeidos} mensajes, ${reporte.pedidos.length} pedidos`);

  l.push(`Errores de lectura: ${reporte.erroresLectura.length}`);
  for (const e of reporte.erroresLectura) l.push(`  ${e.archivo}: ${e.motivo}`);

  l.push(`Pedidos por estado: ${conteos(ESTADOS, reporte.pedidos.map((p) => p.estado))}`);
  l.push(`Pedidos por tipo: ${conteos(TIPOS, reporte.pedidos.map((p) => p.tipo))}`);
  l.push(`Fusiones: ${conteos(MOTIVOS, reporte.fusiones.map((f) => f.motivo))}`);

  l.push(`Posibles duplicados: ${reporte.posiblesDuplicados.length}`);
  for (const d of reporte.posiblesDuplicados) l.push(`  ${d.pedidoId} con ${d.candidato}`);

  // Los pedidos de datos al solicitante los redacta Notificaciones; acá se cuentan los hechos pedido_incompleto.
  const conPedido = unicos(reporte.eventos.filter((e) => e.accion === 'pedido_incompleto').map((e) => e.pedidoId));
  l.push(`Pedidos de datos: ${conPedido.length}${conPedido.length > 0 ? ` (${conPedido.join(', ')})` : ''}`);
  l.push(`Derivaciones a Triage: ${reporte.derivaciones.length}`);

  const incompletos = reporte.pedidos.filter((p) => p.estado === 'incompleto');
  l.push(
    incompletos.length === 0
      ? 'Incompletos al final: 0'
      : `Incompletos al final: ${incompletos.map((p) => `${p.id} [${p.faltantes.join(', ')}]`).join(', ')}`,
  );

  const ev = reporte.evaluacion;
  if (ev === null) {
    l.push('Sin esperado.json: no se evalúa');
  } else {
    l.push('Evaluación');
    l.push(metrica('Duplicados', ev.duplicados));
    const pd = ev.posiblesDuplicados;
    l.push(`  Posibles duplicados: esperados ${pd.esperados}, marcados ${pd.marcados}, coinciden ${pd.coinciden}`);
    l.push(metrica('Faltantes al ingresar', ev.faltantesAlIngresar));
    const p = ev.pedidos;
    l.push(`  Pedidos: esperados ${p.esperados}, obtenidos ${p.obtenidos}, diferencias ${p.diferencias.length}`);
    for (const d of p.diferencias) {
      l.push(`    - ${d.origen}${d.pedidoId === undefined ? '' : ` ${d.pedidoId}`}: ${d.problema}`);
    }
    const e = ev.erroresLectura;
    l.push(`  Errores de lectura: esperados ${e.esperados}, obtenidos ${e.obtenidos}, coinciden ${e.coinciden}`);
  }
  return l.join('\n');
}
