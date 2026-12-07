import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { T_INC, T_RESP, comoIdentidad, mandar, pestañas, sinContenido, textoFueraDelDetalle } from './ayudas.ts';

// Serial y sin IDs fijos: cada paso lee el ID que muestra la pantalla.
test.describe.configure({ mode: 'serial' });

let id = '';
let mensaje = '';

test('Laura manda T-INC, recibe en su chat el pedido de datos, ve su pedido incompleto y lo completa respondiendo en el hilo', async ({ page }) => {
  await comoIdentidad(page, 'laura');
  // Sin «Avisos»: el solicitante no usa la plataforma para enterarse, le responden al chat o al correo.
  await pestañas(page, ['simulador', 'mis-pedidos']);
  ({ pedidoId: id, mensaje } = await mandar(page, { cuerpo: T_INC }));

  // La bandeja del simulador: su mensaje y la respuesta de Legales en el mismo chat.
  await page.getByTestId('bandeja-chat').click();
  await expect(page.getByTestId('chat-enviado')).toHaveText(new RegExp(T_INC));
  const pide = page.getByTestId('chat-respuesta').filter({ hasText: id });
  await expect(pide.locator('[data-campo="mensaje"]')).toContainText(`Para avanzar con ${id} nos falta:`);
  await expect(pide.locator('[data-campo="mensaje"]')).toContainText('Propósito:');
  await page.getByTestId('bandeja-correo').click();
  await expect(page.getByTestId('correo-vacio')).toHaveText('Sin correos');

  await page.getByTestId('nav-mis-pedidos').click();
  const tarjeta = page.getByTestId(`pedido-${id}`);
  await expect(tarjeta.locator('[data-campo="estado"]')).toHaveText('Incompleto');
  await expect(tarjeta.locator('[data-campo="falta"]')).toHaveText('contraparte, propósito');

  const resp = await mandar(page, { cuerpo: T_RESP, respondeA: mensaje });
  expect(resp.pedidoId).toBe(id);
  // Lo que Laura escribió lo muestra su propia bandeja (lo recuerda el navegador); el resto de la app no lo trae.
  await page.getByTestId('nav-mis-pedidos').click();
  await sinContenido(page);
  await expect(page.getByTestId(`pedido-${id}`).locator('[data-campo="estado"]')).toHaveText('En plantilla');
  await expect(page.getByTestId(`pedido-${id}`).locator('[data-campo="falta"]')).toHaveText('Nada');
  await sinContenido(page);
});

test('Pablo no ve colas ni el pedido de Carla: solo lo asignado a él, sin contenido', async ({ page }) => {
  await comoIdentidad(page, 'pablo');
  await pestañas(page, ['simulador', 'mis-pedidos', 'legales']);
  await page.getByTestId('nav-legales').click();
  await expect(page.getByTestId('legales-mios').getByTestId('vacio-mios')).toHaveText('Sin pedidos asignados');
  await expect(page.locator('[data-testid^="cola-"]')).toHaveCount(0);
  await expect(page.getByTestId(`fila-${id}`)).toHaveCount(0);
  await expect(page.getByTestId('legales-incompletos').getByTestId('vacio-incompletos')).toHaveText('No hay pedidos');
  await sinContenido(page);
});

test('Nadie ve «Tomar»: tomar por request da 400 json_invalido', async ({ page }) => {
  await comoIdentidad(page, 'julia');
  await page.getByTestId('nav-legales').click();
  await expect(page.locator('[data-accion="tomar"]')).toHaveCount(0);
  for (const u of ['julia', 'carla']) {
    const r = await page.request.post('/api/legales/acciones', {
      headers: { 'X-User': u }, data: { requestId: `e2e-${u}`, tipo: 'tomar', pedidoId: id },
    });
    expect(r.status(), u).toBe(400);
  }
  await sinContenido(page);
});

