import type { CampoExtraible, Campos } from './tipos.ts';
import { normalizarTexto } from './normalizar.ts';

export const ETIQUETAS: Readonly<Record<CampoExtraible, readonly string[]>> = {
  contraparte: ['contraparte', 'empresa', 'razon social', 'proveedor', 'cliente'],
  proposito: ['proposito', 'motivo', 'objetivo', 'para que'],
  objeto_servicio: ['objeto', 'servicio', 'objeto del servicio'],
  plazo: ['plazo', 'duracion', 'vigencia'],
};

const CAMPOS: readonly CampoExtraible[] = ['contraparte', 'proposito', 'objeto_servicio', 'plazo'];
const MAX_VALOR_ETIQUETA = 200;
const MIN_VALOR_PATRON = 8;

const PATRONES: Readonly<Record<Exclude<CampoExtraible, 'contraparte'>, RegExp>> = {
  proposito: /\bpara\s+([^.\n?!]{8,160})/iu,
  objeto_servicio: /\b(?:servicio|suministro)\s+de\s+([^.,\n]{3,120})/iu,
  plazo: /\b(\d{1,3}\s*(?:d[ií]as|semanas|meses|años))\b/iu,
};

const TOKEN = /(?<![\p{L}\d])[A-ZÁÉÍÓÚÑ][\p{L}\d&.-]*/gu;
const CON_MAYUSCULA = /\bcon[ \t]+(?=[A-ZÁÉÍÓÚÑ])/gu;
const SEPARADOR = /^[ \t]+$/;
const SUFIJOS: ReadonlySet<string> = new Set(['S.A.S.', 'S.R.L.', 'S.A.']);

interface Token { texto: string; inicio: number; fin: number }

function porEtiqueta(texto: string): Campos {
  const resultado: Campos = {};
  for (const linea of texto.split(/\r?\n/)) {
    const corte = linea.indexOf(':');
    if (corte < 0) continue;
    const etiqueta = normalizarTexto(linea.slice(0, corte));
    const valor = linea.slice(corte + 1).trim().slice(0, MAX_VALOR_ETIQUETA);
    if (valor === '') continue;
    for (const campo of CAMPOS) {
      if (resultado[campo] === undefined && ETIQUETAS[campo].includes(etiqueta)) {
        resultado[campo] = valor;
      }
    }
  }
  return resultado;
}

function sinPuntosFinales(valor: string): string {
  let fin = valor.length;
  while (fin > 0 && valor[fin - 1] === '.') fin -= 1;
  return valor.slice(0, fin);
}

// Corridas de tokens con mayúscula inicial separados solo por espacio o tab.
function corridas(texto: string): Token[][] {
  const resultado: Token[][] = [];
  let actual: Token[] = [];
  let anterior: Token | undefined;
  for (const m of texto.matchAll(TOKEN)) {
    const token: Token = { texto: m[0], inicio: m.index, fin: m.index + m[0].length };
    const continua = anterior !== undefined
      && SEPARADOR.test(texto.slice(anterior.fin, token.inicio))
      && !(anterior.texto.endsWith('.') && !SUFIJOS.has(anterior.texto));
    if (!continua && actual.length > 0) {
      resultado.push(actual);
      actual = [];
    }
    actual.push(token);
    anterior = token;
  }
  if (actual.length > 0) resultado.push(actual);
  return resultado;
}

function contraparteDePatron(texto: string): string | undefined {
  const lista = corridas(texto);
  for (const corrida of lista) {
    const sufijo = corrida.findIndex((t, i) => i > 0 && SUFIJOS.has(t.texto));
    const primero = corrida[0];
    const ultimo = corrida[sufijo];
    if (sufijo > 0 && primero !== undefined && ultimo !== undefined) {
      return texto.slice(primero.inicio, ultimo.fin);
    }
  }
  const inicios = new Map<number, Token[]>();
  for (const corrida of lista) {
    const primero = corrida[0];
    if (primero !== undefined) inicios.set(primero.inicio, corrida);
  }
  for (const m of texto.matchAll(CON_MAYUSCULA)) {
    const corrida = inicios.get(m.index + m[0].length);
    const primero = corrida?.[0];
    const ultimo = corrida?.[corrida.length - 1];
    if (primero !== undefined && ultimo !== undefined) {
      const valor = sinPuntosFinales(texto.slice(primero.inicio, ultimo.fin));
      if (valor !== '') return valor;
    }
  }
  return undefined;
}

export function extraerCampos(texto: string): Campos {
  const etiquetados = porEtiqueta(texto);
  const resultado: Campos = {};
  for (const campo of CAMPOS) {
    let valor = etiquetados[campo];
    if (valor === undefined) {
      if (campo === 'contraparte') {
        valor = contraparteDePatron(texto)?.slice(0, MAX_VALOR_ETIQUETA);
      } else {
        valor = PATRONES[campo].exec(texto)?.[1]?.trim();
        if (campo === 'proposito' && valor !== undefined && valor.length < MIN_VALOR_PATRON) valor = undefined;
      }
    }
    if (valor !== undefined && valor !== '') resultado[campo] = valor;
  }
  return resultado;
}
