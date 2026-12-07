import { test, expect } from '@playwright/test';
import { comoIdentidad, mandar, sinContenido, sinScrollHorizontal } from './ayudas.ts';

test.describe.configure({ mode: 'serial' });

test('Sofía ve qué falta en su pedido y lo completa desde «Mis pedidos», sin ir al simulador', async ({ page }) => {
  await comoIdentidad(page, 'sofia');
  // Texto propio: el mismo texto de otro solicitante podría fusionarse como duplicado.
  const { pedidoId: id } = await mandar(page, { cuerpo: 'Necesito un acuerdo de confidencialidad' });

  await page.getByTestId('nav-mis-pedidos').click();
  const tarjeta = page.getByTestId(`pedido-${id}`);
  await expect(tarjeta).toContainText('Legales necesita: contraparte, propósito');

  await tarjeta.getByTestId(`completar-${id}`).click();
  const dialogo = page.getByTestId('completar-dialogo');
  await expect(dialogo).toBeVisible();
  await expect(dialogo.getByTestId('completar-campo-contraparte')).toBeVisible();
  await expect(dialogo.getByTestId('completar-campo-proposito')).toBeVisible();
  await expect(dialogo.getByTestId('completar-campo-plazo')).toHaveCount(0);
  await sinScrollHorizontal(page);

  // Un dato solo: el pedido sigue incompleto y dice qué queda.
  await dialogo.getByTestId('completar-campo-contraparte').fill('Kappa SA');
  await dialogo.getByTestId('completar-enviar').click();
  await expect(page.getByTestId('mensaje-global')).toHaveText('Datos enviados. Todavía falta: propósito');
  await expect(dialogo).toHaveCount(0);
  await expect(tarjeta.locator('[data-campo="falta"]')).toHaveText('propósito');

  await tarjeta.getByTestId(`completar-${id}`).click();
  await expect(dialogo.getByTestId('completar-campo-contraparte')).toHaveCount(0);
  await dialogo.getByTestId('completar-campo-proposito').fill('evaluar una alianza');
  await dialogo.getByTestId('completar-enviar').click();
  await expect(page.getByTestId('mensaje-global')).toHaveText(`Datos enviados: ${id} ya está completo`);
  await expect(tarjeta.locator('[data-campo="estado"]')).toHaveText('En plantilla');
  await expect(tarjeta.locator('[data-campo="falta"]')).toHaveText('Nada');
  await expect(tarjeta.getByTestId(`completar-${id}`)).toHaveCount(0);
  const texto = (await page.locator('body').textContent()) ?? '';
  expect(texto).not.toContain('Kappa SA');
});

test('Un pedido sin tipo pide elegirlo de una lista; enviar sin datos muestra el motivo', async ({ page }) => {
  await comoIdentidad(page, 'martin');
  const { pedidoId: id } = await mandar(page, { canal: 'correo', asunto: 'Consulta', cuerpo: 'Hola, necesito ayuda con un contrato' });
  await page.getByTestId('nav-mis-pedidos').click();
  await page.getByTestId(`completar-${id}`).click();
  const dialogo = page.getByTestId('completar-dialogo');
  await dialogo.getByTestId('completar-enviar').click();
  await expect(dialogo.getByTestId('completar-error')).toHaveText('Completá al menos un dato');
  await dialogo.getByTestId('completar-campo-tipo').selectOption('revision_documento');
  await dialogo.getByTestId('completar-enviar').click();
  await expect(page.getByTestId('mensaje-global')).toContainText('Todavía falta: contraparte, propósito, documento adjunto');
  await page.getByTestId(`completar-${id}`).click();
  await expect(dialogo).toContainText('También falta: documento adjunto');
  await page.keyboard.press('Escape');
  await expect(dialogo).toHaveCount(0);
  await sinContenido(page);
});
