import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { T_INC, T_RESP, asIdentity, send, tabs, noContent, textOutsideDetail } from './helpers.ts';

// Serial y sin IDs fijos: cada paso lee el ID que muestra la pantalla.
test.describe.configure({ mode: 'serial' });

let id = '';
let message = '';

test('Laura manda T-INC, recibe en su chat el pedido de datos, ve su pedido incompleto y lo completa respondiendo en el hilo', async ({ page }) => {
  await asIdentity(page, 'laura');
  // Sin «Avisos»: el solicitante no usa la plataforma para enterarse, le responden al chat o al correo.
  await tabs(page, ['simulator', 'my-requests']);
  ({ requestId: id, message } = await send(page, { body: T_INC }));

  // La bandeja del simulador: su mensaje y la respuesta de Legales en el mismo chat.
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-sent')).toHaveText(new RegExp(T_INC));
  const asks = page.getByTestId('chat-response').filter({ hasText: id });
  await expect(asks.locator('[data-field="message"]')).toContainText(`Para avanzar con ${id} nos falta:`);
  await expect(asks.locator('[data-field="message"]')).toContainText('Propósito:');
  await page.getByTestId('inbox-email').click();
  await expect(page.getByTestId('email-empty')).toHaveText('Sin correos');

  await page.getByTestId('nav-my-requests').click();
  const card = page.getByTestId(`request-${id}`);
  await expect(card.locator('[data-field="status"]')).toHaveText('Incompleto');
  await expect(card.locator('[data-field="missing"]')).toHaveText('contraparte, propósito');

  const resp = await send(page, { body: T_RESP, repliesTo: message });
  expect(resp.requestId).toBe(id);
  // Lo que Laura escribió lo muestra su propia bandeja (lo recuerda el navegador); el resto de la app no lo trae.
  await page.getByTestId('nav-my-requests').click();
  await noContent(page);
  await expect(page.getByTestId(`request-${id}`).locator('[data-field="status"]')).toHaveText('En plantilla');
  await expect(page.getByTestId(`request-${id}`).locator('[data-field="missing"]')).toHaveText('Nada');
  await noContent(page);
});

test('Pablo no ve colas ni el pedido de Carla: solo lo asignado a él, sin contenido', async ({ page }) => {
  await asIdentity(page, 'pablo');
  await tabs(page, ['simulator', 'my-requests', 'legal']);
  await page.getByTestId('nav-legal').click();
  await expect(page.getByTestId('legal-mine').getByTestId('empty-mine')).toHaveText('Sin pedidos asignados');
  await expect(page.locator('[data-testid^="queue-"]')).toHaveCount(0);
  await expect(page.getByTestId(`row-${id}`)).toHaveCount(0);
  await expect(page.getByTestId('legal-incomplete').getByTestId('empty-incomplete')).toHaveText('No hay pedidos');
  await noContent(page);
});

