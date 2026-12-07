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
