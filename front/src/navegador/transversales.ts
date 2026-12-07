import { pedir } from './api.ts';
import type { UsuarioPublico } from './api.ts';
import { conEspera, el, mostrarMensaje, reemplazar } from './dom.ts';
import { ESTADOS, FALTANTES, textoStatus } from './textos.ts';

const MOTIVOS: Readonly<Record<string, string>> = { faltan_datos: 'Faltan datos', tomado: 'Tomado', completado: 'Completado' };
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texto = (v: unknown): string => (typeof v === 'string' ? v : '');

// Lo que dice el servidor: la pantalla no filtra avisos ni decide quién ve la bandeja completa.
export function vistaAvisos(): HTMLElement {
  const lista = el('div', { 'data-testid': 'avisos' });
  void (async (): Promise<void> => {
    const r = await pedir('GET', '/api/notificaciones');
    if (r.status !== 200 || !Array.isArray(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
    const avisos = (r.cuerpo as unknown[]).filter(esObjeto);
    reemplazar(lista, avisos.length === 0
      ? el('p', { 'data-testid': 'avisos-vacio' }, 'Sin avisos')
      : el('div', {}, ...avisos.map((n) => {
        const faltan = Array.isArray(n['faltan']) ? (n['faltan'] as string[]).map((f) => FALTANTES[f] ?? f).join(', ') : '';
        return el('article', { class: 'tarjeta', 'data-testid': 'aviso' },
          el('strong', { 'data-campo': 'motivo' }, MOTIVOS[texto(n['motivo'])] ?? texto(n['motivo'])),
          ' · ', el('span', { 'data-campo': 'pedido' }, texto(n['pedidoId'])),
          ' · ', el('span', { class: `estado estado-${texto(n['estado'])}`, 'data-campo': 'estado' }, ESTADOS[texto(n['estado'])] ?? texto(n['estado'])),
          faltan === '' ? null : el('span', {}, ' · Falta: ', el('span', { 'data-campo': 'faltan' }, faltan)),
          typeof n['para'] === 'string' ? el('span', {}, ' · Para: ', el('span', { 'data-campo': 'para' }, n['para'])) : null);
      })));
  })();
  return el('section', { class: 'vista', 'data-testid': 'vista-avisos' }, el('h2', {}, 'Avisos'), lista);
}

export function vistaAuditoria(usuarios: readonly UsuarioPublico[]): HTMLElement {
  const filtro = el('input', { 'data-testid': 'auditoria-filtro', id: 'auditoria-filtro', type: 'text', placeholder: 'P-0001' });
  const aplicar = el('button', { type: 'button', 'data-testid': 'auditoria-aplicar' }, 'Filtrar');
  const lista = el('div', { 'data-testid': 'auditoria' });
  const quienDe = (q: unknown): string => {
    if (!esObjeto(q)) return '';
    if (q['clase'] === 'usuario') return usuarios.find((u) => u.id === q['id'])?.nombre ?? texto(q['id']);
    if (q['clase'] === 'modulo') return texto(q['modulo']);
    return 'Sin identificar';
  };

  async function cargar(): Promise<void> {
    mostrarMensaje('');
    const id = filtro.value.trim();
    const r = await pedir('GET', id === '' ? '/api/auditoria' : `/api/auditoria?pedidoId=${encodeURIComponent(id)}`);
    if (r.status !== 200 || !Array.isArray(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
    const entradas = (r.cuerpo as unknown[]).filter(esObjeto);
    reemplazar(lista, entradas.length === 0
      ? el('p', { class: 'secundario' }, 'No hay entradas')
      : el('div', {}, ...entradas.map((e) => el('article', { class: 'tarjeta', 'data-testid': 'entrada' },
        el('span', { 'data-campo': 'origen' }, texto(e['origen'])), ' · ',
        el('strong', { 'data-campo': 'accion' }, texto(e['accion'])), ' · ',
        el('span', { 'data-campo': 'quien' }, quienDe(e['quien'])), ' · ',
        el('span', { 'data-campo': 'pedido' }, texto(e['pedidoId'])), ' · ',
        el('span', { 'data-campo': 'en' }, texto(e['en']))))));
  }

  aplicar.addEventListener('click', () => { void conEspera(aplicar, cargar); });
  void cargar();
  return el('section', { class: 'vista', 'data-testid': 'vista-auditoria' },
    el('h2', {}, 'Auditoría'),
    el('div', { class: 'campo' }, el('label', { for: 'auditoria-filtro' }, 'Filtrar por ID de pedido'), filtro),
    aplicar, lista);
}

const proporcion = (p: unknown): string => {
  if (!esObjeto(p)) return '';
  return `${String(p['numerador'])} de ${String(p['denominador'])}${typeof p['porcentaje'] === 'number' ? ` (${Math.round(p['porcentaje'])} %)` : ''}`;
};
const minutos = (ms: unknown): string => (typeof ms === 'number' ? `${Math.round(ms / 60000)} min` : 'sin datos');
const resumen = (r: unknown): string => (esObjeto(r) ? `${String(r['n'])} pedidos · mediana ${minutos(r['medianaMs'])} · p90 ${minutos(r['p90Ms'])}` : '');

export function vistaMetricas(usuarios: readonly UsuarioPublico[]): HTMLElement {
  const cuerpo = el('tbody', {});
  void (async (): Promise<void> => {
    const r = await pedir('GET', '/api/metricas');
    if (r.status !== 200 || !esObjeto(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
    const m = r.cuerpo;
    const filas: [string, string][] = [];
    const porPersona = Array.isArray(m['completadosPorPersonaSemana']) ? (m['completadosPorPersonaSemana'] as unknown[]).filter(esObjeto) : [];
    filas.push(['completadosPorPersonaSemana', porPersona.length === 0 ? 'Sin datos'
      : porPersona.map((x) => `${usuarios.find((u) => u.id === x['usuario'])?.nombre ?? texto(x['usuario'])} · ${texto(x['semana'])}: ${String(x['completados'])}`).join('; ')]);
    for (const clave of ['cicloPorRuta', 'colaPorRuta']) {
      const porRuta = esObjeto(m[clave]) ? m[clave] : {};
      filas.push([clave, Object.entries(porRuta).map(([ruta, x]) => `${ruta}: ${resumen(x)}`).join('; ')]);
    }
    for (const clave of ['resueltosPorPlantilla', 'incompletosAlIngresar', 'escalamientos', 'accesosDenegados']) filas.push([clave, proporcion(m[clave])]);
    filas.push(['duplicadosDetectados', String(m['duplicadosDetectados'])]);
    reemplazar(cuerpo, ...filas.map(([nombre, valor]) => el('tr', { 'data-indicador': nombre }, el('th', { scope: 'row' }, nombre), el('td', {}, valor))));
  })();
  return el('section', { class: 'vista', 'data-testid': 'vista-metricas' },
    el('h2', {}, 'Métricas'),
    el('table', { 'data-testid': 'metricas' }, el('thead', {}, el('tr', {}, el('th', {}, 'Indicador'), el('th', {}, 'Valor'))), cuerpo));
}
