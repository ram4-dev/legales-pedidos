import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export const T_INC = 'Necesito un NDA';
export const T_RESP = 'Es con Acme SA para evaluar integracion';
export const SECRETOS = ['Acme SA', 'evaluar integracion'];

// Abre la interfaz y elige la identidad en el selector (la identidad vive solo en la página).
export async function comoIdentidad(page: Page, id: string): Promise<void> {
  await page.goto('/');
  await page.getByTestId('identidad').selectOption(id);
  await expect(page.getByTestId('identidad')).toHaveValue(id);
}

export interface Envio { readonly canal?: 'correo' | 'chat'; readonly asunto?: string; readonly cuerpo: string; readonly respondeA?: string }

// Manda un mensaje desde el simulador y devuelve el ID del pedido y el del mensaje que muestra la pantalla.
export async function mandar(page: Page, e: Envio): Promise<{ pedidoId: string; mensaje: string }> {
  await page.getByTestId('nav-simulador').click();
  await page.getByTestId('sim-canal').selectOption(e.canal ?? 'chat');
  if (e.asunto !== undefined) await page.getByTestId('sim-asunto').fill(e.asunto);
  await page.getByTestId('sim-cuerpo').fill(e.cuerpo);
  if (e.respondeA !== undefined) await page.getByTestId('sim-responde-a').selectOption(e.respondeA);
  await page.getByTestId('sim-enviar').click();
  const resultado = page.getByTestId('sim-resultado');
  await expect(resultado).toContainText(/Pedido P-\d{4}/);
  const texto = (await resultado.textContent()) ?? '';
  const m = /Pedido (P-\d{4,}) \(mensaje (m-\d+)\)/.exec(texto);
  if (m === null) throw new Error('sim-resultado sin pedido');
  return { pedidoId: m[1] ?? '', mensaje: m[2] ?? '' };
}

export async function sinScrollHorizontal(page: Page): Promise<void> {
  const medidas = await page.evaluate(() => ({ ancho: document.documentElement.scrollWidth, ventana: window.innerWidth }));
  expect(medidas.ancho, `scrollWidth ${medidas.ancho} > innerWidth ${medidas.ventana}`).toBeLessThanOrEqual(medidas.ventana);
}

// Texto de toda la página salvo el detalle de un pedido (el único lugar donde el responsable ve el contenido).
export async function textoFueraDelDetalle(page: Page): Promise<string> {
  return page.evaluate(() => {
    const copia = document.body.cloneNode(true) as HTMLElement;
    for (const d of copia.querySelectorAll('[data-testid="detalle"]')) d.remove();
    return copia.textContent ?? '';
  });
}

export async function sinContenido(page: Page): Promise<void> {
  const texto = await textoFueraDelDetalle(page);
  for (const s of SECRETOS) expect(texto).not.toContain(s);
}

export async function pestañas(page: Page, esperadas: readonly string[]): Promise<void> {
  const ids = await page.locator('[data-testid^="nav-"]').evaluateAll((nodos) => nodos.map((n) => n.getAttribute('data-testid')));
  expect(ids).toEqual(esperadas.map((e) => `nav-${e}`));
}
