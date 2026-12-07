type Atributos = Readonly<Record<string, string | undefined>>;
export type Hijo = Node | string | null | undefined;

// Todo texto entra por nodos de texto (textContent): nunca se interpreta como HTML.
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, atributos: Atributos = {}, ...hijos: readonly Hijo[]): HTMLElementTagNameMap[K] {
  const nodo = document.createElement(tag);
  for (const [clave, valor] of Object.entries(atributos)) {
    if (valor !== undefined) nodo.setAttribute(clave, valor);
  }
  for (const h of hijos) {
    if (h === null || h === undefined) continue;
    nodo.append(typeof h === 'string' ? document.createTextNode(h) : h);
  }
  return nodo;
}

export function reemplazar(contenedor: Element, ...hijos: readonly Hijo[]): void {
  contenedor.replaceChildren(...hijos.flatMap((h) => (h === null || h === undefined ? [] : [typeof h === 'string' ? document.createTextNode(h) : h])));
}

// «mensaje-global» es la región aria-live: motivo del error o de lo que pasó, en texto.
export function mostrarMensaje(texto: string, esError = false): void {
  const region = document.querySelector('[data-testid="mensaje-global"]');
  if (region === null) return;
  region.textContent = texto;
  region.classList.toggle('error', esError && texto !== '');
}

// El botón queda deshabilitado hasta que termina la acción (CA-F36).
export async function conEspera(boton: HTMLButtonElement, accion: () => Promise<void>): Promise<void> {
  boton.disabled = true;
  try {
    await accion();
  } finally {
    boton.disabled = false;
  }
}
