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

// Baja un archivo con la misma identidad (X-User) y lo guarda con el nombre que manda el servidor.
export async function descargar(ruta: string, porDefecto: string): Promise<number> {
  try {
    const r = await fetch(ruta, { headers: identidad === null ? {} : { 'X-User': identidad } });
    if (r.status !== 200) return r.status;
    const cabecera = r.headers.get('content-disposition') ?? '';
    const utf8 = /filename\*=UTF-8''([^;]+)/.exec(cabecera)?.[1];
    const nombre = utf8 !== undefined ? decodeURIComponent(utf8) : (/filename="([^"]+)"/.exec(cabecera)?.[1] ?? porDefecto);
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

// La entrega viaja como adjunto de la respuesta al hilo.
export const descargarEntrega = (pedidoId: string): Promise<number> => descargar(`/api/entregas/${encodeURIComponent(pedidoId)}`, pedidoId);
// Un adjunto del pedido: solo lo baja quien lo tomó.
export const descargarAdjunto = (pedidoId: string, indice: number, nombre: string): Promise<number> =>
  descargar(`/api/adjuntos/${encodeURIComponent(pedidoId)}/${indice}`, nombre);

// El mensaje tal como quedó en el buzón simulado de quien lo mandó (solo esa persona lo recibe).
// Formato: «Asunto:» y «Adjuntos:» opcionales, una línea vacía y el texto.
export interface TextoEnviado { readonly asunto?: string; readonly adjuntos: readonly string[]; readonly cuerpo: string }
const textos = new Map<string, TextoEnviado>();
export async function textoEnviado(mensaje: string): Promise<TextoEnviado | undefined> {
  const clave = `${identidad ?? ''}>${mensaje}`;
  const guardado = textos.get(clave);
  if (guardado !== undefined) return guardado;
  try {
    const r = await fetch(`/api/simulador/enviados/${encodeURIComponent(mensaje)}`, { headers: identidad === null ? {} : { 'X-User': identidad } });
    if (r.status !== 200) return undefined;
    const crudo = await r.text();
    const corte = crudo.indexOf('\n\n');
    const encabezados = crudo.slice(0, corte < 0 ? 0 : corte).split('\n');
    const valor = (nombre: string): string | undefined => encabezados.find((l) => l.startsWith(`${nombre}: `))?.slice(nombre.length + 2);
    const asunto = valor('Asunto');
    const adjuntos = valor('Adjuntos');
    const t: TextoEnviado = {
      ...(asunto === undefined ? {} : { asunto }),
      adjuntos: adjuntos === undefined ? [] : adjuntos.split(', '),
      cuerpo: corte < 0 ? crudo : crudo.slice(corte + 2),
    };
    textos.set(clave, t);
    return t;
  } catch {
    return undefined;
  }
}

// Archivos elegidos en el navegador, listos para mandar en el JSON del mensaje.
export interface ArchivoElegido { readonly nombre: string; readonly tipoMime: string; readonly base64: string; readonly bytes: number }
export async function leerArchivo(f: File): Promise<ArchivoElegido> {
  const b = new Uint8Array(await f.arrayBuffer());
  let binario = '';
  for (let i = 0; i < b.length; i += 0x8000) binario += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return { nombre: f.name, tipoMime: f.type, base64: btoa(binario), bytes: b.length };
}

export interface Envio {
  readonly canal: string; readonly cuerpo: string; readonly asunto?: string; readonly respondeA?: string; readonly adjuntos?: readonly ArchivoElegido[];
}
export async function enviarMensaje(e: Envio): Promise<Respuesta> {
  const { adjuntos, ...resto } = e;
  return pedir('POST', '/api/simulador/mensajes', adjuntos === undefined || adjuntos.length === 0
    ? resto
    : { ...resto, adjuntos: adjuntos.map(({ nombre, tipoMime, base64 }) => ({ nombre, tipoMime, base64 })) });
}
