import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { comoIdentidad, mandar } from './ayudas.ts';

// Corre después de respuesta.spec (orden alfabético). Contrapartes propias para no fusionarse con otros pedidos.

test('Sofía adjunta un documento desde el simulador y quien toma el pedido lo descarga en Legales', async ({ page }) => {
  await comoIdentidad(page, 'sofia');
  await page.getByTestId('sim-adjuntos').setInputFiles({ name: 'contrato-kappa.txt', mimeType: 'text/plain', buffer: Buffer.from('contrato ficticio de Kappa') });
  await expect(page.getByTestId('adjunto-elegido')).toHaveText('contrato-kappa.txt');
  const { pedidoId: id } = await mandar(page, { canal: 'correo', asunto: 'Revisión Kappa', cuerpo: 'Necesito revisar este contrato.\nContraparte: Kappa SRL\nPropósito: renovar el mantenimiento' });
  await expect(page.getByTestId('adjunto-elegido')).toHaveCount(0);
  // En su correo se ve lo que mandó, con el adjunto.
  const abierto = page.getByTestId('correo-abierto');
  await expect(abierto.getByTestId('correo-enviado')).toContainText('Kappa SRL');
  await expect(abierto.locator('[data-campo="adjuntos-enviados"]')).toHaveText('contrato-kappa.txt');

  const est = await page.request.get(`/pedidos/${id}/estado`, { headers: { 'X-User': 'sofia' } });
  const responsable = ((await est.json()) as { responsable: string }).responsable;
  expect(responsable).not.toBe('');
  await comoIdentidad(page, responsable);
  await page.getByTestId('nav-legales').click();
  await page.getByTestId('legales-mios').getByTestId(`fila-${id}`).locator('[data-accion="ver"]').click();
  const detalle = page.getByTestId('detalle');
  await expect(detalle.getByTestId('adjunto')).toContainText('contrato-kappa.txt');
  const [bajada] = await Promise.all([page.waitForEvent('download'), detalle.getByTestId('adjunto-descargar-0').click()]);
  expect(bajada.suggestedFilename()).toBe('contrato-kappa.txt');
  expect(await readFile(await bajada.path(), 'utf8')).toBe('contrato ficticio de Kappa');
});

test('la bandeja de demo dice qué caso es cada archivo, y lo mandado se lee en el buzón de su remitente', async ({ page }) => {
  await comoIdentidad(page, 'martin');
  const opcion = page.getByTestId('demo-archivo').locator('option[value="chat/c04.json"]');
  await expect(opcion).toHaveText('NDA incompleto por chat · chat/c04.json');
  await page.getByTestId('demo-archivo').selectOption('chat/c04.json');
  await page.getByTestId('demo-enviar').click();
  await expect(page.getByTestId('demo-resultado')).toContainText('1 procesados');
  await page.getByTestId('bandeja-chat').click();
  await expect(page.getByTestId('chat-enviado').filter({ hasText: 'Necesito un NDA, ¿me ayudan?' })).toHaveCount(1);
});

test('Diego responde un pedido de datos sin el dato y Legales se lo vuelve a pedir en el mismo correo', async ({ page }) => {
  await comoIdentidad(page, 'diego');
  const { pedidoId: id } = await mandar(page, { canal: 'correo', asunto: 'Consulta Lambda', cuerpo: 'Hola, necesito ayuda con algo de Lambda' });
  // La bandeja se relee después de mostrar el ID: hasta entonces el correo abierto es el hilo anterior de Diego.
  await expect(page.getByTestId(`correo-hilo-${id}`)).toHaveAttribute('aria-current', 'true');
  const abierto = page.getByTestId('correo-abierto');
  await expect(abierto.getByTestId('correo-respuesta')).toContainText('Qué es:');
  await page.getByTestId('correo-texto').fill('Es un contrato');
  await page.getByTestId('correo-texto-enviar').click();
  await expect(abierto.getByTestId('correo-respuesta')).toHaveCount(2);
  await expect(abierto.getByTestId('correo-respuesta').last()).toContainText(`Recibimos tu respuesta, pero para avanzar con ${id} todavía nos falta:`);
  // Ahora sí: con el tipo, avanza.
  await page.getByTestId('correo-texto').fill('Es un NDA.\nContraparte: Lambda SA\nPropósito: evaluar una alianza');
  await page.getByTestId('correo-texto-enviar').click();
  await expect(abierto.getByTestId('correo-respuesta').last()).toContainText(`${id} está en plantilla.`);
});
