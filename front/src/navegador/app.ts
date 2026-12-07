import { fijarIdentidad, pedir } from './api.ts';
import type { UsuarioPublico } from './api.ts';
import { el, mostrarMensaje, reemplazar } from './dom.ts';
import { vistaLegales } from './legales.ts';
import { vistaMisPedidos } from './pedidos.ts';
import { vistaSimulador } from './simulador.ts';
import { vistaAuditoria, vistaAvisos, vistaMetricas } from './transversales.ts';
import { ROLES, SIN_CONEXION, VISTAS } from './textos.ts';

interface Estado { usuario: string | null; usuarios: readonly UsuarioPublico[]; vista: string | null }
export const estado: Estado = { usuario: null, usuarios: [], vista: null };

// Comodidad (D18): las pestañas dependen del rol, pero el servidor decide cada pedido.
function vistasDe(rol: string): readonly string[] {
  const comunes = ['simulador', 'mis-pedidos', 'avisos'];
  if (rol === 'legales') return ['simulador', 'mis-pedidos', 'legales', 'avisos'];
  if (rol === 'admin') return [...comunes, 'auditoria', 'metricas'];
  return comunes;
}

const etiquetaDe = (u: UsuarioPublico): string =>
  `${u.nombre} — ${ROLES[u.rol] ?? u.rol}${u.tarea === undefined ? '' : ` (${u.tarea})`}`;

function selector(): HTMLElement {
  const select = el('select', { 'data-testid': 'identidad', id: 'identidad' },
    el('option', { value: '' }, 'Elegí una identidad'),
    ...estado.usuarios.map((u) => el('option', { value: u.id }, etiquetaDe(u))));
  select.value = estado.usuario ?? '';
  select.addEventListener('change', () => {
    estado.usuario = select.value === '' ? null : select.value;
    fijarIdentidad(estado.usuario);
    const u = estado.usuarios.find((x) => x.id === estado.usuario);
    estado.vista = u === undefined ? null : (vistasDe(u.rol)[0] ?? null);
    mostrarMensaje('');
    dibujar();
  });
  return el('div', { class: 'selector' }, el('label', { for: 'identidad' }, 'Quién sos'), select);
}

function navegacion(u: UsuarioPublico): HTMLElement {
  const botones = vistasDe(u.rol).map((v) => {
    const b = el('button', { type: 'button', 'data-testid': `nav-${v}`, 'aria-pressed': String(estado.vista === v) }, VISTAS[v] ?? v);
    b.addEventListener('click', () => { estado.vista = v; mostrarMensaje(''); dibujar(); });
    return b;
  });
  return el('nav', { class: 'navegacion', 'aria-label': 'Secciones' }, ...botones);
}

function contenidoDe(vista: string, u: UsuarioPublico): HTMLElement {
  if (vista === 'avisos') return vistaAvisos();
  if (vista === 'auditoria') return vistaAuditoria(estado.usuarios);
  if (vista === 'metricas') return vistaMetricas(estado.usuarios);
  if (vista === 'legales') return vistaLegales(estado.usuarios, u);
  if (vista === 'simulador') return vistaSimulador();
  if (vista === 'mis-pedidos') return vistaMisPedidos(estado.usuarios);
  return el('section', { class: 'vista', 'data-testid': `vista-${vista}` },
    el('h2', {}, VISTAS[vista] ?? vista),
    el('p', { class: 'secundario' }, 'Esta pantalla todavía no está disponible.'));
}

export function dibujar(): void {
  const raiz = document.querySelector('#raiz');
  if (raiz === null) return;
  const u = estado.usuarios.find((x) => x.id === estado.usuario);
  const lateral = el('aside', { class: 'lateral' }, selector(), u === undefined ? null : navegacion(u));
  const principal = el('main', { class: 'principal' },
    u === undefined || estado.vista === null
      ? el('p', { class: 'secundario', 'data-testid': 'sin-identidad' }, 'Elegí una identidad para empezar.')
      : contenidoDe(estado.vista, u));
  reemplazar(raiz, lateral, principal);
}

async function iniciar(): Promise<void> {
  const r = await pedir('GET', '/api/usuarios');
  if (r.status === 0) mostrarMensaje(SIN_CONEXION, true);
  else if (Array.isArray(r.cuerpo)) estado.usuarios = r.cuerpo as UsuarioPublico[];
  dibujar();
}

void iniciar();
