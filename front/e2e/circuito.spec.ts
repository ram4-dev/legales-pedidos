import { test, expect } from '@playwright/test';
import { T_INC, T_RESP, comoIdentidad, mandar, pestañas, sinContenido, textoFueraDelDetalle } from './ayudas.ts';

// Serial y sin IDs fijos: cada paso lee el ID que muestra la pantalla.
test.describe.configure({ mode: 'serial' });

let id = '';
let mensaje = '';

test('Laura manda T-INC, ve el aviso, su pedido incompleto y lo completa respondiendo en el hilo', async ({ page }) => {
  await comoIdentidad(page, 'laura');
  await pestañas(page, ['simulador', 'mis-pedidos', 'avisos']);
  ({ pedidoId: id, mensaje } = await mandar(page, { cuerpo: T_INC }));
  await expect(page.getByTestId('sim-enviados').getByTestId('enviado')).toHaveCount(1);
  await expect(page.getByTestId('sim-enviados')).not.toContainText('NDA');

  await page.getByTestId('nav-avisos').click();
  const aviso = page.getByTestId('aviso').filter({ hasText: id });
  await expect(aviso).toContainText('Faltan datos');
  await expect(aviso).toContainText('contraparte, propósito');

  await page.getByTestId('nav-mis-pedidos').click();
  const tarjeta = page.getByTestId(`pedido-${id}`);
  await expect(tarjeta.locator('[data-campo="estado"]')).toHaveText('Incompleto');
  await expect(tarjeta.locator('[data-campo="falta"]')).toHaveText('contraparte, propósito');

  const resp = await mandar(page, { cuerpo: T_RESP, respondeA: mensaje });
  expect(resp.pedidoId).toBe(id);
  await sinContenido(page);
  await page.getByTestId('nav-mis-pedidos').click();
  await expect(page.getByTestId(`pedido-${id}`).locator('[data-campo="estado"]')).toHaveText('En plantilla');
  await expect(page.getByTestId(`pedido-${id}`).locator('[data-campo="falta"]')).toHaveText('Nada');
  await sinContenido(page);
});

test('Pablo ve el pedido en la cola de plantilla, sin contenido', async ({ page }) => {
  await comoIdentidad(page, 'pablo');
  await pestañas(page, ['simulador', 'mis-pedidos', 'legales', 'avisos']);
  await page.getByTestId('nav-legales').click();
  await expect(page.getByTestId('cola-plantilla')).toContainText(id);
  await expect(page.getByTestId('legales-incompletos').getByTestId('vacio-incompletos')).toHaveText('No hay pedidos');
  await sinContenido(page);
});

test('Julia no ve «Tomar» en la cola de plantilla y su tomar por request da 409 otra_tarea', async ({ page }) => {
  await comoIdentidad(page, 'julia');
  await page.getByTestId('nav-legales').click();
  const fila = page.getByTestId('cola-plantilla').getByTestId(`fila-${id}`);
  await expect(fila).toBeVisible();
  await expect(fila.locator('[data-accion="tomar"]')).toHaveCount(0);
  const r = await page.request.post('/api/legales/acciones', {
    headers: { 'X-User': 'julia' }, data: { requestId: 'e2e-julia', tipo: 'tomar', pedidoId: id },
  });
  expect(r.status()).toBe(409);
  expect(((await r.json()) as { error: string }).error).toBe('otra_tarea');
  await sinContenido(page);
});

test('Carla toma, sube un archivo ficticio, ve «Acme SA» en el detalle, marca listo y completa', async ({ page }) => {
  await comoIdentidad(page, 'carla');
  await page.getByTestId('nav-legales').click();
  await page.getByTestId('cola-plantilla').getByTestId(`fila-${id}`).locator('[data-accion="tomar"]').click();
  const mia = page.getByTestId('legales-mios').getByTestId(`fila-${id}`);
  await expect(mia).toBeVisible();
  await expect(page.getByTestId('cola-plantilla').getByTestId(`fila-${id}`)).toHaveCount(0);

  await mia.getByTestId(`archivo-${id}`).setInputFiles({ name: 'borrador.txt', mimeType: 'text/plain', buffer: Buffer.from('borrador ficticio') });
  await mia.locator('[data-accion="subir"]').click();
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
  await expect(page.getByTestId('legales-mios').getByTestId(`fila-${id}`)).toContainText('Listo para entrega');
  await page.getByTestId('legales-mios').getByTestId(`fila-${id}`).locator('[data-accion="completar"]').click();
  await expect(page.getByTestId('legales-mios').getByTestId(`fila-${id}`)).toContainText('Completado');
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

test('Laura ve «Completado» y «Carla Ríos» sin «Acme SA»', async ({ page }) => {
  await comoIdentidad(page, 'laura');
  await page.getByTestId('nav-mis-pedidos').click();
  const tarjeta = page.getByTestId(`pedido-${id}`);
  await expect(tarjeta.locator('[data-campo="estado"]')).toHaveText('Completado');
  await expect(tarjeta.locator('[data-campo="responsable"]')).toHaveText('Carla Ríos');
  await sinContenido(page);
  await page.getByTestId('nav-avisos').click();
  await expect(page.getByTestId('aviso')).toHaveCount(3);
  await sinContenido(page);
});

test('Beto busca el ID y P-9999 y ve «No encontrado» en los dos casos', async ({ page }) => {
  await comoIdentidad(page, 'beto');
  await pestañas(page, ['simulador', 'mis-pedidos', 'avisos']);
  await page.getByTestId('nav-mis-pedidos').click();
  await expect(page.getByTestId('mis-pedidos-vacio')).toHaveText('Todavía no tenés pedidos');
  for (const buscado of [id, 'P-9999']) {
    await page.getByTestId('buscar-id').fill(buscado);
    await page.getByTestId('buscar-enviar').click();
    await expect(page.getByTestId('buscar-resultado')).toHaveText('No encontrado');
  }
  await page.getByTestId('nav-avisos').click();
  await expect(page.getByTestId('avisos-vacio')).toHaveText('Sin avisos');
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

test('Diego manda T-DUP-1 y T-DUP-2 y ve el mismo ID y una sola tarjeta', async ({ page }) => {
  await comoIdentidad(page, 'diego');
  const a = await mandar(page, { canal: 'correo', asunto: 'NDA Beta SRL', cuerpo: 'Necesito un NDA con Beta SRL para evaluar distribucion' });
  const b = await mandar(page, { canal: 'chat', cuerpo: 'Necesito un NDA con Beta SRL para evaluar distribucion por favor' });
  expect(b.pedidoId).toBe(a.pedidoId);
  await page.getByTestId('nav-mis-pedidos').click();
  await expect(page.locator('[data-testid^="pedido-"]')).toHaveCount(1);
  await expect(page.getByTestId(`pedido-${a.pedidoId}`)).toBeVisible();
  await sinContenido(page);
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
