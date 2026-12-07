import { test, expect } from '@playwright/test';
import { comoIdentidad, mandar } from './ayudas.ts';

// Corre último (orden alfabético): sus pedidos no tienen que fusionarse con los de circuito.spec.
// El solicitante no completa formularios: recibe un mensaje que pide lo que falta y lo responde en el mismo hilo.
test('Martín manda un pedido sin tipo y lo completa respondiendo el mensaje desde «Mis pedidos»; los avisos quedan respondidos', async ({ page }) => {
  await comoIdentidad(page, 'martin');
  const { pedidoId: id } = await mandar(page, { cuerpo: 'Hola, necesito ayuda con un contrato nuevo de Rosario' });

  // El aviso: un mensaje que pregunta qué necesita.
  await page.getByTestId('nav-avisos').click();
  const aviso = page.getByTestId('aviso').filter({ hasText: id });
  await expect(aviso.locator('[data-campo="faltan"]')).toHaveText('tipo de pedido');
  await aviso.getByText('Ver el mensaje enviado').click();
  await expect(aviso.locator('[data-campo="mensaje"]')).toContainText('un NDA (acuerdo de confidencialidad), un contrato con un proveedor o la revisión de un documento');

  // «Mis pedidos»: dice qué falta y deja responder el mensaje de Legales.
  await page.getByTestId('nav-mis-pedidos').click();
  const tarjeta = page.getByTestId(`pedido-${id}`);
  await expect(tarjeta.getByTestId('pedido-aviso')).toContainText('Legales necesita: tipo de pedido');
  await tarjeta.getByTestId(`responder-${id}`).click();
  const dialogo = page.getByTestId('responder-dialogo');
  await expect(dialogo).toBeVisible();
  await expect(dialogo.getByTestId('responder-mensaje-legales')).toContainText('Qué necesitás');
  await dialogo.getByTestId('responder-texto').fill('Es un NDA');
  await dialogo.getByTestId('responder-enviar').click();
  await expect(dialogo).toBeHidden();
  await expect(page.getByTestId('mensaje-global')).toHaveText(`Respuesta enviada en el hilo de ${id}`);

  // Con el tipo, el NDA pide contraparte y propósito: el borrador trae una línea por dato.
  await expect(tarjeta.locator('[data-campo="falta"]')).toHaveText('contraparte, propósito');
  await tarjeta.getByTestId(`responder-${id}`).click();
  await expect(dialogo.getByTestId('responder-mensaje-legales')).toContainText('- Contraparte: la empresa o persona con quien se firma.');
  await expect(dialogo.getByTestId('responder-texto')).toHaveValue('Contraparte: \nPropósito: ');
  await dialogo.getByTestId('responder-texto').fill('Contraparte: Gamma SA\nPropósito: abrir la oficina de Rosario');
  await dialogo.getByTestId('responder-enviar').click();
  await expect(dialogo).toBeHidden();

  await expect(tarjeta.locator('[data-campo="estado"]')).toHaveText('En plantilla');
  await expect(tarjeta.locator('[data-campo="falta"]')).toHaveText('Nada');
  await expect(tarjeta.getByTestId('pedido-aviso')).toHaveCount(0);

  // Los dos pedidos de datos quedan respondidos; ninguno sigue diciendo «Incompleto».
  await page.getByTestId('nav-avisos').click();
  const pedidosDeDatos = page.getByTestId('aviso').filter({ hasText: id }).filter({ hasText: 'Faltan datos' });
  await expect(pedidosDeDatos).toHaveCount(2);
  for (const a of await pedidosDeDatos.all()) {
    await expect(a.locator('[data-campo="respondido"]')).toHaveText('Respondido');
    await expect(a).not.toContainText('Incompleto');
  }
});

test('un pedido de datos sin responder sigue pendiente', async ({ page }) => {
  await comoIdentidad(page, 'ana');
  const { pedidoId: id } = await mandar(page, { cuerpo: 'Necesito un acuerdo de confidencialidad, proyecto Faro' });
  await page.getByTestId('nav-avisos').click();
  const aviso = page.getByTestId('aviso').filter({ hasText: id });
  await expect(aviso.locator('[data-campo="faltan"]')).toHaveText('contraparte, propósito');
  await expect(aviso.locator('[data-campo="respondido"]')).toHaveCount(0);
  await expect(aviso.locator('[data-campo="estado"]')).toHaveText('Incompleto');
});
