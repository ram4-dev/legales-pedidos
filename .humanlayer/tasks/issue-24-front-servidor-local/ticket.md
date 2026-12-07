# #24 Front y servidor local · flujo de punta a punta del circuito con datos ficticios

## Problema
Aunque existan todos los módulos, el circuito no se puede ver ni probar de punta a punta: hoy solo hay CLIs (`npm start`, `npm run recibir`). Ni el dueño ni Legales pueden recorrer el flujo completo («llega un pedido → se completa → se trabaja → el solicitante consulta el estado») ni comprobar a simple vista que quien no corresponde no ve nada.

## Resultado esperado
Un front web local y el servidor que conecta todos los módulos. Arranca con un solo comando y usa solo datos ficticios:

- **Simulador de entrada:** mandar un mail o un chat ficticio a `legales@` o al canal (escrito a mano o elegido de la bandeja de demo), y cargar la bandeja de demo entera. Los mensajes pasan por el Intake real (`procesarNuevos`).
- **Selector de identidad simulada:** solicitante, cada persona de Legales u otro empleado. Ninguna decisión de permisos se toma en el front: todo pasa por el servidor y la API de permisos (#22).
- **Vista de Legales:** pedidos incompletos con lo que les falta, colas por ruta, tomar un pedido de la cola de mi tarea, escalar, subir una versión al repositorio ficticio y completar (#21).
- **Vista del solicitante:** «mis pedidos» y su estado a través de `GET /pedidos/{id}/estado`. Pedir el pedido de otro muestra «no encontrado», igual que un ID inexistente.
- **Bandeja de salida de notificaciones, auditoría y métricas** (#23).

## Criterios de aceptación
- [ ] Un comando documentado levanta el servidor y el front en local. Sin servicios externos, sin login real y sin despliegue.
- [ ] Test E2E en navegador (por ejemplo, Playwright con su propio Chromium) que recorre el flujo completo:
  1. Se manda un pedido incompleto. Llega el aviso de que faltan datos. Se responde en el hilo y el pedido se completa y entra a la cola de su ruta.
  2. Una persona de Legales lo toma, sube una versión y lo completa.
  3. El solicitante ve el estado y quién lo tomó, sin contenido.
  4. Otro empleado recibe «no encontrado».
  5. La auditoría y las métricas reflejan esos pasos.
- [ ] Un pedido repetido por chat se fusiona con el mismo ID, y el front lo muestra como un solo pedido.
- [ ] Ninguna pantalla muestra contenido a quien la tabla «Qué ve cada uno» de `docs/decisiones.md` no le permite verlo: el E2E lo verifica con cada rol.
- [ ] La interfaz funciona en un ancho de teléfono y en uno de escritorio.
- [ ] El README raíz explica cómo levantarlo y cómo recorrer el flujo, y su sección de estado y piezas queda actualizada (hoy dice que el código todavía no está).
- [ ] Los comandos de verificación del perfil pasan, incluido el E2E nuevo.

## Módulos y estado
- Es dueño de `front/` y del servidor local que conecta los módulos (rutas HTTP y armado de dependencias).
- No reimplementa reglas: usa el Intake, el Gestor (#21), la API de permisos (#22) y los módulos transversales (#23) a través de sus interfaces del contrato (#20).

## Contexto
- Cómo se ve el circuito: `docs/diagrama/legales-circuito.png` y `docs/decisiones.md`.
- Bandeja de demo: `intake/fixtures/bandeja-demo`.
- El conector real de Gmail queda afuera de este flujo: la entrada se simula desde el front.

Depende de: #21, #22, #23

