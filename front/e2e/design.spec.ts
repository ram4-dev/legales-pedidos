import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { asIdentity, send, noHorizontalScroll } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

let id = '';

// Controls on each screen: at least 44 px tall and visible keyboard focus.
async function accessibleControls(page: Page): Promise<void> {
  const small = await page.locator('button:visible, select:visible, input:visible, textarea:visible').evaluateAll((nodes) =>
    nodes.map((n) => ({ n: `${n.tagName.toLowerCase()}[${n.getAttribute('data-testid') ?? n.getAttribute('data-action') ?? ''}]`, high: n.getBoundingClientRect().height }))
      .filter((c) => c.high < 44));
  expect(small, 'controls under 44 px').toEqual([]);
  await page.keyboard.press('Tab');
  const focus = await page.evaluate(() => {
    const e = document.activeElement;
    if (e === null || e === document.body) return null;
    const c = getComputedStyle(e);
    return { style: c.outlineStyle, width: parseFloat(c.outlineWidth), color: c.outlineColor };
  });
  expect(focus, 'the keyboard reached no control').not.toBeNull();
  expect(focus?.style).not.toBe('none');
  expect(focus?.width).toBeGreaterThanOrEqual(2);
  expect(focus?.color).toBe('rgb(25, 113, 194)');
}

async function screen(page: Page): Promise<void> {
  await noHorizontalScroll(page);
  await accessibleControls(page);
}

// Who dispatch assigned it to: depends on the load the earlier specs left on this server.
let assignee = '';

test('setup: a request from Laura assigned by dispatch, with one version', async ({ page }) => {
  const fresh = await page.request.post('/api/simulator/messages', {
    headers: { 'X-User': 'laura' }, data: { channel: 'chat', body: 'Necesito un NDA con Zeta SA para evaluar compras' },
  });
  id = ((await fresh.json()) as { requestId: string }).requestId;
  const statusRes = await page.request.get(`/requests/${id}/status`, { headers: { 'X-User': 'laura' } });
  assignee = ((await statusRes.json()) as { assignee: string }).assignee;
  expect(['carla', 'pablo']).toContain(assignee);
  const v = await page.request.post('/api/legal/versions', {
    headers: { 'X-User': assignee }, data: { commandId: 'dis-2', requestId: id, contentBase64: Buffer.from('fictitious draft').toString('base64') },
  });
  expect(v.status()).toBe(200);
});

test('selector: with no identity there are no data views, 11 identities without emails', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('no-identity')).toBeVisible();
  await expect(page.locator('[data-testid^="nav-"]')).toHaveCount(0);
  const options = await page.getByTestId('identity').locator('option').allTextContents();
  expect(options).toHaveLength(12);
  expect(options.join(' ')).not.toContain('@');
  expect(options).toContain('Carla Ríos — Legal (template)');
  await screen(page);
});

test('simulator with its inbox and my requests as Laura', async ({ page }, info) => {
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

test('legal and detail as the assignee', async ({ page }, info) => {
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

test('audit and metrics as Irene', async ({ page }) => {
  await asIdentity(page, 'irene');
  await page.getByTestId('nav-audit').click();
  await expect(page.getByTestId('entry').first()).toBeVisible();
  await screen(page);
  await page.getByTestId('nav-metrics').click();
  await expect(page.locator('[data-indicator]').first()).toBeVisible();
  await screen(page);
});

test('the button stays disabled while it waits for the response', async ({ page }) => {
  await asIdentity(page, 'laura');
  await page.route('**/api/simulator/messages', async (path) => {
    await new Promise((r) => setTimeout(r, 600));
    await path.continue();
  });
  await page.getByTestId('sim-body').fill('Necesito un NDA con Omega SA para evaluar pruebas');
  await page.getByTestId('sim-send').click();
  await expect(page.getByTestId('sim-send')).toBeDisabled();
  await expect(page.getByTestId('sim-result')).toContainText(/Request P-\d{4}/);
  await expect(page.getByTestId('sim-send')).toBeEnabled();
});

test('a server error reads as text in the aria-live region', async ({ page }) => {
  await asIdentity(page, 'laura');
  const region = page.getByTestId('message-global');
  await expect(region).toHaveAttribute('aria-live', 'polite');
  await page.getByTestId('sim-body').fill('   ');
  await page.getByTestId('sim-send').click();
  await expect(region).toHaveText('The message is empty');
});

test('"Could not connect to the server" if the route fails', async ({ page }) => {
  await asIdentity(page, 'laura');
  await page.route('**/api/simulator/messages', (path) => path.abort());
  await page.getByTestId('sim-body').fill('Necesito un NDA');
  await page.getByTestId('sim-send').click();
  await expect(page.getByTestId('message-global')).toHaveText('Could not connect to the server');
  await expect(page.getByTestId('sim-send')).toBeEnabled();
  await page.unroute('**/api/simulator/messages');
  await page.route('**/api/my-requests', (path) => path.abort());
  await page.getByTestId('nav-my-requests').click();
  await expect(page.getByTestId('message-global')).toHaveText('Could not connect to the server');
});