test('Carla ya lo tiene asignado: sube un archivo ficticio, ve «Acme SA» en el detalle, marca listo y lo entrega', async ({ page }) => {
  await comoIdentidad(page, 'carla');
  await page.getByTestId('nav-legales').click();
  const mia = page.getByTestId('legales-mios').getByTestId(`fila-${id}`);
  await expect(mia).toBeVisible();
  await expect(mia.locator('[data-accion="tomar"]')).toHaveCount(0);

  // Elegir el archivo ya lo sube: el botón «Versión» solo abre el selector.
  await mia.getByTestId(`archivo-${id}`).setInputFiles({ name: 'borrador.txt', mimeType: 'text/plain', buffer: Buffer.from('borrador ficticio') });
  await expect(page.getByTestId('mensaje-global')).toHaveText('Versión 1');

  await page.getByTestId('legales-mios').getByTestId(`fila-${id}`).locator('[data-accion="ver"]').click();
  const detalle = page.getByTestId('detalle');
  await expect(detalle).toContainText('Acme SA');
  await expect(detalle).toContainText('evaluar integracion');
  await expect(detalle.locator('[data-campo="versiones"]')).toContainText('Versión 1');
  // Fuera del detalle no hay contenido.
  const fuera = await textoFueraDelDetalle(page);
  expect(fuera).not.toContain('Acme SA');
  expect(fuera).not.toContain('evaluar integracion');
  // El detalle se abre encima de todo y se cierra con Escape.
  await page.keyboard.press('Escape');
  await expect(detalle).toHaveCount(0);

  await page.getByTestId('legales-mios').getByTestId(`fila-${id}`).locator('[data-accion="marcar_listo"]').click();
  await expect(page.getByTestId('columna-listo_para_entrega').getByTestId(`fila-${id}`)).toBeVisible();
  const entregar = page.getByTestId('legales-mios').getByTestId(`fila-${id}`).locator('[data-accion="completar"]');
  await expect(entregar).toHaveText('Entregar');
  await entregar.click();
  await expect(page.getByTestId('columna-completado').getByTestId(`fila-${id}`)).toBeVisible();
});

test('Pablo abre el pedido por ID: ve el estado pero no «Acme SA» ni versiones', async ({ page }) => {
  await comoIdentidad(page, 'pablo');
  await page.getByTestId('nav-legales').click();
  await page.getByTestId('legales-abrir-id').fill(id);
  await page.getByTestId('legales-abrir').click();
  const detalle = page.getByTestId('detalle');
  await expect(detalle).toContainText(id);
  await expect(detalle.locator('[data-campo="estado"]')).toHaveText('Completado');
  await expect(detalle.locator('[data-campo="responsable"]')).toHaveText('Carla Ríos');
  await expect(detalle.locator('[data-campo="versiones"]')).toHaveCount(0);
  await expect(detalle.locator('[data-campo="contenido"]')).toHaveCount(0);
  await expect(detalle).not.toContainText('Acme SA');
  await sinContenido(page);
});

test('Laura ve «Completado» y «Carla Ríos» sin «Acme SA», y recibe el documento como respuesta en su chat', async ({ page }) => {
  await comoIdentidad(page, 'laura');
  await page.getByTestId('nav-mis-pedidos').click();
  const tarjeta = page.getByTestId(`pedido-${id}`);
  await expect(tarjeta.locator('[data-campo="estado"]')).toHaveText('Completado');
  await expect(tarjeta.locator('[data-campo="responsable"]')).toHaveText('Carla Ríos');
  await sinContenido(page);

  // La entrega es la respuesta de Legales en el mismo chat, con la versión vigente adjunta.
  await page.getByTestId('nav-simulador').click();
  await page.getByTestId('bandeja-chat').click();
  await expect(page.getByTestId('chat-respuesta')).toHaveCount(3);
  // Su buzón muestra lo que ella misma escribió (es su chat); fuera de la bandeja, la app sigue sin contenido.
  await expect(page.getByTestId('chat-enviado').filter({ hasText: T_RESP })).toHaveCount(1);
  const entrega = page.getByTestId('chat-respuesta').filter({ hasText: `Va adjunto ${id}-v1.` });
  await expect(entrega.locator('[data-campo="adjunto"]')).toContainText(`${id}-v1`);
  const [desdeChat] = await Promise.all([page.waitForEvent('download'), entrega.getByTestId(`descargar-${id}`).click()]);
  expect(desdeChat.suggestedFilename()).toBe(`${id}-v1`);
  expect(await readFile(await desdeChat.path(), 'utf8')).toBe('borrador ficticio');

  // También desde «Mis pedidos».
  await page.getByTestId('nav-mis-pedidos').click();
  const [desdeTarjeta] = await Promise.all([page.waitForEvent('download'), tarjeta.getByTestId(`descargar-${id}`).click()]);
  expect(desdeTarjeta.suggestedFilename()).toBe(`${id}-v1`);
});

test('Beto busca el ID y P-9999 y ve «No encontrado» en los dos casos', async ({ page }) => {
  await comoIdentidad(page, 'beto');
  await pestañas(page, ['simulador', 'mis-pedidos']);
  await expect(page.getByTestId('correo-vacio')).toHaveText('Sin correos');
  await page.getByTestId('nav-mis-pedidos').click();
  await expect(page.getByTestId('mis-pedidos-vacio')).toHaveText('Sin pedidos');
  for (const buscado of [id, 'P-9999']) {
    await page.getByTestId('buscar-id').fill(buscado);
    await page.getByTestId('buscar-enviar').click();
    await expect(page.getByTestId('buscar-resultado')).toHaveText('No encontrado');
  }
  await sinContenido(page);
});

