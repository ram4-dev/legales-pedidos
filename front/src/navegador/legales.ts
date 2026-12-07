import { pedir } from './api.ts';
import type { UsuarioPublico } from './api.ts';
import { conEspera, el, mostrarMensaje, reemplazar } from './dom.ts';
import { ESTADOS, FALTANTES, textoError, textoStatus } from './textos.ts';

interface Fila { readonly id: string; readonly tipo: string; readonly estado?: string; readonly responsable?: string | null; readonly falta?: readonly string[] }
interface Tablero { readonly incompletos: readonly Fila[]; readonly colas: Readonly<Record<string, readonly Fila[]>>; readonly mios: readonly Fila[] }
interface Version { readonly version: number; readonly bytes: number; readonly subidoPor: string; readonly en: string }
interface Adjunto { readonly nombre: string; readonly tipoMime: string; readonly bytes: number }
interface Detalle {
  readonly id: string; readonly estado?: string; readonly responsable?: string | null; readonly falta?: readonly string[];
  readonly contenido?: { readonly campos: Readonly<Record<string, string>>; readonly versiones: readonly Version[] };
  readonly adjuntos?: readonly Adjunto[];
}

const COLAS: readonly (readonly [string, string])[] = [['plantilla', 'Plantilla'], ['redaccion', 'Redacción'], ['revision_especializada', 'Revisión especializada']];
const EN_RUTA = ['en_plantilla', 'en_redaccion', 'en_revision_especializada'];
const CAMPOS: Readonly<Record<string, string>> = { contraparte: 'Contraparte', proposito: 'Propósito', objeto_servicio: 'Objeto del servicio', plazo: 'Plazo' };

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function base64De(bytes: Uint8Array): string {
  let binario = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binario);
}

