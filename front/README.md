# front

Front y servidor local de #24: un solo proceso de Node que conecta el Intake, el Triage, el Gestor en memoria, la API de permisos, las notificaciones, la auditoría y las métricas, y sirve una interfaz web con una pantalla por rol. Solo datos ficticios `@empresa.test`. Importa el contrato de `../app/src/contrato/index.ts`; no tiene dependencias de runtime.

## Comandos

Desde `front/` (hace falta Node 26 o más nuevo, y `npm ci` hecho también en `intake/`, `app/` y `api-permisos/`):

- `npm ci`
- `npm start`: escucha en `http://127.0.0.1:8024` y imprime `front escuchando en http://127.0.0.1:8024`.
- `npm run typecheck`
- `npm test`: los tests unitarios y el E2E en navegador.
- `npm run test:unit`: solo los tests unitarios (`node --test`).
- `npm run test:e2e`: solo el E2E (Playwright), en 390×844 (teléfono) y 1280×800 (escritorio).

Otro puerto con la variable `PUERTO` (`PUERTO=9000 npm start`). Un `PUERTO` inválido termina con código 1 y la línea `front: PUERTO inválido`. El servidor escucha solo en `127.0.0.1`, porque `X-User` se puede falsificar, y no hace conexiones de red salientes.

El E2E usa el Chromium de `@playwright/test` `1.64.1`. Si falta: `npx playwright install chromium`.

## Todo vive en memoria

Pedidos, mensajes, versiones, avisos, auditoría y métricas están en memoria y se pierden al reiniciar. No hay base de datos ni archivos nuevos.

## Identidad

Es simulada: el selector de arriba elige uno de los 11 usuarios ficticios y el navegador manda su id en la cabecera `X-User`. No hay login ni cookies. El navegador oculta lo que no corresponde, pero quien decide es el servidor: cada ruta responde `404 {"error":"no encontrado"}` ante cualquier denegación.

## Rutas HTTP

| Método y ruta | Qué hace |
|---|---|
| `GET /api/usuarios` | Los 11 usuarios (`id`, `nombre`, `rol`, `tarea?`), sin correo |
| `POST /api/simulador/mensajes` | Manda un mensaje por `correo` o `chat` al Intake real, con `respondeA` opcional (solo mensajes propios) |
| `GET /api/simulador/enviados` | Mensajes enviados: canal, pedido y fecha, sin cuerpo ni asunto |
| `GET /api/simulador/demo` | Archivos de la bandeja de demo del Intake |
| `POST /api/simulador/demo` | Procesa un archivo (o todos) con su remitente original |
| `GET /api/mis-pedidos` | Los IDs de los pedidos propios |
| `GET /pedidos/{id}/estado` | Estado del pedido, resuelto por `api-permisos` |
| `GET /pedidos/{id}` | Estado y, solo para quien tomó el pedido, contenido y adjuntos (`api-permisos`) |
| `GET /api/legales/tablero` | Incompletos, colas por ruta y «Tomados por mí» (solo Legales) |
| `POST /api/legales/acciones` | `tomar`, `escalar`, `marcar_listo` y `completar`, con `requestId` (solo Legales) |
| `POST /api/legales/versiones` | Sube una versión del documento, hasta 1 MB (solo Legales) |
| `GET /api/notificaciones` | Avisos, sin contenido |
| `GET /api/auditoria` | Auditoría, con `?pedidoId=` opcional (solo admin) |
| `GET /api/metricas` | Indicadores (solo admin) |

Cuerpos JSON de hasta 16 KiB (1,5 MiB en versiones). Cualquier otra ruta o método da el 404 único.

## Qué ve cada rol

- **Solicitante** (`laura`, `ana`, `sofia`, `martin`, `diego`): Simulador, Mis pedidos (con «Buscar por ID») y Avisos propios. Ve estado, responsable y qué falta, nunca contenido.
- **Legales** (`carla`, `pablo`, `julia`, `tomas`): además, el tablero con «Tomar» solo en la cola de su tarea. Solo quien tomó un pedido ve su contenido y adjuntos.
- **Empleado** (`beto`): ve lo propio; el pedido de otro da «No encontrado».
- **Admin** (`irene`): Auditoría, Métricas y todos los avisos. Sobre un pedido es otro empleado: 404 y nunca contenido. No manda mensajes, pero puede cargar la bandeja de demo.

## Límites conocidos

- El Intake no reasocia una respuesta de la bandeja de demo que se manda antes que su original.
- Los usuarios, pedidos y mensajes son ficticios y fijos; no hay Gmail ni chat reales.

## Guía visual

Paleta del diagrama del repo, como variables CSS en `publico/estilos.css`:

- Texto `#1e1e1e`, secundario `#495057`, borde `#ced4da`, fondo `#f8f9fa`, superficie `#ffffff`, acción primaria `#1971c2`, Legales `#7048e8`, error `#c92a2a`.
- Estados: incompleto `#ffc9c9`, en Triage `#e9ecef`, en ruta `#a5d8ff`, listo `#ffec99`, completado `#b2f2bb`, aviso `#fff9db`. El texto del estado siempre va escrito, nunca solo el color.
- Tipografía `system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif`: 16 px base, 14 px secundaria, 20/24 px títulos.
- Espaciado en múltiplos de 4 y radio de 6 px.
- Una columna por debajo de 720 px; desde 720 px, navegación por rol a la izquierda y contenido a la derecha.
- Objetivos táctiles de 44 px como mínimo, foco visible (contorno de 2 px `#1971c2`) y tablas que en teléfono pasan a tarjetas.
