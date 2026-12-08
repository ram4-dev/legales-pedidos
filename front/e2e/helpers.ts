import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export const T_INC = 'Necesito un NDA';
export const T_RESP = 'Es con Acme SA para evaluar integracion';
export const SECRETS = ['Acme SA', 'evaluar integracion'];

// Opens the interface and picks the identity in the selector (the identity lives only in the page).
export async function asIdentity(page: Page, id: string): Promise<void> {
  await page.goto('/');
  await page.getByTestId('identity').selectOption(id);
  await expect(page.getByTestId('identity')).toHaveValue(id);
}

export interface Sending { readonly channel?: 'email' | 'chat'; readonly subject?: string; readonly body: string; readonly repliesTo?: string }

// Sends a message from the simulator and returns the request ID and message ID the screen shows.
export async function send(page: Page, e: Sending): Promise<{ requestId: string; message: string }> {
  await page.getByTestId('nav-simulator').click();
  await page.getByTestId('sim-channel').selectOption(e.channel ?? 'chat');
  if (e.subject !== undefined) await page.getByTestId('sim-subject').fill(e.subject);
  await page.getByTestId('sim-body').fill(e.body);
  if (e.repliesTo !== undefined) await page.getByTestId('sim-replies-a').selectOption(e.repliesTo);
  await page.getByTestId('sim-send').click();
  const result = page.getByTestId('sim-result');
  await expect(result).toContainText(/Request P-\d{4}/);
  const text = (await result.textContent()) ?? '';
  const m = /Request (P-\d{4,}) \(message (m-\d+)\)/.exec(text);
  if (m === null) throw new Error('sim-result has no request');
  return { requestId: m[1] ?? '', message: m[2] ?? '' };
}

export async function noHorizontalScroll(page: Page): Promise<void> {
  const measures = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, window: window.innerWidth }));
  expect(measures.width, `scrollWidth ${measures.width} > innerWidth ${measures.window}`).toBeLessThanOrEqual(measures.window);
}

// Text of the whole page except a request's detail (the only place where the assignee sees the content).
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
