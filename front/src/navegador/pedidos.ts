import { pedir } from './api.ts';
import type { UsuarioPublico } from './api.ts';
import { conEspera, el, mostrarMensaje, reemplazar } from './dom.ts';
import { ESTADOS, FALTANTES, textoStatus } from './textos.ts';

interface Estado { readonly id: string; readonly estado?: string; readonly responsable?: string | null; readonly falta?: readonly string[] }

function tarjeta(e: Estado, usuarios: readonly UsuarioPublico[], testid?: string): HTMLElement {
  const nombre = e.responsable === undefined || e.responsable === null
    ? 'Sin responsable'
    : (usuarios.find((u) => u.id === e.responsable)?.nombre ?? e.responsable);
  const falta = e.falta === undefined || e.falta.length === 0 ? 'Nada' : e.falta.map((f) => FALTANTES[f] ?? f).join(', ');
  const estado = e.estado === undefined ? '' : (ESTADOS[e.estado] ?? e.estado);
  return el('article', { class: 'tarjeta', ...(testid === undefined ? {} : { 'data-testid': testid }) },
    el('h3', {}, e.id),
    el('p', {}, 'Estado: ', el('span', { class: `estado estado-${e.estado ?? ''}`, 'data-campo': 'estado' }, estado)),
    el('p', {}, 'Responsable: ', el('span', { 'data-campo': 'responsable' }, nombre)),
    el('p', {}, 'Falta: ', el('span', { 'data-campo': 'falta' }, falta)));
}

// Cada pedido se pide por GET /pedidos/{id}/estado: la pantalla muestra lo que el servidor deja ver.
async function leerEstado(id: string): Promise<{ status: number; estado?: Estado }> {
  const r = await pedir('GET', `/pedidos/${encodeURIComponent(id)}/estado`);
  return r.status === 200 && typeof r.cuerpo === 'object' && r.cuerpo !== null ? { status: 200, estado: r.cuerpo as Estado } : { status: r.status };
}

export function vistaMisPedidos(usuarios: readonly UsuarioPublico[]): HTMLElement {
  const lista = el('div', { 'data-testid': 'mis-pedidos' });
  const buscar = el('input', { 'data-testid': 'buscar-id', id: 'buscar-id', type: 'text', placeholder: 'P-0001' });
  const enviar = el('button', { type: 'button', 'data-testid': 'buscar-enviar' }, 'Buscar');
  const resultado = el('div', { 'data-testid': 'buscar-resultado' });

  async function cargar(): Promise<void> {
    const r = await pedir('GET', '/api/mis-pedidos');
    if (r.status !== 200 || !Array.isArray(r.cuerpo)) {
      mostrarMensaje(textoStatus(r.status), true);
      return;
    }
    const tarjetas: HTMLElement[] = [];
    for (const id of r.cuerpo as string[]) {
      const e = await leerEstado(id);
      if (e.estado !== undefined) tarjetas.push(tarjeta(e.estado, usuarios, `pedido-${id}`));
    }
    reemplazar(lista, tarjetas.length === 0
      ? el('p', { 'data-testid': 'mis-pedidos-vacio' }, 'Todavía no tenés pedidos')
      : el('div', {}, ...tarjetas));
  }

  enviar.addEventListener('click', () => {
    void conEspera(enviar, async () => {
      mostrarMensaje('');
      const id = buscar.value.trim();
      const e = await leerEstado(id);
      if (e.estado !== undefined) reemplazar(resultado, tarjeta(e.estado, usuarios));
      else {
        reemplazar(resultado, el('p', {}, textoStatus(e.status)));
        if (e.status === 0) mostrarMensaje(textoStatus(0), true);
      }
    });
  });

  void cargar();
  return el('section', { class: 'vista', 'data-testid': 'vista-mis-pedidos' },
    el('h2', {}, 'Mis pedidos'), lista,
    el('h3', {}, 'Buscar por ID'),
    el('div', { class: 'campo' }, el('label', { for: 'buscar-id' }, 'ID del pedido'), buscar),
    enviar, resultado);
}
