import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { asIdentity, send } from './helpers.ts';

// Runs after response.spec (alphabetical order). Its own counterparties so it does not merge with other requests.

test('Sofía attaches a document from the simulator and whoever takes the request downloads it in Legal', async ({ page }) => {
  await asIdentity(page, 'sofia');
  await page.getByTestId('sim-attachments').setInputFiles({ name: 'contract-kappa.txt', mimeType: 'text/plain', buffer: Buffer.from('fictitious Kappa contract') });
  await expect(page.getByTestId('attachment-chosen')).toHaveText('contract-kappa.txt');
  const { requestId: id } = await send(page, { channel: 'email', subject: 'Revisión Kappa', body: 'Necesito revisar este contrato.\nContraparte: Kappa SRL\nPropósito: renovar el mantenimiento' });
  await expect(page.getByTestId('attachment-chosen')).toHaveCount(0);
  // Her email shows what she sent, with the attachment.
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
  expect(await readFile(await download.path(), 'utf8')).toBe('fictitious Kappa contract');
});

test('the demo inbox says which case each file is, and what was sent shows in its sender\'s mailbox', async ({ page }) => {
  await asIdentity(page, 'martin');
  const option = page.getByTestId('demo-file').locator('option[value="chat/c04.json"]');
  await expect(option).toHaveText('Incomplete NDA by chat · chat/c04.json');
  await page.getByTestId('demo-file').selectOption('chat/c04.json');
  await page.getByTestId('demo-send').click();
  await expect(page.getByTestId('demo-result')).toContainText('1 processed');
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-sent').filter({ hasText: 'Necesito un NDA, ¿me ayudan?' })).toHaveCount(1);
});

test('Diego answers a data request without the data and Legal asks again in the same email', async ({ page }) => {
  await asIdentity(page, 'diego');
  const { requestId: id } = await send(page, { channel: 'email', subject: 'Consulta Lambda', body: 'Hola, necesito ayuda con algo de Lambda' });
  // The inbox is reread after the ID shows: until then the open email is Diego's previous thread.
  await expect(page.getByTestId(`email-thread-${id}`)).toHaveAttribute('aria-current', 'true');
  const open = page.getByTestId('email-open');
  await expect(open.getByTestId('email-response')).toContainText('Type:');
  await page.getByTestId('email-text').fill('Es un contrato');
  await page.getByTestId('email-text-send').click();
  await expect(open.getByTestId('email-response')).toHaveCount(2);
  await expect(open.getByTestId('email-response').last()).toContainText(`We got your reply, but to move forward with ${id} we still need:`);
  // Now with the type, it moves on.
  await page.getByTestId('email-text').fill('Es un NDA.\nContraparte: Lambda SA\nPropósito: evaluar una alianza');
  await page.getByTestId('email-text-send').click();
  await expect(open.getByTestId('email-response').last()).toContainText(`${id} is in template.`);
});
