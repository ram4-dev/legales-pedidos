import type { Origen, Ruta, UsuarioId } from '../contrato/index.ts';
import { claveDeHecho, leerNuevos, unaALaVez } from '../lectura/index.ts';
import type { Cursores, Fuentes, ResultadoSync } from '../lectura/index.ts';

export interface Resumen { readonly n: number; readonly medianaMs: number | null; readonly p90Ms: number | null }
export interface Proporcion { readonly numerador: number; readonly denominador: number; readonly porcentaje: number | null }
export interface Indicadores {
  readonly completadosPorPersonaSemana: readonly { readonly usuario: UsuarioId; readonly semana: string; readonly completados: number }[];
  readonly cicloPorRuta: Readonly<Record<Ruta, Resumen>>;
  readonly colaPorRuta: Readonly<Record<Ruta, Resumen>>;
  readonly resueltosPorPlantilla: Proporcion;
  readonly incompletosAlIngresar: Proporcion;
  readonly duplicadosDetectados: number;
  readonly escalamientos: Proporcion;
  readonly accesosDenegados: Proporcion;
}
export interface Metricas { sincronizar(): Promise<ResultadoSync>; calcular(): Indicadores }

// Lo que los hechos de hoy no permiten calcular. Los nombres son los que lista metricas/README.md.
export const PENDIENTES: readonly { readonly indicador: string; readonly motivo: string }[] = Object.freeze([
  { indicador: 'consultas_en_que_quedo', motivo: 'No hay un hecho de consulta: acceso_permitido no distingue por qué se leyó el estado' },
  { indicador: 'pedidos_fuera_de_legales', motivo: 'Solo se ven pedidos que entraron por correo o chat; lo que llega por otro lado no genera hechos' },
  { indicador: 'trabajo_duplicado_real', motivo: 'Nadie registra que dos personas trabajaron lo mismo; los duplicados detectados sí se calculan' },
  { indicador: 'retrabajo', motivo: 'version_subida no tiene número y no existe un hecho de versión devuelta' },
  { indicador: 'revision_por_muestreo', motivo: 'No existe como hecho ni como proceso' },
  { indicador: 'desvios_de_plantillas', motivo: 'No existe como hecho ni como proceso' },
  { indicador: 'incidentes_de_acceso_indebido', motivo: 'acceso_denegado es el control funcionando, no un incidente; ningún hecho califica incidentes' },
  { indicador: 'accesos_denegados_correctamente', motivo: 'Es un resultado de los tests de la API de permisos (#22), no un hecho de ejecución' },
  { indicador: 'linea_de_base', motivo: 'Es un dato externo del circuito actual, no un cálculo sobre los hechos' },
].map((p) => Object.freeze(p)));

export function resumir(valores: readonly number[]): Resumen {
  const n = valores.length;
  if (n === 0) return { n: 0, medianaMs: null, p90Ms: null };
  const ordenados = [...valores].sort((a, b) => a - b);
  const medio = Math.floor(n / 2);
  const mediana = n % 2 === 1 ? (ordenados[medio] ?? 0) : ((ordenados[medio - 1] ?? 0) + (ordenados[medio] ?? 0)) / 2;
  return { n, medianaMs: mediana, p90Ms: ordenados[Math.ceil(0.9 * n) - 1] ?? null };
}

// Lunes UTC de la fecha, como YYYY-MM-DD.
function semanaDe(ms: number): string {
  const d = new Date(ms);   // con argumento: no lee el reloj
  const atras = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - atras)).toISOString().slice(0, 10);
}

interface Acum {
  ingresadoEn: number | null;
  ruta: Ruta | null;
  pasoPorPlantilla: boolean;
  escalado: boolean;
  entradaColaEn: number | null;
  completadoEn: number | null;
}

function proporcion(numerador: number, denominador: number): Proporcion {
  return { numerador, denominador, porcentaje: denominador === 0 ? null : numerador * 100 / denominador };
}

