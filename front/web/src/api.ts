export interface UsuarioPublico { readonly id: string; readonly nombre: string; readonly rol: string; readonly tarea?: string }
export interface Respuesta { readonly status: number; readonly cuerpo: unknown }

// Identidad elegida: la única que el navegador manda en X-User.
let identidad: string | null = null;
export const fijarIdentidad = (id: string | null): void => { identidad = id; };

// Un error de red da {status: 0}; la vista muestra «No se pudo conectar con el servidor».
export async function pedir(metodo: string, ruta: string, cuerpo?: unknown): Promise<Respuesta> {
  const cabeceras: Record<string, string> = { 'content-type': 'application/json' };
  if (identidad !== null) cabeceras['X-User'] = identidad;
  try {
    const init: RequestInit = { method: metodo, headers: cabeceras };
    if (cuerpo !== undefined) init.body = JSON.stringify(cuerpo);
    const r = await fetch(ruta, init);
    const texto = await r.text();
    let valor: unknown = null;
    try { valor = texto === '' ? null : (JSON.parse(texto) as unknown); } catch { valor = null; }
    return { status: r.status, cuerpo: valor };
  } catch {
    return { status: 0, cuerpo: null };
  }
}

// La entrega viaja como adjunto de la respuesta al hilo; acá se baja con la misma identidad (X-User).
export async function descargarEntrega(pedidoId: string): Promise<number> {
  try {
    const r = await fetch(`/api/entregas/${encodeURIComponent(pedidoId)}`, { headers: identidad === null ? {} : { 'X-User': identidad } });
    if (r.status !== 200) return r.status;
    const nombre = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? pedidoId;
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a');
    a.href = url; a.download = nombre;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => { URL.revokeObjectURL(url); }, 1000);
    return 200;
  } catch {
    return 0;
  }
}

// El texto de lo que mandó el solicitante vive solo en esta pestaña: el servidor no devuelve contenido
// (ni asunto ni cuerpo), así que la bandeja simulada lo toma de acá. Al recargar se pierde, y lo que entró
// por la bandeja de demo no lo tiene.
export interface TextoEnviado { readonly asunto?: string; readonly cuerpo: string }
const textosEnviados = new Map<string, TextoEnviado>();
export const textoEnviado = (mensaje: string): TextoEnviado | undefined =>
  identidad === null ? undefined : textosEnviados.get(`${identidad}>${mensaje}`);

export interface Envio { readonly canal: string; readonly cuerpo: string; readonly asunto?: string; readonly respondeA?: string }
export async function enviarMensaje(e: Envio): Promise<Respuesta> {
  const quien = identidad;
  const r = await pedir('POST', '/api/simulador/mensajes', e);
  const c = r.cuerpo as Record<string, unknown> | null;
  if (r.status === 200 && quien !== null && c !== null && typeof c['mensaje'] === 'string') {
    textosEnviados.set(`${quien}>${c['mensaje']}`, e.asunto === undefined ? { cuerpo: e.cuerpo } : { asunto: e.asunto, cuerpo: e.cuerpo });
  }
  return r;
}
