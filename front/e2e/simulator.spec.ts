import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { asIdentity, send } from './helpers.ts';

// Corre después de respuesta.spec (orden alfabético). Contrapartes propias para no fusionarse con otros pedidos.

test('Sofía adjunta un documento desde el simulador y quien toma el pedido lo descarga en Legales', async ({ page }) => {
  await asIdentity(page, 'sofia');
  await page.getByTestId('sim-attachments').setInputFiles({ name: 'contract-kappa.txt', mimeType: 'text/plain', buffer: Buffer.from('contrato ficticio de Kappa') });
  await expect(page.getByTestId('attachment-chosen')).toHaveText('contract-kappa.txt');
  const { requestId: id } = await send(page, { channel: 'email', subject: 'Revisión Kappa', body: 'Necesito revisar este contrato.\nContraparte: Kappa SRL\nPropósito: renovar el mantenimiento' });
  await expect(page.getByTestId('attachment-chosen')).toHaveCount(0);
  // En su correo se ve lo que mandó, con el adjunto.
  const open = page.getByTestId('email-open');
  await expect(open.getByTestId('email-sent')).toContainText('Kappa SRL');
  await expect(open.locator('[data-field="attachments-sent"]')).toHaveText('contract-kappa.txt');

  const statusRes = await page.request.get(`/requests/${id}/status`, { headers: { 'X-User': 'sofia' } });
  const assignee = ((await statusRes.json()) as { assignee: string }).assignee;
  expect(assignee).not.toBe('');
  await asIdentity(page, assignee);
  await page.getByTestId('nav-legal').click();
  await page.getByTestId('legal-mine').getByTestId(`row-${id}`).locator('[data-action="see"]').click();
  const detail = page.getByTestId('detail');
  await expect(detail.getByTestId('attachment')).toContainText('contract-kappa.txt');
  const [download] = await Promise.all([page.waitForEvent('download'), detail.getByTestId('attachment-download-0').click()]);
  expect(download.suggestedFilename()).toBe('contract-kappa.txt');
  expect(await readFile(await download.path(), 'utf8')).toBe('contrato ficticio de Kappa');
});

test('la bandeja de demo dice qué caso es cada archivo, y lo mandado se lee en el buzón de su remitente', async ({ page }) => {
  await asIdentity(page, 'martin');
  const option = page.getByTestId('demo-file').locator('option[value="chat/c04.json"]');
  await expect(option).toHaveText('NDA incompleto por chat · chat/c04.json');
  await page.getByTestId('demo-file').selectOption('chat/c04.json');
  await page.getByTestId('demo-send').click();
  await expect(page.getByTestId('demo-result')).toContainText('1 procesados');
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-sent').filter({ hasText: 'Necesito un NDA, ¿me ayudan?' })).toHaveCount(1);
});

test('Diego responde un pedido de datos sin el dato y Legales se lo vuelve a pedir en el mismo correo', async ({ page }) => {
  await asIdentity(page, 'diego');
  const { requestId: id } = await send(page, { channel: 'email', subject: 'Consulta Lambda', body: 'Hola, necesito ayuda con algo de Lambda' });
  // La bandeja se relee después de mostrar el ID: hasta entonces el correo abierto es el hilo anterior de Diego.
  await expect(page.getByTestId(`email-thread-${id}`)).toHaveAttribute('aria-current', 'true');
  const open = page.getByTestId('email-open');
  await expect(open.getByTestId('email-response')).toContainText('Qué es:');
  await page.getByTestId('email-text').fill('Es un contrato');
  await page.getByTestId('email-text-send').click();
  await expect(open.getByTestId('email-response')).toHaveCount(2);
  await expect(open.getByTestId('email-response').last()).toContainText(`Recibimos tu respuesta, pero para avanzar con ${id} todavía nos falta:`);
  // Ahora sí: con el tipo, avanza.
  await page.getByTestId('email-text').fill('Es un NDA.\nContraparte: Lambda SA\nPropósito: evaluar una alianza');
  await page.getByTestId('email-text-send').click();
  await expect(open.getByTestId('email-response').last()).toContainText(`${id} está en plantilla.`);
});