function porTexto(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function crearMetricas(fuentes: Fuentes<Origen>): Metricas {
  let cursores: Cursores<Origen> = { intake: null, gestor: null, permisos: null };
  const vistas = new Set<string>();
  const pedidos = new Map<string, Acum>();
  const creados = new Set<string>();
  const incompletos = new Set<string>();
  let duplicados = 0;
  const colas: Record<Ruta, number[]> = { plantilla: [], redaccion: [], revision_especializada: [] };
  const completadosPor = new Map<string, Map<string, number>>();   // usuario → semana → cantidad
  let permitidos = 0;
  let denegados = 0;

  function acum(pedidoId: string): Acum {
    let a = pedidos.get(pedidoId);
    if (a === undefined) {
      a = { ingresadoEn: null, ruta: null, pasoPorPlantilla: false, escalado: false, entradaColaEn: null, completadoEn: null };
      pedidos.set(pedidoId, a);
    }
    return a;
  }

  const sincronizar = unaALaVez(async (): Promise<ResultadoSync> => {
    const l = await leerNuevos(fuentes, ['intake', 'gestor', 'permisos'], cursores);
    if (l.clase !== 'ok') return l;
    let nuevos = 0;

    for (const h of l.hechos.intake) {
      const clave = claveDeHecho(h);
      if (vistas.has(clave)) continue;
      vistas.add(clave);
      nuevos += 1;
      if (h.accion === 'pedido_creado') creados.add(h.pedidoId);
      else if (h.accion === 'pedido_incompleto') incompletos.add(h.pedidoId);
      else if (h.accion === 'posible_duplicado') duplicados += 1;
    }

    for (const h of l.hechos.gestor) {
      const clave = claveDeHecho(h);
      if (vistas.has(clave)) continue;
      vistas.add(clave);
      nuevos += 1;
      const ms = Date.parse(h.en);
      const a = acum(h.pedidoId);
      switch (h.accion) {
        case 'ingresado':
          if (a.ingresadoEn === null) a.ingresadoEn = ms;
          break;
        case 'ruta_asignada':
          a.ruta = h.ruta;
          if (h.ruta === 'plantilla') a.pasoPorPlantilla = true;
          a.entradaColaEn = ms;
          break;
        case 'escalado':
          a.escalado = true;
          a.ruta = 'revision_especializada';
          a.entradaColaEn = ms;
          break;
        case 'tomado':
          if (a.entradaColaEn !== null && a.ruta !== null) {
            colas[a.ruta].push(ms - a.entradaColaEn);
            a.entradaColaEn = null;
          }
          break;
        case 'completado':
          if (a.completadoEn === null) {
            a.completadoEn = ms;
            if (h.actor.clase === 'usuario') {
              const semanas = completadosPor.get(h.actor.id) ?? new Map<string, number>();
              const semana = semanaDe(ms);
              semanas.set(semana, (semanas.get(semana) ?? 0) + 1);
              completadosPor.set(h.actor.id, semanas);
            }
          }
          break;
        case 'datos_pedidos':
        case 'version_subida':
        case 'listo':
          break;
      }
    }

    for (const h of l.hechos.permisos) {
      const clave = claveDeHecho(h);
      if (vistas.has(clave)) continue;
      vistas.add(clave);
      nuevos += 1;
      if (h.accion === 'acceso_permitido') permitidos += 1;
      else if (h.accion === 'acceso_denegado') denegados += 1;
    }

    cursores = l.cursores;
    return { clase: 'ok', nuevos };
  });

  function calcular(): Indicadores {
    const ciclos: Record<Ruta, number[]> = { plantilla: [], redaccion: [], revision_especializada: [] };
    let completadosConRuta = 0;
    let resueltosEnPlantilla = 0;
    let escaladosN = 0;
    let conPlantillaN = 0;
    for (const a of pedidos.values()) {
      if (a.completadoEn !== null && a.ruta !== null) {
        completadosConRuta += 1;
        if (a.ruta === 'plantilla') resueltosEnPlantilla += 1;
        if (a.ingresadoEn !== null) ciclos[a.ruta].push(a.completadoEn - a.ingresadoEn);
      }
      if (a.escalado) escaladosN += 1;
      if (a.pasoPorPlantilla || a.escalado) conPlantillaN += 1;
    }
    let incompletosAlCrear = 0;
    for (const p of incompletos) if (creados.has(p)) incompletosAlCrear += 1;
    const filas: { usuario: UsuarioId; semana: string; completados: number }[] = [];
    for (const [usuario, semanas] of completadosPor) {
      for (const [semana, completados] of semanas) filas.push({ usuario, semana, completados });
    }
    filas.sort((a, b) => porTexto(a.semana, b.semana) || porTexto(a.usuario, b.usuario));
    return {
      completadosPorPersonaSemana: filas,
      cicloPorRuta: {
        plantilla: resumir(ciclos.plantilla), redaccion: resumir(ciclos.redaccion), revision_especializada: resumir(ciclos.revision_especializada),
      },
      colaPorRuta: {
        plantilla: resumir(colas.plantilla), redaccion: resumir(colas.redaccion), revision_especializada: resumir(colas.revision_especializada),
      },
      resueltosPorPlantilla: proporcion(resueltosEnPlantilla, completadosConRuta),
      incompletosAlIngresar: proporcion(incompletosAlCrear, creados.size),
      duplicadosDetectados: duplicados,
      escalamientos: proporcion(escaladosN, conPlantillaN),
      accesosDenegados: proporcion(denegados, permitidos + denegados),
    };
  }

  return Object.freeze({ sincronizar, calcular });
}