export function vistaLegales(usuarios: readonly UsuarioPublico[], yo: UsuarioPublico): HTMLElement {
  const nombreDe = (id: string | null | undefined): string =>
    id === null || id === undefined ? 'Sin responsable' : (usuarios.find((u) => u.id === id)?.nombre ?? id);
  const tablero = el('div', {});
  const detalle = el('div', { 'data-testid': 'detalle' });
  const abrirId = el('input', { 'data-testid': 'legales-abrir-id', id: 'legales-abrir-id', type: 'text', placeholder: 'P-0001' });
  const abrir = el('button', { type: 'button', 'data-testid': 'legales-abrir' }, 'Abrir');

  function mensajeDeError(cuerpo: unknown, status: number): string {
    if (esObjeto(cuerpo) && typeof cuerpo['error'] === 'string') {
      const quien = typeof cuerpo['responsable'] === 'string' ? nombreDe(cuerpo['responsable']) : undefined;
      return textoError(cuerpo['error'], quien);
    }
    return textoStatus(status);
  }

  async function enviarAccion(tipo: string, id: string): Promise<void> {
    const r = await pedir('POST', '/api/legales/acciones', { requestId: crypto.randomUUID(), tipo, pedidoId: id });
    if (r.status === 200) mostrarMensaje('');
    else mostrarMensaje(mensajeDeError(r.cuerpo, r.status), true);
    await cargar();
  }

  async function subirArchivo(id: string, entrada: HTMLInputElement): Promise<void> {
    const archivo = entrada.files?.[0];
    if (archivo === undefined) { mostrarMensaje('Elegí un archivo', true); return; }
    const contenidoBase64 = base64De(new Uint8Array(await archivo.arrayBuffer()));
    const r = await pedir('POST', '/api/legales/versiones', { requestId: crypto.randomUUID(), pedidoId: id, contenidoBase64 });
    if (r.status === 200 && esObjeto(r.cuerpo)) mostrarMensaje(typeof r.cuerpo['version'] === 'number' ? `Versión ${r.cuerpo['version']}` : 'Sin cambio');
    else mostrarMensaje(mensajeDeError(r.cuerpo, r.status), true);
    entrada.value = '';
    await cargar();
  }

  function boton(texto: string, accion: string, alClic: () => Promise<void>): HTMLButtonElement {
    const b = el('button', { type: 'button', 'data-accion': accion }, texto);
    b.addEventListener('click', () => { void conEspera(b, alClic); });
    return b;
  }

  function fila(f: Fila, acciones: readonly HTMLElement[]): HTMLElement {
    const falta = f.falta === undefined || f.falta.length === 0 ? '' : `Falta: ${f.falta.map((x) => FALTANTES[x] ?? x).join(', ')}`;
    return el('li', { class: 'tarjeta', 'data-testid': `fila-${f.id}` },
      el('strong', {}, f.id), ` · ${f.tipo} · `,
      el('span', { class: `estado estado-${f.estado ?? ''}`, 'data-campo': 'estado' }, f.estado === undefined ? '' : (ESTADOS[f.estado] ?? f.estado)),
      f.responsable === undefined ? null : el('span', { 'data-campo': 'responsable' }, ` · ${nombreDe(f.responsable)}`),
      falta === '' ? null : el('span', { 'data-campo': 'falta' }, ` · ${falta}`),
      el('div', { class: 'acciones' }, boton('Ver', 'ver', () => abrirDetalle(f.id)), ...acciones));
  }

  function seccion(titulo: string, testid: string, vacio: string, filas: readonly HTMLElement[]): HTMLElement {
    return el('section', { class: 'seccion', 'data-testid': testid },
      el('h3', {}, titulo),
      filas.length === 0 ? el('p', { class: 'secundario', 'data-testid': `vacio-${vacio}` }, 'No hay pedidos') : el('ul', { class: 'lista-filas' }, ...filas));
  }

  function filaMia(f: Fila): HTMLElement {
    const acciones: HTMLElement[] = [];
    if (f.estado === 'en_plantilla') acciones.push(boton('Escalar', 'escalar', () => enviarAccion('escalar', f.id)));
    if (f.estado !== undefined && EN_RUTA.includes(f.estado)) {
      const archivo = el('input', { type: 'file', 'data-testid': `archivo-${f.id}`, 'aria-label': `Archivo para ${f.id}` });
      acciones.push(archivo, boton('Subir versión', 'subir', () => subirArchivo(f.id, archivo)), boton('Marcar listo', 'marcar_listo', () => enviarAccion('marcar_listo', f.id)));
    }
    if (f.estado === 'listo_para_entrega') acciones.push(boton('Completar', 'completar', () => enviarAccion('completar', f.id)));
    return fila(f, acciones);
  }

  async function cargar(): Promise<void> {
    const r = await pedir('GET', '/api/legales/tablero');
    if (r.status !== 200 || !esObjeto(r.cuerpo)) { mostrarMensaje(textoStatus(r.status), true); return; }
    const t = r.cuerpo as unknown as Tablero;
    reemplazar(tablero,
      seccion('Incompletos', 'legales-incompletos', 'incompletos', t.incompletos.map((f) => fila(f, []))),
      el('h3', {}, 'Colas'),
      ...COLAS.map(([ruta, titulo]) => seccion(titulo, `cola-${ruta}`, `cola-${ruta}`,
        (t.colas[ruta] ?? []).map((f) => fila(f, ruta === yo.tarea ? [boton('Tomar', 'tomar', () => enviarAccion('tomar', f.id))] : [])))),
      seccion('Tomados por mí', 'legales-mios', 'mios', t.mios.map(filaMia)));
  }

  // Dibuja lo que devuelve GET /pedidos/{id}: solo las secciones que traen contenido o adjuntos.
  async function abrirDetalle(id: string): Promise<void> {
    mostrarMensaje('');
    const r = await pedir('GET', `/pedidos/${encodeURIComponent(id)}`);
    if (r.status !== 200 || !esObjeto(r.cuerpo)) {
      reemplazar(detalle, el('p', {}, textoStatus(r.status)));
      if (r.status === 0) mostrarMensaje(textoStatus(0), true);
      return;
    }
    const d = r.cuerpo as unknown as Detalle;
    const partes: HTMLElement[] = [
      el('h3', {}, d.id),
      el('p', {}, 'Estado: ', el('span', { class: `estado estado-${d.estado ?? ''}`, 'data-campo': 'estado' }, d.estado === undefined ? '' : (ESTADOS[d.estado] ?? d.estado))),
      el('p', {}, 'Responsable: ', el('span', { 'data-campo': 'responsable' }, nombreDe(d.responsable))),
      el('p', {}, 'Falta: ', el('span', { 'data-campo': 'falta' }, d.falta === undefined || d.falta.length === 0 ? 'Nada' : d.falta.map((x) => FALTANTES[x] ?? x).join(', '))),
    ];
    if (d.contenido !== undefined) {
      const campos = Object.entries(d.contenido.campos);
      partes.push(
        el('div', { 'data-campo': 'contenido' }, el('h4', {}, 'Campos'),
          campos.length === 0 ? el('p', { 'data-testid': 'vacio-contenido' }, 'Sin campos') : el('ul', {}, ...campos.map(([k, v]) => el('li', {}, `${CAMPOS[k] ?? k}: ${v}`)))),
        el('div', { 'data-campo': 'versiones' }, el('h4', {}, 'Versiones'),
          d.contenido.versiones.length === 0 ? el('p', { 'data-testid': 'vacio-versiones' }, 'Sin versiones')
            : el('ul', {}, ...d.contenido.versiones.map((v) => el('li', {}, `Versión ${v.version} · ${v.bytes} bytes · ${nombreDe(v.subidoPor)} · ${v.en}`)))));
    }
    if (d.adjuntos !== undefined) {
      partes.push(el('div', { 'data-campo': 'adjuntos' }, el('h4', {}, 'Adjuntos'),
        d.adjuntos.length === 0 ? el('p', { 'data-testid': 'vacio-adjuntos' }, 'Sin adjuntos')
          : el('ul', {}, ...d.adjuntos.map((a) => el('li', {}, `${a.nombre} · ${a.tipoMime} · ${a.bytes} bytes`)))));
    }
    reemplazar(detalle, ...partes);
  }

  abrir.addEventListener('click', () => { void conEspera(abrir, () => abrirDetalle(abrirId.value.trim())); });

  void cargar();
  return el('section', { class: 'vista', 'data-testid': 'vista-legales' },
    el('h2', {}, 'Legales'), tablero,
    el('h3', {}, 'Abrir por ID'),
    el('div', { class: 'campo' }, el('label', { for: 'legales-abrir-id' }, 'ID del pedido'), abrirId),
    abrir, detalle);
}
