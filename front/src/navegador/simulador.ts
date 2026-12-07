import { pedir } from './api.ts';
import { conEspera, el, mostrarMensaje, reemplazar } from './dom.ts';
import { CANALES, textoError, textoStatus } from './textos.ts';

interface Enviado { readonly mensaje: string; readonly canal: string; readonly pedidoId: string; readonly en: string }
const esLista = (v: unknown): v is Record<string, unknown>[] => Array.isArray(v);

function fila(e: Enviado): HTMLElement {
  return el('li', { 'data-testid': 'enviado' }, `${e.mensaje} · ${CANALES[e.canal] ?? e.canal} · ${e.pedidoId} · ${e.en}`);
}

// Formulario del simulador a mano: canal, asunto (correo), cuerpo y «Responder a» solo con mensajes propios.
export function vistaSimulador(): HTMLElement {
  const canal = el('select', { 'data-testid': 'sim-canal', id: 'sim-canal' },
    el('option', { value: 'chat' }, 'Chat'), el('option', { value: 'correo' }, 'Correo'));
  const asunto = el('input', { 'data-testid': 'sim-asunto', id: 'sim-asunto', type: 'text', maxlength: '200' });
  const cuerpo = el('textarea', { 'data-testid': 'sim-cuerpo', id: 'sim-cuerpo' });
  const responde = el('select', { 'data-testid': 'sim-responde-a', id: 'sim-responde-a' }, el('option', { value: '' }, 'Mensaje nuevo'));
  const enviar = el('button', { type: 'button', 'data-testid': 'sim-enviar' }, 'Enviar');
  const resultado = el('p', { 'data-testid': 'sim-resultado' });
  const lista = el('ul', { 'data-testid': 'sim-enviados', class: 'lista' });
  const campoAsunto = el('div', { class: 'campo' }, el('label', { for: 'sim-asunto' }, 'Asunto (solo correo)'), asunto);

  const alternarAsunto = (): void => { campoAsunto.hidden = canal.value !== 'correo'; };
  canal.addEventListener('change', alternarAsunto);
  alternarAsunto();

  async function cargarEnviados(): Promise<void> {
    const r = await pedir('GET', '/api/simulador/enviados');
    if (r.status !== 200 || !esLista(r.cuerpo)) {
      mostrarMensaje(textoStatus(r.status), true);
      return;
    }
    const enviados = r.cuerpo as unknown as Enviado[];
    reemplazar(lista, ...enviados.map(fila));
    const elegido = responde.value;
    reemplazar(responde, el('option', { value: '' }, 'Mensaje nuevo'),
      ...enviados.map((e) => el('option', { value: e.mensaje }, `${e.mensaje} · ${e.pedidoId}`)));
    responde.value = enviados.some((e) => e.mensaje === elegido) ? elegido : '';
  }

  enviar.addEventListener('click', () => {
    void conEspera(enviar, async () => {
      mostrarMensaje('');
      const cuerpoPedido: Record<string, string> = { canal: canal.value, cuerpo: cuerpo.value };
      if (canal.value === 'correo' && asunto.value !== '') cuerpoPedido['asunto'] = asunto.value;
      if (responde.value !== '') cuerpoPedido['respondeA'] = responde.value;
      const r = await pedir('POST', '/api/simulador/mensajes', cuerpoPedido);
      if (r.status === 200 && typeof r.cuerpo === 'object' && r.cuerpo !== null) {
        const { pedidoId, mensaje } = r.cuerpo as { pedidoId: string; mensaje: string };
        resultado.textContent = `Pedido ${pedidoId} (mensaje ${mensaje})`;
        cuerpo.value = '';
        await cargarEnviados();
        return;
      }
      const clave = typeof r.cuerpo === 'object' && r.cuerpo !== null ? (r.cuerpo as { error?: unknown }).error : undefined;
      resultado.textContent = '';
      mostrarMensaje(r.status === 400 && typeof clave === 'string' ? textoError(clave) : textoStatus(r.status), true);
    });
  });

  void cargarEnviados();
  return el('section', { class: 'vista', 'data-testid': 'vista-simulador' },
    el('h2', {}, 'Simulador'),
    el('p', { class: 'secundario' }, 'Mandá un mensaje como si llegara por correo o por chat.'),
    el('div', { class: 'campo' }, el('label', { for: 'sim-canal' }, 'Canal'), canal),
    campoAsunto,
    el('div', { class: 'campo' }, el('label', { for: 'sim-cuerpo' }, 'Mensaje'), cuerpo),
    el('div', { class: 'campo' }, el('label', { for: 'sim-responde-a' }, 'Responder a'), responde),
    enviar, resultado,
    el('h3', {}, 'Enviados'), lista);
}
