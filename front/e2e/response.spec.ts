import { test, expect } from '@playwright/test';
import { asIdentity, send } from './helpers.ts';

// Runs after circuit.spec (alphabetical order): its requests must not merge with circuit.spec's.
// The requester fills in no forms: they get a message asking for what is missing and answer it in the same thread.
test('Martín sends a request with no type and completes it by replying to the message from "My requests"', async ({ page }) => {
  await asIdentity(page, 'martin');
  const { requestId: id } = await send(page, { body: 'Hola, necesito ayuda con un contrato nuevo de Rosario' });

  // The reply arrives in the chat: a message asking what he needs.
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-response').filter({ hasText: id }).locator('[data-field="message"]')).toContainText('NDA, contrato con proveedor or revisión de documento');

  // "My requests": says what is missing and lets him reply to Legal's message.
  await page.getByTestId('nav-my-requests').click();
  const card = page.getByTestId(`request-${id}`);
  await expect(card.getByTestId('request-notice')).toContainText('Legal needs: request type');
  await card.getByTestId(`reply-${id}`).click();
  const dialog = page.getByTestId('reply-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('reply-message-legal')).toContainText('Type:');
  await dialog.getByTestId('reply-text').fill('Es un NDA');
  await dialog.getByTestId('reply-send').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('message-global')).toHaveText(`Reply sent: ${id}`);

  // With the type, the NDA asks for counterparty and purpose: the draft has one line per field.
  await expect(card.locator('[data-field="missing"]')).toHaveText('counterparty, purpose');
  await card.getByTestId(`reply-${id}`).click();
  await expect(dialog.getByTestId('reply-message-legal')).toContainText('- Contraparte:');
  await expect(dialog.getByTestId('reply-text')).toHaveValue('Contraparte: \nPropósito: ');
  await dialog.getByTestId('reply-text').fill('Contraparte: Gamma SA\nPropósito: abrir la oficina de Rosario');
  await dialog.getByTestId('reply-send').click();
  await expect(dialog).toBeHidden();

  await expect(card.locator('[data-field="status"]')).toHaveText('In template');
  await expect(card.locator('[data-field="missing"]')).toHaveText('Nothing');
  await expect(card.getByTestId('request-notice')).toHaveCount(0);

  // The chat keeps both data requests, and nothing is left to answer.
  await page.getByTestId('nav-simulator').click();
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-response').filter({ hasText: 'we need' })).toHaveCount(2);
  await expect(page.getByTestId('chat-replying')).toHaveCount(0);
});

test('an unanswered data request stays pending', async ({ page }) => {
  await asIdentity(page, 'ana');
  const { requestId: id } = await send(page, { body: 'Necesito un acuerdo de confidencialidad, proyecto Faro' });
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-response').filter({ hasText: id })).toContainText('- Contraparte:');
  // While unanswered, the chat is ready to reply to that request.
  await expect(page.getByTestId('chat-replying')).toHaveText(`Replying to ${id}`);
});

test('Sofía answers in the same chat, without opening "My requests", and the request is completed', async ({ page }) => {
  await asIdentity(page, 'sofia');
  const { requestId: id } = await send(page, { body: 'Necesito un acuerdo de confidencialidad, proyecto Norte' });
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-replying')).toHaveText(`Replying to ${id}`);
  await page.getByTestId('chat-text').fill('Contraparte: Delta SA\nPropósito: compartir planos del proyecto Norte');
  await page.getByTestId('chat-text-send').click();
  await expect(page.getByTestId('chat-sent')).toHaveCount(2);
  await expect(page.getByTestId('chat-sent').last()).toContainText('Contraparte: Delta SA');
  // Nothing is missing now: nothing is left to answer and Legal says it took the request.
  await expect(page.getByTestId('chat-replying')).toHaveCount(0);
  await expect(page.getByTestId('chat-response').last()).toContainText(`${id} is in template.`);
  await page.getByTestId('nav-my-requests').click();
  await expect(page.getByTestId(`request-${id}`).locator('[data-field="status"]')).toHaveText('In template');
});

test('Diego asks by email, gets the reply in that thread and answers from the same email', async ({ page }) => {
  await asIdentity(page, 'diego');
  const { requestId: id } = await send(page, { channel: 'email', subject: 'Contrato limpieza', body: 'Necesito un contrato de servicio de limpieza de oficinas' });
  const thread = page.getByTestId(`email-thread-${id}`);
  await expect(thread).toContainText('Contrato limpieza');
  await expect(thread).toHaveAttribute('aria-current', 'true');
  const open = page.getByTestId('email-open');
  await expect(open.getByTestId('email-sent')).toContainText('limpieza de oficinas');
  await expect(open.getByTestId('email-response')).toContainText('Legal <legales@empresa.test>');
  await expect(open.getByTestId('email-response')).toContainText('we need');
  await page.getByTestId('email-text').fill('Contraparte: Limpiezas Oeste SRL\nObjeto del servicio: limpieza semanal\nPlazo: 12 meses\nPropósito: mantener las oficinas');
  await page.getByTestId('email-text-send').click();
  await expect(open.getByTestId('email-sent')).toHaveCount(2);
  await page.getByTestId('nav-my-requests').click();
  await expect(page.getByTestId(`request-${id}`).locator('[data-field="missing"]')).toHaveText('Nothing');
});
