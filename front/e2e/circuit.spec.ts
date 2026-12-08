import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { T_INC, T_RESP, asIdentity, send, tabs, noContent, textOutsideDetail } from './helpers.ts';

// Serial and with no fixed IDs: each step reads the ID the screen shows.
test.describe.configure({ mode: 'serial' });

let id = '';
let message = '';

test('Laura sends T-INC, gets the data request in her chat, sees her request incomplete and completes it by replying in the thread', async ({ page }) => {
  await asIdentity(page, 'laura');
  // No "Notices": the requester does not use the platform to find out; replies go to their chat or email.
  await tabs(page, ['simulator', 'my-requests']);
  ({ requestId: id, message } = await send(page, { body: T_INC }));

  // The simulator inbox: her message and Legal's reply in the same chat.
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-sent')).toHaveText(new RegExp(T_INC));
  const asks = page.getByTestId('chat-response').filter({ hasText: id });
  await expect(asks.locator('[data-field="message"]')).toContainText(`To move forward with ${id} we need:`);
  await expect(asks.locator('[data-field="message"]')).toContainText('Propósito:');
  await page.getByTestId('inbox-email').click();
  await expect(page.getByTestId('email-empty')).toHaveText('No emails');

  await page.getByTestId('nav-my-requests').click();
  const card = page.getByTestId(`request-${id}`);
  await expect(card.locator('[data-field="status"]')).toHaveText('Incomplete');
  await expect(card.locator('[data-field="missing"]')).toHaveText('counterparty, purpose');

  const resp = await send(page, { body: T_RESP, repliesTo: message });
  expect(resp.requestId).toBe(id);
  // What Laura wrote shows in her own inbox (the browser remembers it); the rest of the app does not fetch it.
  await page.getByTestId('nav-my-requests').click();
  await noContent(page);
  await expect(page.getByTestId(`request-${id}`).locator('[data-field="status"]')).toHaveText('In template');
  await expect(page.getByTestId(`request-${id}`).locator('[data-field="missing"]')).toHaveText('Nothing');
  await noContent(page);
});

test("Pablo sees no queues and not Carla's request: only what is assigned to him, with no content", async ({ page }) => {
  await asIdentity(page, 'pablo');
  await tabs(page, ['simulator', 'my-requests', 'legal']);
  await page.getByTestId('nav-legal').click();
  await expect(page.getByTestId('legal-mine').getByTestId('empty-mine')).toHaveText('No assigned requests');
  await expect(page.locator('[data-testid^="queue-"]')).toHaveCount(0);
  await expect(page.getByTestId(`row-${id}`)).toHaveCount(0);
  await expect(page.getByTestId('legal-incomplete').getByTestId('empty-incomplete')).toHaveText('No requests');
  await noContent(page);
});

test('Nobody sees "Take": taking through the API gives 400 invalid_json', async ({ page }) => {
  await asIdentity(page, 'julia');
  await page.getByTestId('nav-legal').click();
  await expect(page.locator('[data-action="take"]')).toHaveCount(0);
  for (const u of ['julia', 'carla']) {
    const r = await page.request.post('/api/legal/actions', {
      headers: { 'X-User': u }, data: { commandId: `e2e-${u}`, type: 'take', requestId: id },
    });
    expect(r.status(), u).toBe(400);
  }
  await noContent(page);
});

