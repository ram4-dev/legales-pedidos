---
task: issue-24-front-servidor-local
type: design-discussion
repo: ram4-dev/legales-pedidos
branch: agent/issue-24-front-y-servidor-local-flujo-de-punta-a-q65e
sha: f4dbea77200808cca2619cc6c00ff035410a15a3
status: cerrada (respuestas del dueño del 2026-12-07 integradas)
---

# Design discussion · front y servidor local (#24)

## Summary of change request
Un paquete nuevo `front/` con un servidor local y una interfaz web que conecta el Intake, el Triage, el Gestor (#21), la API de permisos (#22) y notificaciones, auditoría y métricas (#23). Se levanta con un solo comando y usa solo datos ficticios. Incluye un simulador de entrada (mail o chat, a mano o desde la bandeja de demo), un selector de identidad simulada, una vista de Legales (incompletos, colas, tomar, escalar, subir versión, completar), una vista del solicitante («mis pedidos» y estado por `GET /pedidos/{id}/estado`), la bandeja de notificaciones, la auditoría y las métricas. Un E2E en navegador (Playwright) recorre el flujo completo con cada rol, en ancho de teléfono y de escritorio. El README raíz explica cómo levantarlo y recorrerlo.

Las respuestas del dueño suman tres cambios fuera de `front/`: el rol `admin` en el contrato, un Gestor y un repositorio con estado en memoria en `app/src/gestor/`, y la ruta `GET /pedidos/{id}` en `api-permisos/`, que devuelve lo que `camposVisibles` permite (contenido y adjuntos solo al responsable).

## Current State
- Lo único que se puede correr son CLIs: el Intake procesa la bandeja de demo y muestra un resumen. La API de permisos atiende `curl` sobre ocho pedidos fijos que no cambian.
- Nadie puede mandar un pedido y ver qué pasa con él. El Intake detecta faltantes y fusiona duplicados, pero no le pasa nada a nadie: el Triage y el Gestor no reciben sus pedidos.
- Tomar, escalar, subir y completar «funcionan» solo como respuesta: el Gestor y el repositorio de #21 son mocks sin estado. Tomar no saca el pedido de la cola y nada lo recuerda después.
- Notificaciones, auditoría y métricas existen como librerías, pero solo las alimentan los tests con hechos de ejemplo.
- El contrato tiene tres roles (`solicitante`, `legales`, `empleado`) y 10 usuarios. La API de permisos nunca sirve contenido, ni siquiera al responsable.
- No hay interfaz, guía visual ni test en navegador.

## Desired End State
- `cd front && npm start` levanta en `http://127.0.0.1:8024` el servidor y la interfaz. No usa red ni servicios externos, no tiene login ni base persistente: todo vive en memoria y se reinicia al cortar el proceso.
- Elegís una de las 11 identidades ficticias. Como Laura mandás «Necesito un NDA» por chat, ves en tus avisos el de faltan datos, respondés en el hilo y el pedido entra a la cola de plantilla. Como Carla lo tomás, ves su contenido (campos, adjuntos, versiones), subís un archivo, lo marcás listo y lo completás. Como Pablo (Legales, otro) ves estado, responsable y falta, sin contenido. Como Laura ves el estado y que lo tomó Carla, sin contenido. Como Beto, el mismo ID da «no encontrado». Como Irene (admin) ves la auditoría, las métricas y la bandeja completa de avisos, y sobre el pedido también recibís «no encontrado».
- Un mail y un chat del mismo pedido y del mismo solicitante quedan como un solo ID y una sola fila.
- Toda decisión de qué ve o qué hace cada identidad la toma el servidor: la API de permisos (`camposVisibles`) para leer un pedido, el Gestor (`decidir`) para escribir, y el `Circuito` con la misma regla del contrato para las listas. El front solo muestra lo que recibe.
- El E2E corre como parte de `cd front && npm test`, en 390×844 y 1280×800.

## What we're not doing
- Ni login real ni sesiones: la identidad es la cabecera `X-User`, como en la API de permisos.
- Ninguna base persistente ni despliegue: el Intake usa `abrirStore(':memory:')`.
- El conector de Gmail queda afuera.
- No se tocan las reglas del Intake (clasificación, faltantes, fusión y su umbral), del Triage (`CRITERIOS_POR_TIPO`), de `decidir` ni de `QUE_VE`. Del contrato solo cambian `ROLES`, `Usuario`, `USUARIOS` (un admin) y `rolSobre` (el admin es otro empleado), y se suman los tipos de lectura de contenido.
- Ojo: la fusión por similitud entre solicitantes distintos les da a los dos la vista de solicitante del pedido (estado, responsable, falta; nunca contenido). Es comportamiento del Intake más la tabla; un test lo fija (D21).
- No hay endpoints de escritura en la API de permisos (fuera de la v1). La única ruta nueva de `api-permisos/` es de lectura (`GET /pedidos/{id}`). Las escrituras pasan por el servidor local y las autoriza el Gestor (`decidir`).
- El servidor local no lee ni autoriza contenido por su cuenta: solo implementa la fuente `LecturaContenido` que consume `api-permisos/`.
- No hay bundler, framework de UI ni dependencias de runtime. La única dependencia de desarrollo nueva es `@playwright/test`.
- No hay tablero de métricas avanzado: se muestran los `Indicadores` de #23 como tabla.
- No se entregan avisos por mail o chat real: la bandeja es la de #23, en memoria.
- No se cambia `.github/workflows/`.
- Los mocks sin estado de #21 (`crearGestor`, `crearRepositorioMock`) quedan como están.

## Proposed End State Architecture

### Forma de los datos (primero)
Dueños del estado, uno por pieza:

| Estado | Dueño | Cómo se lee |
|---|---|---|
| Mensajes, pedidos del Intake (estado `recibido`/`incompleto`, faltantes, solicitantes, campos, adjuntos) y sus hechos | `Store` del Intake (`:memory:`) | `leerResultado()`, `leerDesde(cursor)` |
| Pedido en el Gestor (estado en ruta, responsable, `falta`, `aplicados`) y hechos `gestor:<n>` | `crearGestorEnMemoria` (`app/src/gestor/memoria.ts`), que aplica `decidir` | `ejecutar`, `cola`, `pedido(id)`, `pedidos()`, `leerDesde` |
| Versiones de documentos (bytes incluidos) | `crearRepositorioEnMemoria` (`app/src/gestor/memoria.ts`) | `vigente`, `historial`, `contenido` |
| Accesos a `GET /pedidos/{id}/estado` y `GET /pedidos/{id}` | `RegistroAccesos` de `api-permisos` | `leerDesde` |
| Bandeja, auditoría, indicadores | `crearNotificaciones` / `crearAuditoria` / `crearMetricas` (#23) | `sincronizar()` + lectura |
| Cursor del Intake ya derivado a Triage, mensajes enviados por remitente (`m-<n>` → `idOrigen`), reloj | `Circuito` del servidor local | interno |

`FichaEstado` y `DetallePedido` **no tienen dueño propio**. Las calculan dos funciones puras del servidor local a partir del Intake, el Gestor y el repositorio:

```ts
// front/src/servidor/ficha.ts
export function fichaDe(i: PedidoIntake, g: PedidoGestor | undefined): FichaEstado;          // estado y responsable del Gestor si ya entró; solicitantes siempre del Intake
export function detalleDe(i: PedidoIntake, versiones: readonly VersionDocumento[]): DetallePedido;   // campos y adjuntos del Intake, versiones del repositorio
```
`api-permisos/` las recibe como `LecturaEstado` y `LecturaContenido` (inyectadas) y es la única que decide qué campos salen.

### Dos formas consideradas para el límite servidor ↔ módulos

**Forma A, elegida: un `Circuito` como única fachada con estado.** Las rutas HTTP solo traducen.
```ts
// front/src/servidor/circuito.ts (firma completa en 05 §4)
export interface Circuito {
  readonly permisos: Dependencias;                         // { lectura, contenido, registro } para crearManejador de api-permisos
  recibir(por: Usuario, m: MensajeSimulado): Promise<ResultadoEnvio>;
  enviados(por: Usuario): Promise<readonly Enviado[]>;
  archivosDemo(): Promise<readonly ArchivoDemo[]>;
  cargarDemo(archivo?: string): Promise<ResultadoDemo>;
  accion(por: Usuario, p: PedidoAccion): Promise<ResultadoAccion>;          // tomar | escalar | marcar_listo | completar
  subirVersion(por: Usuario, p: PedidoVersion): Promise<ResultadoAccion>;
  misPedidos(u: Usuario): Promise<readonly string[]>;                        // solo IDs; el estado va por la API de permisos
  tablero(u: Usuario): Promise<Tablero | undefined>;                         // undefined = 404 (no es de Legales)
  notificaciones(u: Usuario): Promise<readonly Notificacion[]>;              // admin: todas; resto: para === su email
  auditoria(u: Usuario, pedidoId?: string): Promise<readonly EntradaAuditoria[] | undefined>;   // undefined = 404 (no es admin)
  metricas(u: Usuario): Promise<Indicadores | undefined>;                                       // undefined = 404 (no es admin)
}
```
- Todas las operaciones pasan por una sola cola de promesas (`enSerie`). Cada escritura hace en orden: `procesarNuevos` o `ejecutar`, después «bombea» los hechos nuevos del Intake por `comandosDeTriage` hacia el Gestor y después avanza el cursor. Así el Triage nunca ve un estado a medias.
- `http.ts` resuelve `X-User` con `usuarioPorId`, decodifica el JSON, llama al `Circuito` y responde. Monta `crearManejador(circuito.permisos)` de `api-permisos/src/http.ts` para `/pedidos/…`. Cualquier denegación responde con el mismo 404 `{"error":"no encontrado"}`.
- Quien llama (HTTP, tests) no conoce cursores, el Triage, la composición de la ficha o del detalle, ni a qué fuente le corresponde cada módulo de #23.

**Forma B, descartada: rutas HTTP que cablean los módulos directamente.** Cada handler tocaría el `Store`, el Gestor y los módulos de #23. El cursor del Triage quedaría en una variable del módulo HTTP, la composición de la ficha se repetiría entre la API y los listados, y la autorización de cada lista viviría en cada ruta. Habría más de un dueño para el cursor y la ficha, y cada handler tendría que saber todo el circuito.

### Dos formas consideradas para el contenido en `api-permisos/`

**Forma C, elegida: una segunda fuente inyectada, `LecturaContenido`, que se lee solo después de autorizar.** `consultarPedido(id, xUser, deps)` reusa el mismo camino que `consultarEstado` (leer ficha, `camposVisibles`, registrar) y, solo si los campos incluyen `contenido` o `adjuntos`, llama a `deps.contenido.detalle(id)` y copia campo por campo lo permitido. Un solo dueño de la decisión (`api-permisos/`), una sola regla (`camposVisibles`) y el contenido nunca se carga para quien no lo puede ver.

**Forma D, descartada: ampliar `FichaEstado` con contenido y filtrar al proyectar.** Una sola lectura, pero el contenido viajaría en cada ficha: la usan el tablero de Legales, «mis pedidos» y `/estado`, así que cada uno tendría que acordarse de no mostrarlo, y se cargaría también para los 404. Más lugares que saben del contenido.

### Superficie HTTP (`127.0.0.1:8024`, mismo origen que la interfaz: sin CORS)
| Ruta | Quién | Devuelve |
|---|---|---|
| `GET /`, `/estilos.css`, `/navegador/<nombre>.ts` | todos | HTML, CSS y TS sin tipos (`stripTypeScriptTypes`) |
| `GET /api/usuarios` | todos | `id, nombre, rol, tarea?` de `USUARIOS` (selector), sin emails |
| `POST /api/simulador/mensajes` `{canal, asunto?, cuerpo, respondeA?}` | identidad válida que no sea admin (es el remitente) | `{pedidoId, mensaje}` o error |
| `GET /api/simulador/enviados` | identidad válida | sus mensajes: `mensaje, canal, pedidoId, en` (sin cuerpo ni asunto) |
| `GET /api/simulador/demo` · `POST /api/simulador/demo` `{archivo?}` | identidad válida | lista `archivo, canal` · conteos `procesados, repetidos, errores` |
| `GET /pedidos/{id}/estado` | API de permisos (#22), sin cambios | 200 `{id, estado, responsable, falta}` o 404 |
| `GET /pedidos/{id}` | API de permisos, ruta nueva | lo que permite `camposVisibles`: responsable `{id, estado, responsable, falta, contenido, adjuntos}`; solicitante y Legales otro `{id, estado, responsable, falta}`; resto 404 |
| `GET /api/mis-pedidos` | identidad válida | IDs donde `rolSobre` da `solicitante` |
| `GET /api/legales/tablero` | Legales; si no, 404 | incompletos, colas por ruta, «tomados por mí» (sin contenido) |
| `POST /api/legales/acciones` `{requestId, tipo, pedidoId}` | Legales; si no, 404. La autoriza `decidir` | `{clase}` o error |
| `POST /api/legales/versiones` `{requestId, pedidoId, contenidoBase64}` | Legales; si no, 404. La autoriza `decidir` | `{clase, version?}` o error |
| `GET /api/notificaciones` | identidad válida | admin: bandeja completa; resto: las de su email |
| `GET /api/auditoria[?pedidoId=]`, `GET /api/metricas` | admin; si no, 404 | entradas de auditoría · `Indicadores` |

### Diagrama
```mermaid
flowchart LR
  subgraph Navegador["front/src/navegador (TS sin tipos, sin permisos)"]
    SEL[Selector X-User] --> SIM[Simulador]
    SEL --> SOL[Mis pedidos]
    SEL --> LEG[Vista Legales + detalle]
    SEL --> TRV[Avisos · Auditoría · Métricas]
  end
  subgraph Servidor["front/src/servidor (un proceso, 127.0.0.1:8024)"]
    H[http.ts: X-User → Usuario, 404 único]
    C[Circuito: enSerie, cursor Triage, enviados, reloj]
    F[fichaDe / detalleDe]
  end
  subgraph Permisos["api-permisos/src (sin copia)"]
    PM["crearManejador: /pedidos/{id}/estado y /pedidos/{id}"]
    CV[camposVisibles decide estado / contenido / nada]
  end
  SIM & SOL & LEG & TRV --> H
  H --> C
  H -- "/pedidos/…" --> PM
  PM --> CV
  PM -- "LecturaEstado / LecturaContenido" --> F
  C --> I[(Intake Store :memory:)]
  I -- HechoIntake --> T[comandosDeTriage]
  T --> G[(crearGestorEnMemoria · decidir)]
  C --> G
  C --> R[(crearRepositorioEnMemoria)]
  F --> I & G & R
  PM --> RA[(RegistroAccesos)]
  I & G & RA -- leerDesde --> X[Notificaciones · Auditoría · Métricas]
  X -- "admin: todo; resto: sus avisos" --> C
```
`front/src/servidor` es lo único que importa `intake/src`, `api-permisos/src` y `app/src`. El navegador solo importa tipos del contrato (`import type`, que se borran al quitar los tipos).

### Archivos (los fija la spec técnica)
- `app/src/contrato/{usuarios,permisos,ficticios}.ts` y sus tests; `app/src/gestor/memoria.ts` y `app/test/gestor/memoria.test.ts`.
- `api-permisos/src/{consulta,http}.ts`; tests `pedido.test.ts` (nuevo), `http.e2e.test.ts`, `privacidad.test.ts`, `docs.test.ts`.
- `front/` completo: `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore`, `playwright.config.ts`, `README.md`, `publico/`, `src/servidor/`, `src/navegador/`, `test/`, `e2e/`.
- Docs: `README.md` raíz, `app/README.md`, `api-permisos/README.md`, `docs/decisiones.md`, `docs/issue-workflow.md` (perfil).

## Decisiones tomadas

### Resueltas con prototipo (scratchpad, fuera del repo)
- **D1 · Playwright 1.64.1 usa el Chromium 1248 del caché, sin descargar nada.** `npm install -D @playwright/test@1.64.1` en un dir vacío tardó 1,2 s (3 paquetes). `~/.cache/ms-playwright` siguió con solo `chromium-1248`, `chromium_headless_shell-1248` y `ffmpeg-1013`. `npx playwright test` con dos proyectos (390×844 y 1280×800) pasó 2/2 en 1,7 s. Decisión: `@playwright/test` fijo en `1.64.1`, sin `^`, porque 1.65.x pide la revisión 1255, que no está. El README de `front/` documenta `npx playwright install chromium` para las máquinas sin caché (baja el navegador del CDN de Playwright, sin datos de pedidos).
- **D2 · Node 24 sirve la interfaz en TypeScript sin bundler.** `module.stripTypeScriptTypes` existe en Node 24.23 (emite un `ExperimentalWarning`) y en Node 26.14 figura «Stability 1.2 – Release candidate», sin las opciones `transform`/`sourceMap`. El prototipo sirvió `.ts` como `text/javascript`. Los `import type` del contrato quedan borrados y los imports relativos `./vista.ts` los resuelve el mismo servidor. En Playwright la página renderizó y un `fetch` con `X-User: beto` desde la página dio `404 {"error":"no encontrado"}`. Decisión: el navegador se escribe en TS estricto bajo `src/navegador/`. El servidor lo sirve con `stripTypeScriptTypes(código)` sin opciones y solo acepta nombres `^[a-z]+\.ts$`. Se descartó compilar con `tsc` 7: necesita `rootDir` y emite también el contrato (error TS6059). Ese intento dejó `app/src/contrato/*.js` sin trackear en el worktree: la tarea 1 los borra.
- **D3 · El circuito completo corre en un proceso con el Intake en `:memory:`.** *Reemplazada por #33: el circuito corre en el servicio app (`app/src/servidor/`), aparte del front y de la API de permisos.* Prototipo: `abrirStore(':memory:')`, después `procesarNuevos` por request, el bombeo de `leerDesde` por `comandosDeTriage`, `decidir` sobre un `Map` y `crearManejador({lectura: fichaDe…, registro})`. Observado por HTTP: chat «Necesito un NDA» da P-0001 `incompleto` con falta `[contraparte, proposito]`. La respuesta en el hilo lo deja `en_plantilla`. `julia` tomar da `otra_tarea`. `carla` tomar, subir_version, marcar_listo y completar dan `aplicado`. Laura ve `{estado:'completado', responsable:'carla', falta:[]}` y Beto, el 404. La bandeja de #23 tuvo `faltan_datos`, `tomado` y `completado` para Laura, y la auditoría, los hechos de intake, gestor y permisos (`acceso_permitido` de Laura). El estado persiste entre requests.
- **D4 · Un solo `tsconfig` tipa el servidor y el navegador.** `lib: [esnext, dom, dom.iterable]` y `types: [node]`, con las mismas opciones que los otros paquetes. `tsc` 7.0.2 sobre el prototipo (que importa `intake/src`, `api-permisos/src` y `app/src`) terminó con exit 0, y `postal-mime` se resuelve desde `intake/node_modules`. Por eso `preparar` necesita `npm ci` en `intake`, `app`, `api-permisos` y `front`.
- **D5 · Un solo reloj monótono, del `Circuito`.** En el prototipo, un `recibidoEn` desfasado dejó hechos del Gestor con `en` anterior a los del Intake que los causaron, y la auditoría ordena por `en`. Decisión: el `Circuito` da `recibidoEn` a los mensajes simulados, `ahora` al Gestor y al repositorio, y el reloj del `RegistroAccesos`, con un reloj estrictamente creciente (inyectable en tests). Los mensajes de la bandeja de demo conservan su fecha.
- **D6 · Textos del E2E verificados contra el Intake real** (prototipo `proto24/fusion.ts`, sesión del 2026-12-07). Laura: chat «Necesito un NDA» → `incompleto`; respuesta en el hilo «Es con Acme SA para evaluar integracion» → `recibido`, campos `{contraparte:'Acme SA', proposito:'evaluar integracion'}`. Diego: correo «Necesito un NDA con Beta SRL para evaluar distribucion» y chat «… por favor» → mismo pedido, `motivo: duplicado`, confianza 0,8, sin tocar el de Laura. Beto: «Consulta sobre P-0001, como va?» → pedido nuevo suyo (`desconocido`, incompleto), no se suma a P-0001. Ana con el mismo texto que Diego → se fusiona con el pedido de Diego y queda como segunda solicitante (D21). Un tercer mensaje de Laura con «NDA con Acme SA para evaluar integración» se fusionó con su pedido ya completado (la fusión no mira el estado): el E2E no lo repite.

### Deducidas del ticket, el perfil, `docs/decisiones.md`, las respuestas del dueño o patrones del repo
- **D7 · La API de permisos lee del circuito, no de `FICHAS`.** *Reemplazada por #33: la API de permisos ya no va montada en el front; corre como su propio proceso y lee la ficha y el detalle de app por HTTP firmado (#32).* `consultarEstado` y `crearManejador` ya reciben `Dependencias` inyectables. El servidor local monta ese mismo manejador para `/pedidos/…`, con `lectura` = `fichaDe`, `contenido` = `detalleDe` y un `RegistroAccesos` propio que alimenta la auditoría. El `npm start` de `api-permisos/` sigue andando aparte con `FICHAS` y sin fuente de contenido. Va en el mismo proceso y origen porque la v1 no tiene despliegue, la API no tiene CORS y así el 404, las cabeceras y el registro son los de #22, sin copia.
- **D8 · La autorización de las escrituras es `decidir`.** Ya chequea `usuario_desconocido`, `no_es_de_legales`, `otra_tarea`, `ya_tomado` y `no_es_responsable`, con `por` = identidad de `X-User` y nunca un campo del body. Antes de llamarlo, `http.ts` responde 404 a quien no es de Legales: así nadie fuera de Legales distingue `pedido_inexistente` de `no_es_de_legales` (oráculo de existencia).
- **D9 · Las listas se filtran en el servidor con la misma regla y nunca llevan contenido.** El tablero de Legales responde 404 si `X-User` no es de Legales. Cada fila tiene `id`, `tipo` y los campos de `camposVisibles(u, fichaDe(...))` sin `contenido` ni `adjuntos` (para Legales: estado, responsable y falta). `tipo` no es contenido: aparece en los hechos y `CLAVES_CONTENIDO` no lo incluye. «Mis pedidos» devuelve solo IDs (los de `rolSobre === 'solicitante'`), y el estado de cada uno se pide a `GET /pedidos/{id}/estado`. El contenido solo sale por `GET /pedidos/{id}` de `api-permisos/`.
- **D10 · Avisos: cada identidad ve los suyos y el admin todos** (Q2b). La notificación de P solo lleva estado y faltan, campos que la tabla le permite al solicitante de P. El «aviso de que faltan datos» del E2E es la notificación `faltan_datos` de #23, no el `Aviso` interno del Intake.
- **D11 · Solo se responde en el hilo de un mensaje propio, con un identificador opaco.** El Intake asocia por hilo sin exigir que el remitente sea solicitante. Si el simulador dejara elegir cualquier hilo, Beto podría sumarse a un pedido ajeno y verlo. Decisión: el `Circuito` le da a cada mensaje procesado (a mano o de la demo) un `mensaje` = `m-<n>` y guarda `m-<n>` → `{idOrigen, remitente, canal, pedidoId, en}`. `respondeA` tiene que ser un `m-<n>` del mismo remitente; si no, 404. El navegador nunca ve `idOrigen` (está en `CLAVES_CONTENIDO`), ni cuerpos ni asuntos, ni de lo enviado ni de la demo.
- **D12 · Remitente e `idOrigen` los arma el servidor.** El remitente es el email de la identidad de `X-User`. Los mensajes de la demo conservan su remitente, porque `directorio.json` usa los mismos emails `@empresa.test` que `USUARIOS`. Los `idOrigen` son `sim-<n>@empresa.test` (correo) o `chat:sim-<n>` (chat), y `hiloOrigen = [idOrigen de respondeA]`.
- **D13 · Los botones son los comandos del contrato, uno por uno.** Tomar, escalar, subir versión, marcar listo y completar. `decidir` exige `marcar_listo` antes de `completar`. El front genera el `requestId` por acción (`crypto.randomUUID()`), así un doble clic da `sin_cambio`.
- **D14 · Al subir versión: contenido no vacío, Gestor y después repositorio.** El `Circuito` rechaza el contenido vacío (400) y el de más de 1 MB (413), y calcula `sha256` y `bytes`. Primero va `ejecutar(subir_version)`, que autoriza; solo si queda `aplicado` se llama a `subirVersion` del repositorio. Con `sin_cambio` no se vuelve a subir.
- **D15 · El paquete sigue el perfil.** `front/package.json` lleva `"type": "module"` y `engines.node >=26`. Scripts: `start` = `node src/servidor/main.ts`, `typecheck` = `tsc --noEmit`, `test` = `node --test 'test/**/*.test.ts' && playwright test`. Puerto `PUERTO`, por defecto 8024, solo `127.0.0.1`. Playwright levanta un servidor por proyecto (`webServer` como lista, puertos 8124 y 8125), `workers: 1`, specs seriales: cada ancho arranca con estado vacío. La PR suma `front/` a «preparar», «verificar» y «probar la PR».
- **D16 · Sin framework de UI.** TS con funciones que arman el DOM con `textContent` (nunca `innerHTML`) y un único `estado` del cliente: identidad elegida y última respuesta. El cliente no guarda permisos.
- **D17 · Guía visual mínima propia, en `front/README.md` y como variables CSS en `estilos.css`.** Parte de la paleta del diagrama del repo (Open Color):
  - Texto `#1e1e1e`, secundario `#495057`, borde `#ced4da`, fondo `#f8f9fa`, superficie `#ffffff`, acción primaria `#1971c2`, Legales `#7048e8`, error `#c92a2a`.
  - Estados: incompleto `#ffc9c9`, en Triage `#e9ecef`, en ruta `#a5d8ff`, listo `#ffec99`, completado `#b2f2bb`, aviso `#fff9db`. El texto del estado siempre va escrito, nunca solo el color.
  - Tipografía `system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif`: 16 px base, 14 px secundaria, 20/24 px títulos.
  - Espaciado en múltiplos de 4 (4, 8, 12, 16, 24, 32) y radio 6 px.
  - Una columna por debajo de 720 px. Desde 720 px, dos columnas: navegación por rol a la izquierda y contenido a la derecha.
  - Objetivos táctiles de 44 px como mínimo, foco visible (contorno 2 px `#1971c2`) y tablas que en teléfono pasan a tarjetas.
  - El E2E corre en 390×844 y 1280×800 y chequea que no haya scroll horizontal (`scrollWidth <= innerWidth`).
- **D18 · El navegador oculta lo que no corresponde, pero no decide.** Las pestañas de Legales, Auditoría y Métricas no aparecen para quien no tiene el rol, aunque eso es solo comodidad. El E2E también le pega directo a cada endpoint como cada rol (`page.request` con `X-User`).
- **D19 · `Store` no tiene `pedidoPorId`: se usa `leerResultado().pedidos`.** Con la escala de la demo alcanza y evita tocar `intake/`.
- **D20 · Docs y tests que leen docs.** El README raíz suma «Cómo levantarlo» y «Cómo recorrer el flujo», actualiza estado, piezas y estructura. `app/test/gestor/docs.test.ts` (CA-T31) cambia: la fila del Gestor pasa a decir «En memoria en» y `app/README.md` deja de decir «queda pendiente». `api-permisos/test/docs.test.ts` (CA-P3) cambia la frase «No se sirven contenido ni adjuntos, ni siquiera al responsable». La tabla de `docs/decisiones.md` queda con 4 filas (la lee CA-C27); el admin se documenta como un punto aparte.
- **D21 · La fusión entre solicitantes se acota y se fija con tests.** Las tres vías del Intake: hilo (bloqueada por D11), ID en el texto (el Intake ya exige que el remitente sea solicitante; D6 lo confirma con Beto) y similitud (suma al segundo solicitante, que pasa a ver estado, responsable y falta, nunca contenido; un tercero sigue con 404). No se cambia la regla del Intake; `front/test/fusion.test.ts` fija las tres.
- **D22 · El admin no manda mensajes.** `rolSobre` lo trata como otro empleado, así que un pedido suyo sería invisible para él. `POST /api/simulador/mensajes` como admin da 404. Sí puede cargar la bandeja de demo (los mensajes conservan su remitente), para preparar la demo sin cambiar de identidad.

## Design Questions
Ninguna abierta.

## Resolved Design Questions

### Q1 · Estado del Gestor y del repositorio
**Opción elegida: A · Gestor y repositorio en memoria dentro de `app/src/gestor/`** - rationale: es la única que cumple los pasos 2, 3 y 5 del E2E con un solo dueño del estado del Gestor y sin lógica nueva, porque la regla ya es `decidir`. El estado queda en su módulo, como dice `decisiones.md` («Gestor con estados y quién tomó cada pedido»), y los mocks de #21 quedan intactos para sus tests - patrón:
```ts
// app/src/gestor/memoria.ts
export function crearGestorEnMemoria(o: { ahora?: () => string; usuario?: (id: UsuarioId) => Usuario | undefined } = {}): GestorEnMemoria {
  const pedidos = new Map<string, PedidoGestor>(); const hechos: HechoGestor[] = [];
  return {
    async ejecutar(c) {
      const d = decidir(pedidos.get(c.pedidoId), c, { ahora: ahora(), usuario });   // decidir y guardar sin await entre medio
      if (d.clase === 'aplicado') { pedidos.set(d.pedido.id, d.pedido); hechos.push(Object.freeze({ id: cursor('gestor', hechos.length + 1), ...d.hecho })); }
      return d;
    },
    async cola(ruta) { /* estado === ESTADO_DE[ruta] && responsable === null, en orden de ingreso */ },
    async pedido(id) { return pedidos.get(id); },
    async pedidos() { return [...pedidos.values()]; },
    async leerDesde(desde) { /* misma semántica que RegistroAccesos.leerDesde */ },
  };
}
```
Descartadas: **B** (el mismo estado dentro de `front/`) dejaba al Gestor real viviendo en el servidor de la demo, contra «no reimplementa» del ticket; **C** (mantener los mocks) obligaba a bajar criterios del ticket.

### Q2 · ¿Quién ve la auditoría y las métricas?
**Opción elegida: solo un rol nuevo `admin`, en el contrato** (ninguna de A, B o C) - rationale: el dueño no quiere que Legales ni otros empleados vean la auditoría (deja inferir quién es solicitante de qué) ni las métricas (carga por persona). Un rol del contrato, y no un panel sin identidad, mantiene la regla «todo lo decide el servidor según `X-User`». Sobre los pedidos el admin es otro empleado: 404 en todo pedido y nunca contenido - patrón:
```ts
// app/src/contrato/usuarios.ts
export const ROLES = ['solicitante', 'legales', 'empleado', 'admin'] as const;
export type Admin = BaseUsuario & { readonly rol: 'admin' };
export type Usuario = Solicitante | PersonaLegales | Empleado | Admin;
// app/src/contrato/permisos.ts
export function rolSobre(u: Usuario, f: FichaEstado): RolSobrePedido {
  if (u.rol === 'admin') return 'otro_empleado';      // antes de mirar solicitantes
  /* … resto sin cambios … */
}
// app/src/contrato/ficticios.ts: { id: 'irene', email: 'irene.blanco@empresa.test', nombre: 'Irene Blanco', rol: 'admin' }
// front/src/servidor/circuito.ts
auditoria(u, pedidoId) { return u.rol === 'admin' ? auditoria.entradas(pedidoId === undefined ? {} : { pedidoId }) : undefined; }   // undefined → 404
```
`decidir` no cambia: con el admin ya devuelve `no_es_de_legales`. Descartadas: **A** (solo Legales), **B** (métricas para todos) y **C** (panel de observador sin identidad, fuera del contrato).

### Q2b · ¿Quién ve la bandeja de notificaciones?
**Opción elegida: la bandeja completa solo para el admin; cada identidad, solo los avisos dirigidos a su email** - rationale: mostrar la bandeja entera le daría a Beto el estado de pedidos ajenos, y la tabla dice «Otro empleado: nada». Legales y otros empleados no ven avisos ajenos - patrón:
```ts
notificaciones(u) {
  const b = notificaciones.bandeja();
  return u.rol === 'admin' ? b : b.filter((n) => n.para === u.email.toLowerCase());
}
```
Descartado: bandeja visible para todos.

### Q3 · Contenido para el responsable
**Opción elegida: un solo endpoint por pedido que responde según los permisos, en `api-permisos/`: `GET /pedidos/{id}`** (variante de C) - rationale: el dueño prefirió un endpoint único («estado, contenido o nada») a dos superficies. Toda lectura autorizada queda en el servicio de permisos, con la regla `camposVisibles` y el registro de accesos de #22; el servidor local no autoriza contenido por su cuenta. `GET /pedidos/{id}/estado` queda igual (lo piden #22 y el ticket). Nunca se devuelven los bytes del documento - patrón:
```ts
// api-permisos/src/consulta.ts
export async function consultarPedido(pedidoId: string, xUser: string | undefined, deps: Dependencias): Promise<RespuestaPedido> {
  const a = await autorizar(pedidoId, xUser, deps);            // mismo camino que consultarEstado: ficha, camposVisibles, registrar
  if (a === undefined) return { clase: 'no_encontrado' };
  const base = estadoVisible(a.ficha, a.campos);
  if (!a.campos.includes('contenido') && !a.campos.includes('adjuntos')) return { clase: 'ok', cuerpo: base };
  let d: DetallePedido;
  try { d = (await deps.contenido?.detalle(pedidoId)) ?? DETALLE_VACIO; } catch { avisar(AVISO_CONTENIDO); return { clase: 'no_encontrado' }; }
  return { clase: 'ok', cuerpo: { ...base,
    ...(a.campos.includes('contenido') ? { contenido: copiarContenido(d.contenido) } : {}),     // campos y versiones, campo por campo
    ...(a.campos.includes('adjuntos') ? { adjuntos: d.adjuntos.map(({ nombre, tipoMime, bytes }) => ({ nombre, tipoMime, bytes })) } : {}) } };
}
```
Descartadas: **A** (nada de contenido en la v1: la fila «Legales que tomó P» no se vería) y **B** (`/api/pedidos/{id}/contenido` en el servidor local: segundo punto de autorización fuera de `api-permisos/`). También se descartó sumar un campo `recurso` al `HechoPermisos` para distinguir `/estado` de `/pedidos/{id}`: cambiaría claves exactas en tres paquetes sin que el ticket lo pida.

## Patterns to follow

**Inyectar las lecturas en la API de permisos** (actual, `api-permisos/src/main.ts`):
```ts
const server = await escuchar({ lectura: lecturaEnMemoria(Object.values(FICHAS)), registro: new RegistroAccesos() }, puerto);
```
Propuesto (`front/src/servidor/http.ts`): el mismo manejador, otras lecturas.
```ts
const permisos = crearManejador(circuito.permisos);           // { lectura: fichaDe…, contenido: detalleDe…, registro }
if (ruta.startsWith('/pedidos/')) return permisos(req, res);   // 404, cabeceras y registro de #22, sin copia
```

**Una sola salida de denegación** (actual, `api-permisos/src/http.ts`):
```ts
const CUERPO_404 = Buffer.from(JSON.stringify({ error: 'no encontrado' }));
function noEncontrado(res: ServerResponse): void { res.writeHead(404, cabeceras(CUERPO_404.length)); res.end(CUERPO_404); }
```
Propuesto: `front/src/servidor/http.ts` usa la misma forma para identidad desconocida, rutas de Legales o de admin sin el rol, `respondeA` ajeno, archivo de demo desconocido y remitente admin.

**Resultados como uniones por `clase`** (actual, `Decision` en `app/src/contrato/gestor.ts`). Propuesto:
```ts
export type ResultadoEnvio =
  | { readonly clase: 'procesado'; readonly pedidoId: string; readonly mensaje: string }
  | { readonly clase: 'no_encontrado' }
  | { readonly clase: 'error'; readonly error: 'cuerpo_vacio' };
```

**Bombear el Intake hacia Triage con un cursor de un solo dueño** (propuesto, `Circuito`, dentro de `enSerie`):
```ts
const l = await store.leerDesde(this.#cursorIntake);
if (l.clase !== 'ok') throw new Error('cursor del Intake inválido');
for (const h of l.hechos) for (const c of comandosDeTriage(h)) await gestor.ejecutar(c);
this.#cursorIntake = l.cursor;
```

**HTTP real en tests con puerto 0** (actual, `api-permisos/test/http.e2e.test.ts` con `escuchar(deps, 0)`). Propuesto: `front/test/*.test.ts` levantan `iniciar({ puerto: 0, reloj })` y prueban cada ruta como cada rol con `node:http`. El E2E de Playwright cubre el flujo en navegador.

**Privacidad por claves exactas** (actual, tests `privacidad.test.ts` con `CLAVES_CONTENIDO` y cadenas trampa). Propuesto: `front/test/privacidad.test.ts` recorre las respuestas de todas las rutas como cada identidad, compara claves exactas por ruta y verifica que ningún texto trampa del cuerpo aparezca en ninguna respuesta ni en los logs. El único lugar con `contenido` y `adjuntos` es `GET /pedidos/{id}` para el responsable.
