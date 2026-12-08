export interface PublicUser { readonly id: string; readonly name: string; readonly role: string; readonly task?: string }
export interface Response { readonly status: number; readonly body: unknown }

// Identidad elegida: la única que el navegador manda en X-User.
let identity: string | null = null;
export const setIdentity = (id: string | null): void => { identity = id; };

// Un error de red da {status: 0}; la vista muestra «No se pudo conectar con el servidor».
export async function request(method: string, path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (identity !== null) headers['X-User'] = identity;
  try {
    const init: RequestInit = { method: method, headers: headers };
    if (body !== undefined) init.body = JSON.stringify(body);
    const r = await fetch(path, init);
    const text = await r.text();
    let value: unknown = null;
    try { value = text === '' ? null : (JSON.parse(text) as unknown); } catch { value = null; }
    return { status: r.status, body: value };
  } catch {
    return { status: 0, body: null };
  }
}

// Baja un archivo con la misma identidad (X-User) y lo guarda con el nombre que manda el servidor.
export async function download(path: string, byDefault: string): Promise<number> {
  try {
    const r = await fetch(path, { headers: identity === null ? {} : { 'X-User': identity } });
    if (r.status !== 200) return r.status;
    const header = r.headers.get('content-disposition') ?? '';
    const utf8 = /filename\*=UTF-8''([^;]+)/.exec(header)?.[1];
    const name = utf8 !== undefined ? decodeURIComponent(utf8) : (/filename="([^"]+)"/.exec(header)?.[1] ?? byDefault);
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => { URL.revokeObjectURL(url); }, 1000);
    return 200;
  } catch {
    return 0;
  }
}

// La entrega viaja como adjunto de la respuesta al hilo.
export const downloadDelivery = (requestId: string): Promise<number> => download(`/api/deliveries/${encodeURIComponent(requestId)}`, requestId);
// Un adjunto del pedido: solo lo baja quien lo tomó.
export const downloadAttachment = (requestId: string, index: number, name: string): Promise<number> =>
  download(`/api/attachments/${encodeURIComponent(requestId)}/${index}`, name);

// El mensaje tal como quedó en el buzón simulado de quien lo mandó (solo esa persona lo recibe).
// Formato: «Asunto:» y «Adjuntos:» opcionales, una línea vacía y el texto.
export interface SentText { readonly subject?: string; readonly attachments: readonly string[]; readonly body: string }
const texts = new Map<string, SentText>();
export async function sentText(message: string): Promise<SentText | undefined> {
  const key = `${identity ?? ''}>${message}`;
  const saved = texts.get(key);
  if (saved !== undefined) return saved;
  try {
    const r = await fetch(`/api/simulator/sent/${encodeURIComponent(message)}`, { headers: identity === null ? {} : { 'X-User': identity } });
    if (r.status !== 200) return undefined;
    const raw = await r.text();
    const cut = raw.indexOf('\n\n');
    const headings = raw.slice(0, cut < 0 ? 0 : cut).split('\n');
    const value = (name: string): string | undefined => headings.find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2);
    const subject = value('Asunto');
    const attachments = value('Adjuntos');
    const t: SentText = {
      ...(subject === undefined ? {} : { subject }),
      attachments: attachments === undefined ? [] : attachments.split(', '),
      body: cut < 0 ? raw : raw.slice(cut + 2),
    };
    texts.set(key, t);
    return t;
  } catch {
    return undefined;
  }
}

// Archivos elegidos en el navegador, listos para mandar en el JSON del mensaje.
export interface ChosenFile { readonly name: string; readonly mimeType: string; readonly base64: string; readonly bytes: number }
export async function readFile(f: File): Promise<ChosenFile> {
  const b = new Uint8Array(await f.arrayBuffer());
  let binary = '';
  for (let i = 0; i < b.length; i += 0x8000) binary += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return { name: f.name, mimeType: f.type, base64: btoa(binary), bytes: b.length };
}

export interface Sending {
  readonly channel: string; readonly body: string; readonly subject?: string; readonly repliesTo?: string; readonly attachments?: readonly ChosenFile[];
}
export async function sendMessage(e: Sending): Promise<Response> {
  const { attachments, ...rest } = e;
  return request('POST', '/api/simulator/messages', attachments === undefined || attachments.length === 0
    ? rest
    : { ...rest, attachments: attachments.map(({ name, mimeType, base64 }) => ({ name, mimeType, base64 })) });
}
