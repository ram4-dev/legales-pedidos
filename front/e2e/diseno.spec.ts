import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { comoIdentidad, mandar, sinScrollHorizontal } from './ayudas.ts';

test.describe.configure({ mode: 'serial' });

let id = '';

// Controles de cada pantalla: al menos 44 px de alto y foco visible con el teclado.
async function controlesAccesibles(page: Page): Promise<void> {
  const chicos = await page.locator('button:visible, select:visible, input:visible, textarea:visible').evaluateAll((nodos) =>
    nodos.map((n) => ({ n: `${n.tagName.toLowerCase()}[${n.getAttribute('data-testid') ?? n.getAttribute('data-accion') ?? ''}]`, alto: n.getBoundingClientRect().height }))
      .filter((c) => c.alto < 44));
  expect(chicos, 'controles de menos de 44 px').toEqual([]);
  await page.keyboard.press('Tab');
  const foco = await page.evaluate(() => {
    const e = document.activeElement;
    if (e === null || e === document.body) return null;
    const c = getComputedStyle(e);
    return { estilo: c.outlineStyle, ancho: parseFloat(c.outlineWidth), color: c.outlineColor };
  });
  expect(foco, 'el teclado no llegó a ningún control').not.toBeNull();
  expect(foco?.estilo).not.toBe('none');
  expect(foco?.ancho).toBeGreaterThanOrEqual(2);
  expect(foco?.color).toBe('rgb(25, 113, 194)');
}

async function pantalla(page: Page): Promise<void> {
  await sinScrollHorizontal(page);
  await controlesAccesibles(page);
}

// A quién se lo asignó el despacho: depende de la carga que dejaron los specs anteriores en este servidor.
let responsable = '';

test('preparación: un pedido de Laura asignado por el despacho, con una versión', async ({ page }) => {
  const nuevo = await page.request.post('/api/simulador/mensajes', {
    headers: { 'X-User': 'laura' }, data: { canal: 'chat', cuerpo: 'Necesito un NDA con Zeta SA para evaluar compras' },
  });
  id = ((await nuevo.json()) as { pedidoId: string }).pedidoId;
  const est = await page.request.get(`/pedidos/${id}/estado`, { headers: { 'X-User': 'laura' } });
  responsable = ((await est.json()) as { responsable: string }).responsable;
  expect(['carla', 'pablo']).toContain(responsable);
  const v = await page.request.post('/api/legales/versiones', {
    headers: { 'X-User': responsable }, data: { requestId: 'dis-2', pedidoId: id, contenidoBase64: Buffer.from('borrador ficticio').toString('base64') },
  });
  expect(v.status()).toBe(200);
});

test('selector: sin identidad no hay vistas con datos, 11 identidades sin emails', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('sin-identidad')).toBeVisible();
  await expect(page.locator('[data-testid^="nav-"]')).toHaveCount(0);
  const opciones = await page.getByTestId('identidad').locator('option').allTextContents();
  expect(opciones).toHaveLength(12);
  expect(opciones.join(' ')).not.toContain('@');
  expect(opciones).toContain('Carla Ríos — Legales (plantilla)');
  await pantalla(page);
});

test('simulador con su bandeja y mis pedidos como Laura', async ({ page }, info) => {
  await comoIdentidad(page, 'laura');
  await pantalla(page);
  await page.getByTestId('nav-mis-pedidos').click();
  await expect(page.getByTestId(`pedido-${id}`)).toBeVisible();
  for (const estado of await page.locator('[data-campo="estado"]').all()) expect(((await estado.textContent()) ?? '').trim()).not.toBe('');
  await pantalla(page);
  await page.screenshot({ path: `test-results/capturas/${info.project.name}-mis-pedidos.png`, fullPage: true });
  await page.getByTestId('nav-simulador').click();
  await page.getByTestId('bandeja-chat').click();
  await expect(page.getByTestId('chat-respuesta').first()).toBeVisible();
  await pantalla(page);
  await page.screenshot({ path: `test-results/capturas/${info.project.name}-bandeja.png`, fullPage: true });
});

test('legales y detalle como quien lo tiene asignado', async ({ page }, info) => {
  await comoIdentidad(page, responsable);
  await page.getByTestId('nav-legales').click();
  await expect(page.getByTestId('legales-mios').getByTestId(`fila-${id}`)).toBeVisible();
  for (const estado of await page.locator('[data-campo="estado"]').all()) expect(((await estado.textContent()) ?? '').trim()).not.toBe('');
  await pantalla(page);
  await page.getByTestId('legales-mios').getByTestId(`fila-${id}`).locator('[data-accion="ver"]').click();
  await expect(page.getByTestId('detalle')).toContainText('Zeta SA');
  await pantalla(page);
  await page.screenshot({ path: `test-results/capturas/${info.project.name}-legales.png`, fullPage: true });
});

test('auditoría y métricas como Irene', async ({ page }) => {
  await comoIdentidad(page, 'irene');
  await page.getByTestId('nav-auditoria').click();
  await expect(page.getByTestId('entrada').first()).toBeVisible();
  await pantalla(page);
  await page.getByTestId('nav-metricas').click();
  await expect(page.locator('[data-indicador]').first()).toBeVisible();
  await pantalla(page);
});

test('el botón queda deshabilitado mientras espera la respuesta', async ({ page }) => {
  await comoIdentidad(page, 'laura');
  await page.route('**/api/simulador/mensajes', async (ruta) => {
    await new Promise((r) => setTimeout(r, 600));
    await ruta.continue();
  });
  await page.getByTestId('sim-cuerpo').fill('Necesito un NDA con Omega SA para evaluar pruebas');
  await page.getByTestId('sim-enviar').click();
  await expect(page.getByTestId('sim-enviar')).toBeDisabled();
  await expect(page.getByTestId('sim-resultado')).toContainText(/Pedido P-\d{4}/);
  await expect(page.getByTestId('sim-enviar')).toBeEnabled();
});

test('un error del servidor se lee como texto en la región aria-live', async ({ page }) => {
  await comoIdentidad(page, 'laura');
  const region = page.getByTestId('mensaje-global');
  await expect(region).toHaveAttribute('aria-live', 'polite');
  await page.getByTestId('sim-cuerpo').fill('   ');
  await page.getByTestId('sim-enviar').click();
  await expect(region).toHaveText('El mensaje está vacío');
});

test('«No se pudo conectar con el servidor» si la ruta falla', async ({ page }) => {
  await comoIdentidad(page, 'laura');
  await page.route('**/api/simulador/mensajes', (ruta) => ruta.abort());
  await page.getByTestId('sim-cuerpo').fill('Necesito un NDA');
  await page.getByTestId('sim-enviar').click();
  await expect(page.getByTestId('mensaje-global')).toHaveText('No se pudo conectar con el servidor');
  await expect(page.getByTestId('sim-enviar')).toBeEnabled();
  await page.unroute('**/api/simulador/mensajes');
  await page.route('**/api/mis-pedidos', (ruta) => ruta.abort());
  await page.getByTestId('nav-mis-pedidos').click();
  await expect(page.getByTestId('mensaje-global')).toHaveText('No se pudo conectar con el servidor');
});
