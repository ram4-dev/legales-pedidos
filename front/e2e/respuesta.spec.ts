import { test, expect } from '@playwright/test';
import { comoIdentidad, mandar } from './ayudas.ts';

// Corre último (orden alfabético): su pedido NDA no tiene que fusionarse con los de circuito.spec.
// El solicitante no completa formularios: recibe un mensaje que pide lo que falta y lo responde en el mismo hilo.
test('Martín manda un pedido sin tipo, el aviso le pregunta qué necesita y su respuesta en el hilo lo clasifica', async ({ page }) => {
  await comoIdentidad(page, 'martin');
  const { pedidoId: id, mensaje } = await mandar(page, { cuerpo: 'Hola, necesito ayuda con un contrato de locación de un depósito' });

  await page.getByTestId('nav-avisos').click();
  const aviso = page.getByTestId('aviso').filter({ hasText: id });
  await expect(aviso.locator('[data-campo="faltan"]')).toHaveText('tipo de pedido');
  await aviso.getByText('Ver el mensaje enviado').click();
  const texto = aviso.locator('[data-campo="mensaje"]');
  await expect(texto).toContainText(`${id}: Legales necesita más datos`);
  await expect(texto).toContainText('un NDA (acuerdo de confidencialidad), un contrato con un proveedor o la revisión de un documento');
  await expect(texto).toContainText('Respondé este mensaje');

  await page.getByTestId('nav-mis-pedidos').click();
  const tarjeta = page.getByTestId(`pedido-${id}`);
  await expect(tarjeta.getByTestId('pedido-aviso')).toContainText('respondé ese mensaje');
  await expect(tarjeta.getByRole('button')).toHaveCount(0);

  const resp = await mandar(page, { cuerpo: 'Es un NDA', respondeA: mensaje });
  expect(resp.pedidoId).toBe(id);
  await page.getByTestId('nav-mis-pedidos').click();
  await expect(page.getByTestId(`pedido-${id}`).locator('[data-campo="falta"]')).toHaveText('contraparte, propósito');
});
