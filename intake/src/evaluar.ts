import type {
  Diferencia, ErrorLectura, Esperado, Evaluacion, Metrica, Pedido, ResultadoIntake,
} from './tipos.ts';

type PedidoEsperado = Esperado['pedidos'][number];

function clave(...partes: string[]): string {
  return partes.join('\u0000');
}

function origenDe(pedido: Pedido): string {
  return pedido.mensajes[0] ?? pedido.id;
}

function origenEsperado(p: PedidoEsperado): string {
  const m = p.mensajes.find((x) => x.motivo === 'origen') ?? p.mensajes[0];
  return m?.idOrigen ?? '';
}

function contar(obtenidos: Set<string>, esperados: Set<string>): { vp: number; fp: number; fn: number } {
  let vp = 0;
  for (const k of obtenidos) if (esperados.has(k)) vp += 1;
  return { vp, fp: obtenidos.size - vp, fn: esperados.size - vp };
}

export function metrica(vp: number, fp: number, fn: number): Metrica {
  return {
    vp, fp, fn,
    precision: vp + fp === 0 ? 1 : vp / (vp + fp),
    recall: vp + fn === 0 ? 1 : vp / (vp + fn),
  };
}

function lista(xs: readonly string[]): string {
  return `[${xs.join(', ')}]`;
}

function mismoConjunto(a: readonly string[], b: readonly string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((x) => sb.has(x));
}

function diferenciasDe(origen: string, obtenido: Pedido, esperado: PedidoEsperado): Diferencia[] {
  const base = { origen, pedidoId: obtenido.id };
  const out: Diferencia[] = [];
  if (obtenido.tipo !== esperado.tipo) {
    out.push({ ...base, problema: `tipo: esperado ${esperado.tipo}, obtenido ${obtenido.tipo}` });
  }
  if (obtenido.estado !== esperado.estado) {
    out.push({ ...base, problema: `estado: esperado ${esperado.estado}, obtenido ${obtenido.estado}` });
  }
  const sa = esperado.solicitantes;
  const sb = obtenido.solicitantes;
  if (sa.length !== sb.length || sa.some((x, i) => x !== sb[i])) {
    out.push({ ...base, problema: `solicitantes: esperado ${lista(sa)}, obtenido ${lista(sb)}` });
  }
  if (!mismoConjunto(esperado.faltantes, obtenido.faltantes)) {
    out.push({ ...base, problema: `faltantes: esperado ${lista(esperado.faltantes)}, obtenido ${lista(obtenido.faltantes)}` });
  }
  return out;
}

export function evaluar(r: ResultadoIntake, errores: readonly ErrorLectura[], e: Esperado): Evaluacion {
  const porId = new Map<string, Pedido>();
  const porOrigen = new Map<string, Pedido>();
  for (const p of r.pedidos) {
    porId.set(p.id, p);
    const o = origenDe(p);
    if (!porOrigen.has(o)) porOrigen.set(o, p);
  }

  // Duplicados
  const dupObtenidos = new Set<string>();
  for (const f of r.fusiones) {
    if (f.motivo !== 'duplicado') continue;
    const destino = porId.get(f.pedidoId);
    dupObtenidos.add(clave(f.idOrigen, destino ? origenDe(destino) : f.pedidoId));
  }
  const dupEsperados = new Set<string>();
  for (const p of e.pedidos) {
    const o = origenEsperado(p);
    for (const m of p.mensajes) if (m.motivo === 'duplicado') dupEsperados.add(clave(m.idOrigen, o));
  }
  const c = contar(dupObtenidos, dupEsperados);

  // Posibles duplicados
  const posObtenidos = new Set(
    r.posiblesDuplicados.map((d) => clave(d.idOrigen, porId.get(d.candidato)?.mensajes[0] ?? d.candidato)),
  );
  const posEsperados = new Set(e.posiblesDuplicados.map((d) => clave(d.idOrigen, d.candidatoOrigen)));

  // Faltantes al ingresar
  const falObtenidos = new Set<string>();
  for (const p of r.pedidos) {
    const ev = r.eventos.find((x) => x.accion === 'pedido_incompleto' && x.pedidoId === p.id);
    for (const campo of ev?.detalle.campos ?? []) falObtenidos.add(clave(origenDe(p), campo));
  }
  const falEsperados = new Set<string>();
  for (const p of e.pedidos) {
    const o = origenEsperado(p);
    for (const campo of p.faltantesAlIngresar) falEsperados.add(clave(o, campo));
  }
  const f = contar(falObtenidos, falEsperados);

  // Pedidos y diferencias
  const diferencias: Diferencia[] = [];
  const emparejados = new Set<Pedido>();
  for (const p of e.pedidos) {
    const origen = origenEsperado(p);
    const obtenido = porOrigen.get(origen);
    if (!obtenido || emparejados.has(obtenido)) {
      diferencias.push({ origen, problema: 'falta pedido' });
      continue;
    }
    emparejados.add(obtenido);
    diferencias.push(...diferenciasDe(origen, obtenido, p));
  }
  for (const p of r.pedidos) {
    if (!emparejados.has(p)) diferencias.push({ origen: origenDe(p), pedidoId: p.id, problema: 'pedido sobrante' });
  }

  // Errores de lectura
  const errObtenidos = new Set(errores.map((x) => clave(x.archivo, x.motivo)));
  const errEsperados = new Set(e.erroresLectura.map((x) => clave(x.archivo, x.motivo)));

  return {
    duplicados: metrica(c.vp, c.fp, c.fn),
    posiblesDuplicados: {
      esperados: e.posiblesDuplicados.length,
      marcados: r.posiblesDuplicados.length,
      coinciden: contar(posObtenidos, posEsperados).vp,
    },
    faltantesAlIngresar: metrica(f.vp, f.fp, f.fn),
    pedidos: { esperados: e.pedidos.length, obtenidos: r.pedidos.length, diferencias },
    erroresLectura: {
      esperados: e.erroresLectura.length,
      obtenidos: errores.length,
      coinciden: contar(errObtenidos, errEsperados).vp,
    },
  };
}