test('Irene ve la subsecuencia de auditoría, las métricas y la bandeja completa', async ({ page }) => {
  await comoIdentidad(page, 'irene');
  await pestañas(page, ['simulador', 'mis-pedidos', 'avisos', 'auditoria', 'metricas']);

  await page.getByTestId('nav-auditoria').click();
  await page.getByTestId('auditoria-filtro').fill(id);
  await page.getByTestId('auditoria-aplicar').click();
  await expect(page.getByTestId('auditoria').getByTestId('entrada').first()).toBeVisible();
  const acciones = await page.locator('[data-testid="entrada"] [data-campo="accion"]').allTextContents();
  const esperadas = [
    'pedido_creado', 'pedido_incompleto', 'mensaje_asociado', 'datos_completados', 'derivado_a_triage',
    'ingresado', 'ruta_asignada', 'tomado', 'version_subida', 'listo', 'completado', 'acceso_permitido', 'acceso_denegado',
  ];
  let i = 0;
  for (const a of acciones) if (a === esperadas[i]) i++;
  expect(i, `subsecuencia incompleta: ${acciones.join(' ')}`).toBe(esperadas.length);
  await expect(page.locator('[data-testid="entrada"]').filter({ hasText: 'Carla Ríos' }).first()).toBeVisible();

  await page.getByTestId('nav-metricas').click();
  await expect(page.locator('[data-indicador="completadosPorPersonaSemana"]')).toContainText('Carla Ríos');
  await expect(page.locator('[data-indicador="accesosDenegados"]')).not.toContainText('0 de');
  await expect(page.locator('[data-indicador="incompletosAlIngresar"]')).not.toContainText('0 de');

  await page.getByTestId('nav-avisos').click();
  const avisos = page.getByTestId('aviso');
  await expect(avisos).toHaveCount(3);
  await expect(avisos.first().locator('[data-campo="para"]')).toHaveText('laura.gomez@empresa.test');
  await sinContenido(page);
});

test('Diego manda T-DUP-1 y T-DUP-2: el mismo ID, una sola tarjeta y el aviso de que ya existía', async ({ page }) => {
  await comoIdentidad(page, 'diego');
  const a = await mandar(page, { canal: 'correo', asunto: 'NDA Beta SRL', cuerpo: 'Necesito un NDA con Beta SRL para evaluar distribucion' });
  const b = await mandar(page, { canal: 'chat', cuerpo: 'Necesito un NDA con Beta SRL para evaluar distribucion por favor' });
  expect(b.pedidoId).toBe(a.pedidoId);
  // El segundo mensaje no queda en silencio: en el chat le contestan que ya existía y en qué pedido quedó.
  await page.getByTestId('bandeja-chat').click();
  const dup = page.getByTestId('chat-respuesta').filter({ hasText: 'Ya teníamos este pedido' });
  await expect(dup).toHaveCount(1);
  await expect(dup.locator('[data-campo="mensaje"]')).toContainText(`Ya teníamos este pedido como ${a.pedidoId}.`);
  // El correo original sigue en su propio hilo, con el asunto que escribió.
  await page.getByTestId('bandeja-correo').click();
  await expect(page.getByTestId(`correo-hilo-${a.pedidoId}`)).toContainText('NDA Beta SRL');

  await page.getByTestId('nav-mis-pedidos').click();
  await expect(page.locator('[data-testid^="pedido-"]')).toHaveCount(1);
  await expect(page.getByTestId(`pedido-${a.pedidoId}`)).toBeVisible();
});

test('Las rutas directas dan 404 a quien no corresponde: Laura, Beto e Irene', async ({ page }) => {
  for (const u of ['laura', 'beto', 'irene']) {
    const h = { 'X-User': u };
    expect((await page.request.get('/api/legales/tablero', { headers: h })).status(), `${u} tablero`).toBe(404);
    expect((await page.request.post('/api/legales/acciones', { headers: h, data: { requestId: `e2e-${u}`, tipo: 'tomar', pedidoId: id } })).status(), `${u} acciones`).toBe(404);
    expect((await page.request.get('/api/auditoria', { headers: h })).status(), `${u} auditoria`).toBe(u === 'irene' ? 200 : 404);
  }
  for (const u of ['beto', 'irene']) {
    expect((await page.request.get(`/pedidos/${id}`, { headers: { 'X-User': u } })).status(), `${u} pedido`).toBe(404);
  }
  expect((await page.request.get('/api/mis-pedidos')).status()).toBe(404);
});