test('Carla already has it assigned: she uploads a fictitious file, sees "Acme SA" in the detail, marks it ready and delivers it', async ({ page }) => {
  await asIdentity(page, 'carla');
  await page.getByTestId('nav-legal').click();
  const mine = page.getByTestId('legal-mine').getByTestId(`row-${id}`);
  await expect(mine).toBeVisible();
  await expect(mine.locator('[data-action="take"]')).toHaveCount(0);

  // Choosing the file uploads it: the "Version" button only opens the picker.
  await mine.getByTestId(`file-${id}`).setInputFiles({ name: 'draft.txt', mimeType: 'text/plain', buffer: Buffer.from('fictitious draft') });
  await expect(page.getByTestId('message-global')).toHaveText('Version 1');

  await page.getByTestId('legal-mine').getByTestId(`row-${id}`).locator('[data-action="see"]').click();
  const detail = page.getByTestId('detail');
  await expect(detail).toContainText('Acme SA');
  await expect(detail).toContainText('evaluar integracion');
  await expect(detail.locator('[data-field="versions"]')).toContainText('Version 1');
  // There is no content outside the detail.
  const outside = await textOutsideDetail(page);
  expect(outside).not.toContain('Acme SA');
  expect(outside).not.toContain('evaluar integracion');
  // The detail opens on top of everything and closes with Escape.
  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);

  await page.getByTestId('legal-mine').getByTestId(`row-${id}`).locator('[data-action="mark_ready"]').click();
  await expect(page.getByTestId('column-ready_for_delivery').getByTestId(`row-${id}`)).toBeVisible();
  const deliver = page.getByTestId('legal-mine').getByTestId(`row-${id}`).locator('[data-action="complete"]');
  await expect(deliver).toHaveText('Deliver');
  await deliver.click();
  await expect(page.getByTestId('column-completed').getByTestId(`row-${id}`)).toBeVisible();
});

test('Pablo opens the request by ID: he sees the status but not "Acme SA" or versions', async ({ page }) => {
  await asIdentity(page, 'pablo');
  await page.getByTestId('nav-legal').click();
  await page.getByTestId('legal-open-id').fill(id);
  await page.getByTestId('legal-open').click();
  const detail = page.getByTestId('detail');
  await expect(detail).toContainText(id);
  await expect(detail.locator('[data-field="status"]')).toHaveText('Completed');
  await expect(detail.locator('[data-field="assignee"]')).toHaveText('Carla Ríos');
  await expect(detail.locator('[data-field="versions"]')).toHaveCount(0);
  await expect(detail.locator('[data-field="content"]')).toHaveCount(0);
  await expect(detail).not.toContainText('Acme SA');
  await noContent(page);
});

test('Laura sees "Completed" and "Carla Ríos" without "Acme SA", and gets the document as a reply in her chat', async ({ page }) => {
  await asIdentity(page, 'laura');
  await page.getByTestId('nav-my-requests').click();
  const card = page.getByTestId(`request-${id}`);
  await expect(card.locator('[data-field="status"]')).toHaveText('Completed');
  await expect(card.locator('[data-field="assignee"]')).toHaveText('Carla Ríos');
  await noContent(page);

  // The delivery is Legal's reply in the same chat, with the current version attached.
  await page.getByTestId('nav-simulator').click();
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-response')).toHaveCount(3);
  // Her mailbox shows what she wrote (it is her chat); outside the inbox, the app still has no content.
  await expect(page.getByTestId('chat-sent').filter({ hasText: T_RESP })).toHaveCount(1);
  const delivery = page.getByTestId('chat-response').filter({ hasText: `${id}-v1 is attached.` });
  await expect(delivery.locator('[data-field="attachment"]')).toContainText(`${id}-v1`);
  const [fromChat] = await Promise.all([page.waitForEvent('download'), delivery.getByTestId(`download-${id}`).click()]);
  expect(fromChat.suggestedFilename()).toBe(`${id}-v1`);
  expect(await readFile(await fromChat.path(), 'utf8')).toBe('fictitious draft');

  // Also from "My requests".
  await page.getByTestId('nav-my-requests').click();
  const [fromCard] = await Promise.all([page.waitForEvent('download'), card.getByTestId(`download-${id}`).click()]);
  expect(fromCard.suggestedFilename()).toBe(`${id}-v1`);
});

test('Beto searches the ID and P-9999 and sees "Not found" both times', async ({ page }) => {
  await asIdentity(page, 'beto');
  await tabs(page, ['simulator', 'my-requests']);
  await expect(page.getByTestId('email-empty')).toHaveText('No emails');
  await page.getByTestId('nav-my-requests').click();
  await expect(page.getByTestId('my-requests-empty')).toHaveText('No requests');
  for (const searched of [id, 'P-9999']) {
    await page.getByTestId('search-id').fill(searched);
    await page.getByTestId('search-send').click();
    await expect(page.getByTestId('search-result')).toHaveText('Not found');
  }
  await noContent(page);
});

