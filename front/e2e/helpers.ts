import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export const T_INC = 'Necesito un NDA';
export const T_RESP = 'Es con Acme SA para evaluar integracion';
export const SECRETS = ['Acme SA', 'evaluar integracion'];

// Abre la interfaz y elige la identidad en el selector (la identidad vive solo en la página).
export async function asIdentity(page: Page, id: string): Promise<void> {
  await page.goto('/');
  await page.getByTestId('identity').selectOption(id);
  await expect(page.getByTestId('identity')).toHaveValue(id);
}

export interface Sending { readonly channel?: 'email' | 'chat'; readonly subject?: string; readonly body: string; readonly repliesTo?: string }

// Manda un mensaje desde el simulador y devuelve el ID del pedido y el del mensaje que muestra la pantalla.
export async function send(page: Page, e: Sending): Promise<{ requestId: string; message: string }> {
  await page.getByTestId('nav-simulator').click();
  await page.getByTestId('sim-channel').selectOption(e.channel ?? 'chat');
  if (e.subject !== undefined) await page.getByTestId('sim-subject').fill(e.subject);
  await page.getByTestId('sim-body').fill(e.body);
  if (e.repliesTo !== undefined) await page.getByTestId('sim-replies-a').selectOption(e.repliesTo);
  await page.getByTestId('sim-send').click();
  const result = page.getByTestId('sim-result');
  await expect(result).toContainText(/Pedido P-\d{4}/);
  const text = (await result.textContent()) ?? '';
  const m = /Pedido (P-\d{4,}) \(mensaje (m-\d+)\)/.exec(text);
  if (m === null) throw new Error('sim-resultado sin pedido');
  return { requestId: m[1] ?? '', message: m[2] ?? '' };
}

export async function noHorizontalScroll(page: Page): Promise<void> {
  const measures = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, window: window.innerWidth }));
  expect(measures.width, `scrollWidth ${measures.width} > innerWidth ${measures.window}`).toBeLessThanOrEqual(measures.window);
}

// Texto de toda la página salvo el detalle de un pedido (el único lugar donde el responsable ve el contenido).
export async function textOutsideDetail(page: Page): Promise<string> {
  return page.evaluate(() => {
    const copy = document.body.cloneNode(true) as HTMLElement;
    for (const d of copy.querySelectorAll('[data-testid="detail"]')) d.remove();
    return copy.textContent ?? '';
  });
}

export async function noContent(page: Page): Promise<void> {
  const text = await textOutsideDetail(page);
  for (const s of SECRETS) expect(text).not.toContain(s);
}

export async function tabs(page: Page, expected: readonly string[]): Promise<void> {
  const ids = await page.locator('[data-testid^="nav-"]').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-testid')));
  expect(ids).toEqual(expected.map((e) => `nav-${e}`));
}
