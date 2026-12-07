import type { ConsultasAsociacion, MensajeEntrante, Parecido, Pedido, TipoPedido } from '../../src/intake/tipos.ts';
import { jaccard } from '../../src/intake/similitud.ts';
import { palabras, textoDe } from '../../src/intake/normalizar.ts';

let contador = 0;

export function mensaje(parcial: Partial<MensajeEntrante> = {}): MensajeEntrante {
  contador += 1;
  const definidas = Object.fromEntries(Object.entries(parcial).filter(([, v]) => v !== undefined));
  return {
    canal: 'correo',
    idOrigen: `msg-${contador}@empresa.test`,
    hiloOrigen: [],
    remitente: 'laura.gomez@empresa.test',
    recibidoEn: '2026-11-16T13:00:00.000Z',
    cuerpo: '',
    adjuntos: [],
    ...definidas,
  };
}

// Arma un .eml con CRLF: cabeceras, línea en blanco y cuerpo.
export function eml(cabeceras: string[], cuerpo: string): string {
  return [...cabeceras, '', cuerpo, ''].join('\r\n');
}

// Un pedido armado a mano para probar las reglas de asociación sin base.
export interface VistaPedido {
  id: string; tipo: TipoPedido; solicitantes: readonly string[]; contraparte?: string;
  mensajes: readonly MensajeEntrante[]; hashes: ReadonlySet<string>;
}

function pedidoDe(v: VistaPedido): Pedido {
  return {
    id: v.id, tipo: v.tipo, solicitantes: [...v.solicitantes], estado: 'recibido',
    campos: v.contraparte === undefined ? {} : { contraparte: v.contraparte }, faltantes: [],
    mensajes: v.mensajes.map((m) => m.idOrigen),
    adjuntos: [...v.hashes].map((sha256) => ({ nombre: 'a.pdf', tipoMime: 'application/pdf', sha256, bytes: 1 })),
  };
}

// Mayor Jaccard contra los mensajes del pedido y si comparte adjunto: lo mismo que calcula la base por SQL.
export function parecidoDe(c: { palabras: ReadonlySet<string>; hashes: ReadonlySet<string> }, v: VistaPedido): Parecido {
  let j = 0;
  for (const x of v.mensajes) j = Math.max(j, jaccard(c.palabras, palabras(textoDe(x))));
  return { pedidoId: v.id, jaccard: j, adjunto: [...c.hashes].some((h) => v.hashes.has(h)) };
}

// Las consultas de asociar respondidas desde una lista de pedidos en orden de creación.
export function enMemoria(vistas: readonly VistaPedido[]): ConsultasAsociacion {
  return {
    pedidoDeHilo: (ids) => vistas.find((v) => v.mensajes.some((x) => ids.includes(x.idOrigen)))?.id,
    pedido: (id) => {
      const v = vistas.find((x) => x.id === id);
      return v === undefined ? undefined : pedidoDe(v);
    },
    parecidos: (ps, hashes) => vistas.map((v) => parecidoDe({ palabras: ps, hashes }, v)).filter((x) => x.jaccard > 0 || x.adjunto),
  };
}