test('Nadie ve «Tomar»: tomar por request da 400 json_invalido', async ({ page }) => {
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

test('Carla ya lo tiene asignado: sube un archivo ficticio, ve «Acme SA» en el detalle, marca listo y lo entrega', async ({ page }) => {
  await asIdentity(page, 'carla');
  await page.getByTestId('nav-legal').click();
  const mine = page.getByTestId('legal-mine').getByTestId(`row-${id}`);
  await expect(mine).toBeVisible();
  await expect(mine.locator('[data-action="take"]')).toHaveCount(0);

  // Elegir el archivo ya lo sube: el botón «Versión» solo abre el selector.
  await mine.getByTestId(`file-${id}`).setInputFiles({ name: 'borrador.txt', mimeType: 'text/plain', buffer: Buffer.from('borrador ficticio') });
  await expect(page.getByTestId('message-global')).toHaveText('Versión 1');

  await page.getByTestId('legal-mine').getByTestId(`row-${id}`).locator('[data-action="see"]').click();
  const detail = page.getByTestId('detail');
  await expect(detail).toContainText('Acme SA');
  await expect(detail).toContainText('evaluar integracion');
  await expect(detail.locator('[data-field="versions"]')).toContainText('Versión 1');
  // Fuera del detalle no hay contenido.
  const outside = await textOutsideDetail(page);
  expect(outside).not.toContain('Acme SA');
  expect(outside).not.toContain('evaluar integracion');
  // El detalle se abre encima de todo y se cierra con Escape.
  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);

  await page.getByTestId('legal-mine').getByTestId(`row-${id}`).locator('[data-action="mark_ready"]').click();
  await expect(page.getByTestId('column-ready_for_delivery').getByTestId(`row-${id}`)).toBeVisible();
  const deliver = page.getByTestId('legal-mine').getByTestId(`row-${id}`).locator('[data-action="complete"]');
  await expect(deliver).toHaveText('Entregar');
  await deliver.click();
  await expect(page.getByTestId('column-completed').getByTestId(`row-${id}`)).toBeVisible();
});

test('Pablo abre el pedido por ID: ve el estado pero no «Acme SA» ni versiones', async ({ page }) => {
  await asIdentity(page, 'pablo');
  await page.getByTestId('nav-legal').click();
  await page.getByTestId('legal-open-id').fill(id);
  await page.getByTestId('legal-open').click();
  const detail = page.getByTestId('detail');
  await expect(detail).toContainText(id);
  await expect(detail.locator('[data-field="status"]')).toHaveText('Completado');
  await expect(detail.locator('[data-field="assignee"]')).toHaveText('Carla Ríos');
  await expect(detail.locator('[data-field="versions"]')).toHaveCount(0);
  await expect(detail.locator('[data-field="content"]')).toHaveCount(0);
  await expect(detail).not.toContainText('Acme SA');
  await noContent(page);
});

test('Laura ve «Completado» y «Carla Ríos» sin «Acme SA», y recibe el documento como respuesta en su chat', async ({ page }) => {
  await asIdentity(page, 'laura');
  await page.getByTestId('nav-my-requests').click();
  const card = page.getByTestId(`request-${id}`);
  await expect(card.locator('[data-field="status"]')).toHaveText('Completado');
  await expect(card.locator('[data-field="assignee"]')).toHaveText('Carla Ríos');
  await noContent(page);

  // La entrega es la respuesta de Legales en el mismo chat, con la versión vigente adjunta.
  await page.getByTestId('nav-simulator').click();
  await page.getByTestId('inbox-chat').click();
  await expect(page.getByTestId('chat-response')).toHaveCount(3);
  // Su buzón muestra lo que ella misma escribió (es su chat); fuera de la bandeja, la app sigue sin contenido.
  await expect(page.getByTestId('chat-sent').filter({ hasText: T_RESP })).toHaveCount(1);
  const delivery = page.getByTestId('chat-response').filter({ hasText: `Va adjunto ${id}-v1.` });
  await expect(delivery.locator('[data-field="attachment"]')).toContainText(`${id}-v1`);
  const [fromChat] = await Promise.all([page.waitForEvent('download'), delivery.getByTestId(`download-${id}`).click()]);
  expect(fromChat.suggestedFilename()).toBe(`${id}-v1`);
  expect(await readFile(await fromChat.path(), 'utf8')).toBe('borrador ficticio');

  // También desde «Mis pedidos».
  await page.getByTestId('nav-my-requests').click();
  const [fromCard] = await Promise.all([page.waitForEvent('download'), card.getByTestId(`download-${id}`).click()]);
  expect(fromCard.suggestedFilename()).toBe(`${id}-v1`);
});

test('Beto busca el ID y P-9999 y ve «No encontrado» en los dos casos', async ({ page }) => {
  await asIdentity(page, 'beto');
  await tabs(page, ['simulator', 'my-requests']);
  await expect(page.getByTestId('email-empty')).toHaveText('Sin correos');
  await page.getByTestId('nav-my-requests').click();
  await expect(page.getByTestId('my-requests-empty')).toHaveText('Sin pedidos');
  for (const searched of [id, 'P-9999']) {
    await page.getByTestId('search-id').fill(searched);
    await page.getByTestId('search-send').click();
    await expect(page.getByTestId('search-result')).toHaveText('No encontrado');
  }
  await noContent(page);
});

test('Irene ve la subsecuencia de auditoría, las métricas y la bandeja completa', async ({ page }) => {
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
  expect(i, `subsecuencia incompleta: ${actions.join(' ')}`).toBe(expected.length);
  await expect(page.locator('[data-testid="entry"]').filter({ hasText: 'Carla Ríos' }).first()).toBeVisible();

  await page.getByTestId('nav-metrics').click();
  await expect(page.locator('[data-indicator="completedByPersonWeek"]')).toContainText('Carla Ríos');
  await expect(page.locator('[data-indicator="deniedAccesses"]')).not.toContainText('0 de');
  await expect(page.locator('[data-indicator="incompleteAtEntry"]')).not.toContainText('0 de');

  await page.getByTestId('nav-notices').click();
  const notices = page.getByTestId('notice');
  await expect(notices).toHaveCount(3);
  await expect(notices.first().locator('[data-field="to"]')).toHaveText('laura.gomez@empresa.test');
  await noContent(page);
});

test('Diego manda T-DUP-1 y T-DUP-2: el mismo ID, una sola tarjeta y el aviso de que ya existía', async ({ page }) => {
  await asIdentity(page, 'diego');
  const a = await send(page, { channel: 'email', subject: 'NDA Beta SRL', body: 'Necesito un NDA con Beta SRL para evaluar distribucion' });
  const b = await send(page, { channel: 'chat', body: 'Necesito un NDA con Beta SRL para evaluar distribucion por favor' });
  expect(b.requestId).toBe(a.requestId);
  // El segundo mensaje no queda en silencio: en el chat le contestan que ya existía y en qué pedido quedó.
  await page.getByTestId('inbox-chat').click();
  const dup = page.getByTestId('chat-response').filter({ hasText: 'Ya teníamos este pedido' });
  await expect(dup).toHaveCount(1);
  await expect(dup.locator('[data-field="message"]')).toContainText(`Ya teníamos este pedido como ${a.requestId}.`);
  // El correo original sigue en su propio hilo, con el asunto que escribió.
  await page.getByTestId('inbox-email').click();
  await expect(page.getByTestId(`email-thread-${a.requestId}`)).toContainText('NDA Beta SRL');

  await page.getByTestId('nav-my-requests').click();
  await expect(page.locator('[data-testid^="request-"]')).toHaveCount(1);
  await expect(page.getByTestId(`request-${a.requestId}`)).toBeVisible();
});

test('Las rutas directas dan 404 a quien no corresponde: Laura, Beto e Irene', async ({ page }) => {
  for (const u of ['laura', 'beto', 'irene']) {
    const h = { 'X-User': u };
    expect((await page.request.get('/api/legal/board', { headers: h })).status(), `${u} tablero`).toBe(404);
    expect((await page.request.post('/api/legal/actions', { headers: h, data: { commandId: `e2e-${u}`, type: 'take', requestId: id } })).status(), `${u} acciones`).toBe(404);
    expect((await page.request.get('/api/audit', { headers: h })).status(), `${u} auditoria`).toBe(u === 'irene' ? 200 : 404);
  }
  for (const u of ['beto', 'irene']) {
    expect((await page.request.get(`/requests/${id}`, { headers: { 'X-User': u } })).status(), `${u} pedido`).toBe(404);
  }
  expect((await page.request.get('/api/my-requests')).status()).toBe(404);
});
