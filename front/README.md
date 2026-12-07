# front

La interfaz web de los pedidos, con una pantalla por rol, y el comando que levanta los tres servicios. Solo datos ficticios `@empresa.test`. Desde #33 el front no tiene estado ni reglas: sirve la interfaz y hace de proxy en el mismo origen, `/api/*` hacia el servicio app (`app/src/servidor/`) y `/pedidos/*` hacia la API de permisos (`api-permisos/`). No importa nada de `app/`, de `api-permisos/` ni del Intake (un test lo revisa sobre `src/`) y no tiene dependencias de runtime.

La interfaz está en `web/`: React, Tailwind v4 y componentes de [Obsidian UI](https://www.obsidianui.dev) (estilo shadcn, sobre Radix), copiados en `web/src/components/ui/`. Vite la compila a `publico/` (no se versiona) y el servidor sirve ese build. Todo eso son devDependencies: el servidor sigue sin dependencias de runtime.

## Comandos

Desde `front/` (hace falta Node 26 o más nuevo, y `npm ci` hecho también en `app/` y `api-permisos/`):

- `npm ci`
- `npm start`: compila la interfaz (`vite build`) y corre `node src/levantar.ts`, que levanta los tres servicios (ver «Tres servicios»). El front escucha en `http://127.0.0.1:8024`.
- `npm run servidor`: solo el front (`node src/servidor/main.ts`), que reenvía a app y a la API de permisos ya levantados aparte.
- `npm run build`: solo compila la interfaz a `publico/`. `npm run dev` la recompila con cada cambio.
- `npm run typecheck`: el servidor y los tests (`tsconfig.json`) y la interfaz (`web/tsconfig.json`).
- `npm test`: compila la interfaz y corre los tests unitarios y el E2E en navegador.
- `npm run test:unit`: solo los tests unitarios (`node --test`).
- `npm run test:e2e`: compila y corre solo el E2E (Playwright), en 390×844 (teléfono) y 1280×800 (escritorio).

El E2E usa el Chromium de `@playwright/test` `1.64.1`. Si falta: `npx playwright install chromium`. Cada proyecto (teléfono y escritorio) corre su propio `node src/levantar.ts` con puertos propios y el estado vacío.

## Tres servicios

`npm start` lanza tres procesos hijos (no los importa) y no termina hasta que se lo corta con Ctrl+C:

| Proceso | Escucha en | Qué atiende |
|---|---|---|
| app (`app/src/servidor/main.ts`) | `127.0.0.1:8023` (`PUERTO_APP`) | `/api/*` y los endpoints internos firmados para la API de permisos |
| API de permisos (`api-permisos/src/main.ts`) | `127.0.0.1:8022` (`PUERTO_PERMISOS`) | `/pedidos/*`, leyendo de app |
| front (`src/servidor/main.ts`) | `127.0.0.1:8024` (`PUERTO`) | la interfaz y el proxy |

Arranca app y la API de permisos, espera la línea de arranque de cada una y recién ahí arranca el front: cuando el front responde `/`, los otros dos ya escuchan. stdout son las tres líneas de arranque; stderr, lo que escriban los hijos. Con `URL_APP` y `URL_PERMISOS` se eligen las URL que reciben los hijos que las usan (front y permisos ven `URL_APP`; front y app, `URL_PERMISOS`); por defecto son `http://127.0.0.1:<PUERTO_APP>` y `http://127.0.0.1:<PUERTO_PERMISOS>`. Los dos servicios comparten `SECRETO_SERVICIOS`; si no está, `levantar.ts` genera uno al azar por arranque y no lo imprime. El front nunca lo recibe. Si un hijo termina, baja a los otros dos y sale con código 1 y `levantar: terminó <servicio>`. Con SIGINT o SIGTERM baja a los tres.

El front solo, `npm run servidor`, lee:

| Variable | Por defecto | Si es inválida |
|---|---|---|
| `PUERTO` | `8024` | `front: PUERTO inválido` |
| `URL_APP` | `http://127.0.0.1:8023` | `front: URL_APP inválida` |
| `URL_PERMISOS` | `http://127.0.0.1:8022` | `front: URL_PERMISOS inválida` |

Las URL son un origen sin credenciales, path, query ni fragmento, y con `http` solo hacia `127.0.0.1`, `[::1]` o `localhost`. Con un valor inválido o el puerto ocupado termina con código 1 y una línea fija, sin el valor. Escucha solo en `127.0.0.1`, porque `X-User` se puede falsificar.

## Proxy

Para `/api/*` y `/pedidos/*` el front reenvía el método, la ruta y la query tal como llegaron (sin normalizar `..` ni `%2e`), cada copia de `X-User`, `content-type`, `content-length` y el cuerpo. Devuelve el status, las cabeceras (salvo `connection`, `keep-alive` y `transfer-encoding`) y el cuerpo tal cual, descargas binarias incluidas. Ninguna otra cabecera del navegador pasa. Si el servicio no acepta la conexión o no manda cabeceras en 15 s, responde `502 {"error":"servicio no disponible"}` y escribe `front: app no responde` o `front: permisos no responde` en stderr. Si el servicio corta a mitad del cuerpo, se corta la respuesta. Las demás rutas son `GET /`, `GET /assets/*` o el 404 único del front.

## Todo vive en memoria

Pedidos, mensajes, versiones, avisos y métricas están en memoria del servicio app, y los accesos de la API de permisos en la suya. Todo se pierde al reiniciar. No hay base de datos ni archivos nuevos. Si se reinicia la API de permisos y app no, auditoría y métricas dan 500 hasta reiniciar app: por eso `npm start` baja los tres si cae uno.

## Identidad

Es simulada: el selector de arriba elige uno de los 11 usuarios ficticios y el navegador manda su id en la cabecera `X-User`. No hay login ni cookies. El navegador oculta lo que no corresponde, pero quien decide es el servidor: cada ruta responde `404 {"error":"no encontrado"}` ante cualquier denegación.

## Rutas HTTP

Las mismas que antes de #33, con las mismas respuestas. `/api/*` las responde app y `/pedidos/*` la API de permisos; el front solo las reenvía.

| Método y ruta | Qué hace |
|---|---|
| `GET /api/usuarios` | Los 11 usuarios (`id`, `nombre`, `rol`, `tarea?`), sin correo |
| `POST /api/simulador/mensajes` | Manda un mensaje por `correo` o `chat` al Intake real, con `respondeA` opcional (solo mensajes propios) y `adjuntos` opcionales: hasta 5 `{ nombre, tipoMime?, base64 }`, 1 MB en total. Si contestaba un pedido de datos y no completó nada, Legales vuelve a pedirlo (aviso `faltan_datos` con `reiterado: true`) |
| `GET /api/simulador/enviados/{m}` | El mensaje `m` tal como quedó en el buzón simulado de quien lo mandó, en `text/plain`: `Asunto:` y `Adjuntos:` opcionales, una línea vacía y el texto. Solo a esa persona; a cualquier otra, el 404 único |
| `GET /api/adjuntos/{id}/{n}` | El adjunto `n` del pedido, como `attachment`. Solo para quien ve los adjuntos (la persona de Legales que lo tomó); si no, el 404 único |
| `GET /api/simulador/enviados` | Mensajes enviados: canal, pedido y fecha, sin cuerpo ni asunto (el texto va por `GET /api/simulador/enviados/{m}`) |
| `GET /api/simulador/demo` | Archivos de la bandeja de demo del Intake, cada uno con `caso`: qué prueba (por ejemplo «Respuesta de m09 con el adjunto que faltaba») |
| `POST /api/simulador/demo` | Procesa un archivo (o todos) con su remitente original |
| `GET /api/mis-pedidos` | Los IDs de los pedidos propios |
| `GET /pedidos/{id}/estado` | Estado del pedido, resuelto por `api-permisos` |
| `GET /pedidos/{id}` | Estado y, solo para quien tomó el pedido, contenido y adjuntos (`api-permisos`) |
| `GET /api/legales/tablero` | Incompletos y «Asignados a mí» (solo Legales). Sin colas: la asignación la hace el despacho |
| `POST /api/legales/acciones` | `escalar`, `marcar_listo` y `completar`, con `requestId` (solo Legales). `marcar_listo` sin versión subida da 409 `sin_version`. `tomar` da 400: después de cada derivación o escalamiento, el servidor corre `comandosDeDespacho` y asigna el pedido |
| `POST /api/legales/versiones` | Sube una versión del documento, hasta 1 MB (solo Legales) |
| `GET /api/entregas/{id}` | El documento entregado (versión vigente, `P-NNNN-vN`, como `attachment`). Solo el solicitante y solo con el pedido completado; si no, el 404 único |
| `GET /api/notificaciones` | Avisos, sin contenido del pedido, cada uno con el texto que recibe el solicitante (`titulo` y `mensaje`). Todos traen `canal`: el chat o correo del hilo por el que se responde (el último mensaje del solicitante en ese pedido). Los de `completado` traen `adjunto` (`nombre`, `bytes`, `version`) y el mensaje lo nombra. Los de `faltan_datos` traen `respondido`: `true` si después llegó otro pedido de datos para el mismo pedido o si ya no falta nada |
| `GET /api/auditoria` | Auditoría, con `?pedidoId=` opcional (solo admin) |
| `GET /api/metricas` | Indicadores (solo admin) |

Cuerpos JSON de hasta 16 KiB (1,5 MiB en versiones y en mensajes con adjuntos; el texto de un mensaje sigue topado en 16 KiB). Cualquier otra ruta o método da el 404 único.

## Qué ve cada rol

- **Solicitante** (`laura`, `ana`, `sofia`, `martin`, `diego`): Simulador y Mis pedidos (con «Buscar por ID»). No tiene «Avisos»: el solicitante no usa la plataforma para enterarse, le responden al correo o al chat. Ve estado, responsable y qué falta, nunca contenido.
  - **Bandeja de entrada** (en el Simulador): simula su correo y su chat. «Correo» tiene un hilo por pedido, con lo que mandó y las respuestas de Legales (`legales@empresa.test`). «Chat» es una sola conversación con burbujas. Las respuestas son los avisos de Notificaciones que van por ese canal (`titulo`, `mensaje` y `adjunto`, redactados por `redactarAviso`): pedido de datos, en curso, «ya lo teníamos» si repitió un pedido, y listo con el documento adjunto y «Descargar».
  - Se responde desde la bandeja, como contestar el correo o el chat (`POST /api/simulador/mensajes` con `respondeA`, el último mensaje propio de ese pedido). En el chat, el redactor ya apunta al último pedido de datos sin responder («Respondiendo a P-NNNN»); la cruz lo cambia a un mensaje nuevo. También se puede desde «Mis pedidos» con «Responder», que muestra el mensaje de Legales y trae una línea «Etiqueta: » por dato que falta. No es un formulario.
  - Lo que mandó (asunto, texto y nombres de los adjuntos) se lee en su propia bandeja, también lo que entró por la bandeja de demo con su remitente original. Es su buzón: el servidor se lo devuelve solo a esa persona (`GET /api/simulador/enviados/{m}`). El pedido sigue sin contenido para el solicitante en el resto de la app.
  - «Nuevo mensaje» y los redactores de la bandeja tienen «Adjuntar»: hasta 5 archivos, 1 MB en total.
  - Si contesta un pedido de datos sin el dato, no queda en silencio: Legales responde «Recibimos tu respuesta, pero todavía nos falta…» en el mismo hilo.
- **Legales** (`carla`, `pablo`, `julia`, `tomas`): además, el tablero, donde «Entregar» completa el pedido y manda la versión vigente como respuesta al hilo del solicitante («Listo» pide antes una versión): «Asignados a mí» (lo que el despacho le asignó) e incompletos con lo que les falta. No ven colas ni eligen pedidos. «Ver» abre el detalle en un diálogo encima de todo, que se cierra con Escape o con la cruz. Solo quien tomó un pedido ve su contenido y adjuntos, y en el detalle cada adjunto tiene «Descargar» (lo que mandó el solicitante desde el simulador o lo que traían los archivos de la demo).
- **Empleado** (`beto`): ve lo propio; el pedido de otro da «No encontrado».
- **Admin** (`irene`): Auditoría, Métricas y «Avisos»: la bandeja de salida con lo que se le respondió a cada solicitante (los más nuevos primero; los pedidos de datos ya contestados dicen «Respondido»). Sobre un pedido es otro empleado: 404 y nunca contenido. No manda mensajes, pero puede cargar la bandeja de demo.

## Límites conocidos

- El Intake no reasocia una respuesta de la bandeja de demo que se manda antes que su original.
- Los usuarios, pedidos y mensajes son ficticios y fijos; no hay Gmail ni chat reales.

## Guía visual

Tokens de color en `web/src/styles.css` (claro y oscuro según el sistema), sobre las variables de shadcn que usan los componentes de Obsidian UI:

- Acción primaria azul (`--primary`), superficies blancas sobre fondo gris muy claro, bordes suaves y radio de 12 px.
- Estados con su tono (`TONOS` en `web/src/components/comunes.tsx`): incompleto ámbar, en ruta azul, listo y completado verde, recibido y en Triage gris. El texto del estado siempre va escrito, nunca solo el color.
- Tipografía Geist (servida desde `publico/assets`, sin CDN).
- Navegación por rol en pestañas bajo el encabezado (en teléfono se desplaza de costado), y el contenido usa todo el ancho.
- «Asignados a mí» es un kanban de tres columnas: En curso, Listo para entrega y Completado. Cada tarjeta muestra solo ID, tipo y las acciones de su columna; «Versión» abre el selector y sube el archivo apenas se elige.
- Copy mínimo: sin descripciones bajo los títulos ni textos de ayuda; el título y la etiqueta alcanzan.
- Objetivos táctiles de 44 px como mínimo y foco visible con el teclado: contorno de 2 px `#1971c2`, sin transición.
- Los selects son nativos con el estilo de los componentes: se usan con teclado y lector de pantalla, y se automatizan con `selectOption`.
- Nada por debajo de 13 px. Etiquetas sin mayúsculas espaciadas y títulos con `text-wrap: balance`.
- Jerarquía sin tarjetas de métricas genéricas: los conteos van junto al título de cada sección (`TituloSeccion`) y no hay tarjetas dentro de tarjetas. Los radios son concéntricos (tarjeta 16 px, fila 12 px).
- Movimiento corto y con propósito: `ease-out` `cubic-bezier(0.23, 1, 0.32, 1)`; los botones bajan al 97 % al presionarlos y los diálogos cierran en 150 ms. Nunca `transition: all`. Con `prefers-reduced-motion` no hay animaciones.
- La vista vive en la URL (`#legales`), así que atrás y adelante funcionan. La navegación usa enlaces, hay un enlace «Saltar al contenido» y el título de la pestaña cambia con la vista.
- Formularios: Enter envía (en el simulador, ⌘ o Ctrl + Enter). Los placeholders terminan en «…». El spinner aparece recién a los 150 ms y el texto del botón no cambia.
- Fechas con `Intl.DateTimeFormat` en el idioma del navegador (`<Fecha>`), números tabulares y número y unidad unidos por un espacio duro (`conUnidad`).
- En teléfono, la tabla de auditoría se apila en bloques con su etiqueta por campo y no hay scroll horizontal. Las métricas por persona o por ruta se muestran como listas.
- Se revisa con el detector de [Impeccable](https://impeccable.style) (`impeccable detect`, con `DO_NOT_TRACK=1`) a 390 y a 1280 px.

## CSP

`default-src 'self'`, sin scripts en línea. La única excepción es el `<style>` que inyectan los diálogos para bloquear el scroll: entra con un nonce que cambia en cada respuesta de `GET /` (cabecera y `<meta name="csp-nonce">`).