test('Irene sees the audit subsequence, the metrics and the whole outbox', async ({ page }) => {
  await asIdentity(page, 'irene');
  await tabs(page, ['simulator', 'my-requests', 'notices', 'audit', 'metrics']);

  await page.getByTestId('nav-audit').click();
  await page.getByTestId('audit-filter').fill(id);
  await page.getByTestId('audit-apply').click();
  await expect(page.getByTestId('audit').getByTestId('entry').first()).toBeVisible();
  const actions = await page.locator('[data-testid="entry"] [data-field="action"]').allTextContents();
  const expected = [
    'request_created', 'incomplete_request', 'message_associated', 'data_completed', 'referred_to_triage',
    'entered', 'track_assigned', 'taken', 'version_uploaded', 'ready', 'completed', 'access_allowed', 'access_denied',
  ];
  let i = 0;
  for (const a of actions) if (a === expected[i]) i++;
  expect(i, `incomplete subsequence: ${actions.join(' ')}`).toBe(expected.length);
  await expect(page.locator('[data-testid="entry"]').filter({ hasText: 'Carla Ríos' }).first()).toBeVisible();

  await page.getByTestId('nav-metrics').click();
  await expect(page.locator('[data-indicator="completedByPersonWeek"]')).toContainText('Carla Ríos');
  await expect(page.locator('[data-indicator="deniedAccesses"]')).not.toContainText('0 of');
  await expect(page.locator('[data-indicator="incompleteAtEntry"]')).not.toContainText('0 of');

  await page.getByTestId('nav-notices').click();
  const notices = page.getByTestId('notice');
  await expect(notices).toHaveCount(3);
  await expect(notices.first().locator('[data-field="to"]')).toHaveText('laura.gomez@empresa.test');
  await noContent(page);
});

test('Diego sends T-DUP-1 and T-DUP-2: the same ID, a single card and the notice that it already existed', async ({ page }) => {
  await asIdentity(page, 'diego');
  const a = await send(page, { channel: 'email', subject: 'NDA Beta SRL', body: 'Necesito un NDA con Beta SRL para evaluar distribucion' });
  const b = await send(page, { channel: 'chat', body: 'Necesito un NDA con Beta SRL para evaluar distribucion por favor' });
  expect(b.requestId).toBe(a.requestId);
  // The second message gets an answer: the chat tells him it already existed and which request it joined.
  await page.getByTestId('inbox-chat').click();
  const dup = page.getByTestId('chat-response').filter({ hasText: 'We already had this request' });
  await expect(dup).toHaveCount(1);
  await expect(dup.locator('[data-field="message"]')).toContainText(`We already had this request as ${a.requestId}.`);
  // The original email stays in its own thread, with the subject he wrote.
  await page.getByTestId('inbox-email').click();
  await expect(page.getByTestId(`email-thread-${a.requestId}`)).toContainText('NDA Beta SRL');

  await page.getByTestId('nav-my-requests').click();
  await expect(page.locator('[data-testid^="request-"]')).toHaveCount(1);
  await expect(page.getByTestId(`request-${a.requestId}`)).toBeVisible();
});

test('Direct routes give 404 to whoever has no access: Laura, Beto and Irene', async ({ page }) => {
  for (const u of ['laura', 'beto', 'irene']) {
    const h = { 'X-User': u };
    expect((await page.request.get('/api/legal/board', { headers: h })).status(), `${u} board`).toBe(404);
    expect((await page.request.post('/api/legal/actions', { headers: h, data: { commandId: `e2e-${u}`, type: 'take', requestId: id } })).status(), `${u} actions`).toBe(404);
    expect((await page.request.get('/api/audit', { headers: h })).status(), `${u} audit`).toBe(u === 'irene' ? 200 : 404);
  }
  for (const u of ['beto', 'irene']) {
    expect((await page.request.get(`/requests/${id}`, { headers: { 'X-User': u } })).status(), `${u} request`).toBe(404);
  }
  expect((await page.request.get('/api/my-requests')).status()).toBe(404);
});
