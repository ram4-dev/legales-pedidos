import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { asIdentity, send, noHorizontalScroll } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

let id = '';

// Controles de cada pantalla: al menos 44 px de alto y foco visible con el teclado.
async function accessibleControls(page: Page): Promise<void> {
  const small = await page.locator('button:visible, select:visible, input:visible, textarea:visible').evaluateAll((nodes) =>
    nodes.map((n) => ({ n: `${n.tagName.toLowerCase()}[${n.getAttribute('data-testid') ?? n.getAttribute('data-action') ?? ''}]`, high: n.getBoundingClientRect().height }))
      .filter((c) => c.high < 44));
  expect(small, 'controles de menos de 44 px').toEqual([]);
  await page.keyboard.press('Tab');
  const focus = await page.evaluate(() => {
    const e = document.activeElement;
    if (e === null || e === document.body) return null;
    const c = getComputedStyle(e);
    return { style: c.outlineStyle, width: parseFloat(c.outlineWidth), color: c.outlineColor };
  });
  expect(focus, 'el teclado no llegó a ningún control').not.toBeNull();
  expect(focus?.style).not.toBe('none');
  expect(focus?.width).toBeGreaterThanOrEqual(2);
  expect(focus?.color).toBe('rgb(25, 113, 194)');
}

async function screen(page: Page): Promise<void> {
  await noHorizontalScroll(page);
  await accessibleControls(page);
}

// A quién se lo asignó el despacho: depende de la carga que dejaron los specs anteriores en este servidor.
let assignee = '';

test('preparación: un pedido de Laura asignado por el despacho, con una versión', async ({ page }) => {
  const fresh = await page.request.post('/api/simulator/messages', {
    headers: { 'X-User': 'laura' }, data: { channel: 'chat', body: 'Necesito un NDA con Zeta SA para evaluar compras' },
  });
  id = ((await fresh.json()) as { requestId: string }).requestId;
  const statusRes = await page.request.get(`/requests/${id}/status`, { headers: { 'X-User': 'laura' } });
  assignee = ((await statusRes.json()) as { assignee: string }).assignee;
  expect(['carla', 'pablo']).toContain(assignee);
  const v = await page.request.post('/api/legal/versions', {
    headers: { 'X-User': assignee }, data: { commandId: 'dis-2', requestId: id, contentBase64: Buffer.from('borrador ficticio').toString('base64') },
  });
  expect(v.status()).toBe(200);
});

test('selector: sin identidad no hay vistas con datos, 11 identidades sin emails', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('no-identity')).toBeVisible();
  await expect(page.locator('[data-testid^="nav-"]')).toHaveCount(0);
  const options = await page.getByTestId('identity').locator('option').allTextContents();
  expect(options).toHaveLength(12);
  expect(options.join(' ')).not.toContain('@');
  expect(options).toContain('Carla Ríos — Legales (plantilla)');
  await screen(page);
});

test('simulador con su bandeja y mis pedidos como Laura', async ({ page }, info) => {
  await asIdentity(page, 'laura');
  await screen(page);
  await page.getByTestId('nav-my-requests').click();
  await expect(page.getByTestId(`request-${id}`)).toBeVisible();
  for (const status of await page.locator('[data-field="status"]').all()) expect(((await status.textContent()) ?? '').trim()).not.toBe('');
  await screen(page);
  await page.screenshot({ path: `test-results/captures/${info.project.name}-my-requests.png`, fullPage: true });
  await page.getByTestId('nav-simulator').click();
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-response').first()).toBeVisible();
  await screen(page);
  await page.screenshot({ path: `test-results/captures/${info.project.name}-inbox.png`, fullPage: true });
});

test('legales y detalle como quien lo tiene asignado', async ({ page }, info) => {
  await asIdentity(page, assignee);
  await page.getByTestId('nav-legal').click();
  await expect(page.getByTestId('legal-mine').getByTestId(`row-${id}`)).toBeVisible();
  for (const status of await page.locator('[data-field="status"]').all()) expect(((await status.textContent()) ?? '').trim()).not.toBe('');
  await screen(page);
  await page.getByTestId('legal-mine').getByTestId(`row-${id}`).locator('[data-action="see"]').click();
  await expect(page.getByTestId('detail')).toContainText('Zeta SA');
  await screen(page);
  await page.screenshot({ path: `test-results/captures/${info.project.name}-legal.png`, fullPage: true });
});

test('auditoría y métricas como Irene', async ({ page }) => {
  await asIdentity(page, 'irene');
  await page.getByTestId('nav-audit').click();
  await expect(page.getByTestId('entry').first()).toBeVisible();
  await screen(page);
  await page.getByTestId('nav-metrics').click();
  await expect(page.locator('[data-indicator]').first()).toBeVisible();
  await screen(page);
});

test('el botón queda deshabilitado mientras espera la respuesta', async ({ page }) => {
  await asIdentity(page, 'laura');
  await page.route('**/api/simulator/messages', async (path) => {
    await new Promise((r) => setTimeout(r, 600));
    await path.continue();
  });
  await page.getByTestId('sim-body').fill('Necesito un NDA con Omega SA para evaluar pruebas');
  await page.getByTestId('sim-send').click();
  await expect(page.getByTestId('sim-send')).toBeDisabled();
  await expect(page.getByTestId('sim-result')).toContainText(/Pedido P-\d{4}/);
  await expect(page.getByTestId('sim-send')).toBeEnabled();
});

test('un error del servidor se lee como texto en la región aria-live', async ({ page }) => {
  await asIdentity(page, 'laura');
  const region = page.getByTestId('message-global');
  await expect(region).toHaveAttribute('aria-live', 'polite');
  await page.getByTestId('sim-body').fill('   ');
  await page.getByTestId('sim-send').click();
  await expect(region).toHaveText('El mensaje está vacío');
});

test('«No se pudo conectar con el servidor» si la ruta falla', async ({ page }) => {
  await asIdentity(page, 'laura');
  await page.route('**/api/simulator/messages', (path) => path.abort());
  await page.getByTestId('sim-body').fill('Necesito un NDA');
  await page.getByTestId('sim-send').click();
  await expect(page.getByTestId('message-global')).toHaveText('No se pudo conectar con el servidor');
  await expect(page.getByTestId('sim-send')).toBeEnabled();
  await page.unroute('**/api/simulator/messages');
  await page.route('**/api/my-requests', (path) => path.abort());
  await page.getByTestId('nav-my-requests').click();
  await expect(page.getByTestId('message-global')).toHaveText('No se pudo conectar con el servidor');
});
