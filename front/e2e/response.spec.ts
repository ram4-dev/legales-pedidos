import { test, expect } from '@playwright/test';
import { asIdentity, send } from './helpers.ts';

// Corre último (orden alfabético): sus pedidos no tienen que fusionarse con los de circuito.spec.
// El solicitante no completa formularios: recibe un mensaje que pide lo que falta y lo responde en el mismo hilo.
test('Martín manda un pedido sin tipo y lo completa respondiendo el mensaje desde «Mis pedidos»', async ({ page }) => {
  await asIdentity(page, 'martin');
  const { requestId: id } = await send(page, { body: 'Hola, necesito ayuda con un contrato nuevo de Rosario' });

  // La respuesta llega al chat: un mensaje que pregunta qué necesita.
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-response').filter({ hasText: id }).locator('[data-field="message"]')).toContainText('NDA, contrato con proveedor o revisión de documento');

  // «Mis pedidos»: dice qué falta y deja responder el mensaje de Legales.
  await page.getByTestId('nav-my-requests').click();
  const card = page.getByTestId(`request-${id}`);
  await expect(card.getByTestId('request-notice')).toContainText('Legales necesita: tipo de pedido');
  await card.getByTestId(`reply-${id}`).click();
  const dialog = page.getByTestId('reply-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('reply-message-legal')).toContainText('Qué es:');
  await dialog.getByTestId('reply-text').fill('Es un NDA');
  await dialog.getByTestId('reply-send').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('message-global')).toHaveText(`Respuesta enviada: ${id}`);

  // Con el tipo, el NDA pide contraparte y propósito: el borrador trae una línea por dato.
  await expect(card.locator('[data-field="missing"]')).toHaveText('contraparte, propósito');
  await card.getByTestId(`reply-${id}`).click();
  await expect(dialog.getByTestId('reply-message-legal')).toContainText('- Contraparte:');
  await expect(dialog.getByTestId('reply-text')).toHaveValue('Contraparte: \nPropósito: ');
  await dialog.getByTestId('reply-text').fill('Contraparte: Gamma SA\nPropósito: abrir la oficina de Rosario');
  await dialog.getByTestId('reply-send').click();
  await expect(dialog).toBeHidden();

  await expect(card.locator('[data-field="status"]')).toHaveText('En plantilla');
  await expect(card.locator('[data-field="missing"]')).toHaveText('Nada');
  await expect(card.getByTestId('request-notice')).toHaveCount(0);

  // En el chat quedan los dos pedidos de datos, y nada pendiente de responder.
  await page.getByTestId('nav-simulator').click();
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-response').filter({ hasText: 'nos falta' })).toHaveCount(2);
  await expect(page.getByTestId('chat-replying')).toHaveCount(0);
});

test('un pedido de datos sin responder sigue pendiente', async ({ page }) => {
  await asIdentity(page, 'ana');
  const { requestId: id } = await send(page, { body: 'Necesito un acuerdo de confidencialidad, proyecto Faro' });
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-response').filter({ hasText: id })).toContainText('- Contraparte:');
  // Sin responder, el chat queda listo para contestar ese pedido.
  await expect(page.getByTestId('chat-replying')).toHaveText(`Respondiendo a ${id}`);
});

test('Sofía contesta en el mismo chat, sin entrar a «Mis pedidos», y el pedido se completa', async ({ page }) => {
  await asIdentity(page, 'sofia');
  const { requestId: id } = await send(page, { body: 'Necesito un acuerdo de confidencialidad, proyecto Norte' });
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-replying')).toHaveText(`Respondiendo a ${id}`);
  await page.getByTestId('chat-text').fill('Contraparte: Delta SA\nPropósito: compartir planos del proyecto Norte');
  await page.getByTestId('chat-text-send').click();
  await expect(page.getByTestId('chat-sent')).toHaveCount(2);
  await expect(page.getByTestId('chat-sent').last()).toContainText('Contraparte: Delta SA');
  // Ya no falta nada: no queda nada por responder y Legales avisa que lo tomó.
  await expect(page.getByTestId('chat-replying')).toHaveCount(0);
  await expect(page.getByTestId('chat-response').last()).toContainText(`${id} está en plantilla.`);
  await page.getByTestId('nav-my-requests').click();
  await expect(page.getByTestId(`request-${id}`).locator('[data-field="status"]')).toHaveText('En plantilla');
});

test('Diego pide por correo, recibe la respuesta en ese hilo y la contesta desde el mismo correo', async ({ page }) => {
  await asIdentity(page, 'diego');
  const { requestId: id } = await send(page, { channel: 'email', subject: 'Contrato limpieza', body: 'Necesito un contrato de servicio de limpieza de oficinas' });
  const thread = page.getByTestId(`email-thread-${id}`);
  await expect(thread).toContainText('Contrato limpieza');
  await expect(thread).toHaveAttribute('aria-current', 'true');
  const open = page.getByTestId('email-open');
  await expect(open.getByTestId('email-sent')).toContainText('limpieza de oficinas');
  await expect(open.getByTestId('email-response')).toContainText('Legales <legales@empresa.test>');
  await expect(open.getByTestId('email-response')).toContainText('nos falta');
  await page.getByTestId('email-text').fill('Contraparte: Limpiezas Oeste SRL\nObjeto del servicio: limpieza semanal\nPlazo: 12 meses\nPropósito: mantener las oficinas');
  await page.getByTestId('email-text-send').click();
  await expect(open.getByTestId('email-sent')).toHaveCount(2);
  await page.getByTestId('nav-my-requests').click();
  await expect(page.getByTestId(`request-${id}`).locator('[data-field="missing"]')).toHaveText('Nada');
});
