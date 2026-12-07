import { test, expect } from '@playwright/test';
import { comoIdentidad, mandar } from './ayudas.ts';

// Corre último (orden alfabético): sus pedidos no tienen que fusionarse con los de circuito.spec.
// El solicitante no completa formularios: recibe un mensaje que pide lo que falta y lo responde en el mismo hilo.
test('Martín manda un pedido sin tipo y lo completa respondiendo el mensaje desde «Mis pedidos»', async ({ page }) => {
  await comoIdentidad(page, 'martin');
  const { pedidoId: id } = await mandar(page, { cuerpo: 'Hola, necesito ayuda con un contrato nuevo de Rosario' });

  // La respuesta llega al chat: un mensaje que pregunta qué necesita.
  await page.getByTestId('bandeja-chat').click();
  await expect(page.getByTestId('chat-respuesta').filter({ hasText: id }).locator('[data-campo="mensaje"]')).toContainText('NDA, contrato con proveedor o revisión de documento');

  // «Mis pedidos»: dice qué falta y deja responder el mensaje de Legales.
  await page.getByTestId('nav-mis-pedidos').click();
  const tarjeta = page.getByTestId(`pedido-${id}`);
  await expect(tarjeta.getByTestId('pedido-aviso')).toContainText('Legales necesita: tipo de pedido');
  await tarjeta.getByTestId(`responder-${id}`).click();
  const dialogo = page.getByTestId('responder-dialogo');
  await expect(dialogo).toBeVisible();
  await expect(dialogo.getByTestId('responder-mensaje-legales')).toContainText('Qué es:');
  await dialogo.getByTestId('responder-texto').fill('Es un NDA');
  await dialogo.getByTestId('responder-enviar').click();
  await expect(dialogo).toBeHidden();
  await expect(page.getByTestId('mensaje-global')).toHaveText(`Respuesta enviada: ${id}`);

  // Con el tipo, el NDA pide contraparte y propósito: el borrador trae una línea por dato.
  await expect(tarjeta.locator('[data-campo="falta"]')).toHaveText('contraparte, propósito');
  await tarjeta.getByTestId(`responder-${id}`).click();
  await expect(dialogo.getByTestId('responder-mensaje-legales')).toContainText('- Contraparte:');
  await expect(dialogo.getByTestId('responder-texto')).toHaveValue('Contraparte: \nPropósito: ');
  await dialogo.getByTestId('responder-texto').fill('Contraparte: Gamma SA\nPropósito: abrir la oficina de Rosario');
  await dialogo.getByTestId('responder-enviar').click();
  await expect(dialogo).toBeHidden();

  await expect(tarjeta.locator('[data-campo="estado"]')).toHaveText('En plantilla');
  await expect(tarjeta.locator('[data-campo="falta"]')).toHaveText('Nada');
  await expect(tarjeta.getByTestId('pedido-aviso')).toHaveCount(0);

  // En el chat quedan los dos pedidos de datos, y nada pendiente de responder.
  await page.getByTestId('nav-simulador').click();
  await page.getByTestId('bandeja-chat').click();
  await expect(page.getByTestId('chat-respuesta').filter({ hasText: 'nos falta' })).toHaveCount(2);
  await expect(page.getByTestId('chat-respondiendo')).toHaveCount(0);
});

test('un pedido de datos sin responder sigue pendiente', async ({ page }) => {
  await comoIdentidad(page, 'ana');
  const { pedidoId: id } = await mandar(page, { cuerpo: 'Necesito un acuerdo de confidencialidad, proyecto Faro' });
  await page.getByTestId('bandeja-chat').click();
  await expect(page.getByTestId('chat-respuesta').filter({ hasText: id })).toContainText('- Contraparte:');
  // Sin responder, el chat queda listo para contestar ese pedido.
  await expect(page.getByTestId('chat-respondiendo')).toHaveText(`Respondiendo a ${id}`);
});

test('Sofía contesta en el mismo chat, sin entrar a «Mis pedidos», y el pedido se completa', async ({ page }) => {
  await comoIdentidad(page, 'sofia');
  const { pedidoId: id } = await mandar(page, { cuerpo: 'Necesito un acuerdo de confidencialidad, proyecto Norte' });
  await page.getByTestId('bandeja-chat').click();
  await expect(page.getByTestId('chat-respondiendo')).toHaveText(`Respondiendo a ${id}`);
  await page.getByTestId('chat-texto').fill('Contraparte: Delta SA\nPropósito: compartir planos del proyecto Norte');
  await page.getByTestId('chat-texto-enviar').click();
  await expect(page.getByTestId('chat-enviado')).toHaveCount(2);
  await expect(page.getByTestId('chat-enviado').last()).toContainText('Contraparte: Delta SA');
  // Ya no falta nada: no queda nada por responder y Legales avisa que lo tomó.
  await expect(page.getByTestId('chat-respondiendo')).toHaveCount(0);
  await expect(page.getByTestId('chat-respuesta').last()).toContainText(`${id} está en plantilla.`);
  await page.getByTestId('nav-mis-pedidos').click();
  await expect(page.getByTestId(`pedido-${id}`).locator('[data-campo="estado"]')).toHaveText('En plantilla');
});

test('Diego pide por correo, recibe la respuesta en ese hilo y la contesta desde el mismo correo', async ({ page }) => {
  await comoIdentidad(page, 'diego');
  const { pedidoId: id } = await mandar(page, { canal: 'correo', asunto: 'Contrato limpieza', cuerpo: 'Necesito un contrato de servicio de limpieza de oficinas' });
  const hilo = page.getByTestId(`correo-hilo-${id}`);
  await expect(hilo).toContainText('Contrato limpieza');
  await expect(hilo).toHaveAttribute('aria-current', 'true');
  const abierto = page.getByTestId('correo-abierto');
  await expect(abierto.getByTestId('correo-enviado')).toContainText('limpieza de oficinas');
  await expect(abierto.getByTestId('correo-respuesta')).toContainText('Legales <legales@empresa.test>');
  await expect(abierto.getByTestId('correo-respuesta')).toContainText('nos falta');
  await page.getByTestId('correo-texto').fill('Contraparte: Limpiezas Oeste SRL\nObjeto del servicio: limpieza semanal\nPlazo: 12 meses\nPropósito: mantener las oficinas');
  await page.getByTestId('correo-texto-enviar').click();
  await expect(abierto.getByTestId('correo-enviado')).toHaveCount(2);
  await page.getByTestId('nav-mis-pedidos').click();
  await expect(page.getByTestId(`pedido-${id}`).locator('[data-campo="falta"]')).toHaveText('Nada');
});
