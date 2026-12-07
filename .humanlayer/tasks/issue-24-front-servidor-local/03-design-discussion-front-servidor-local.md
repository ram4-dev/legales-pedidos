---
task: issue-24-front-servidor-local
type: design-discussion
repo: ram4-dev/legales-pedidos
branch: agent/issue-24-front-y-servidor-local-flujo-de-punta-a-q65e
sha: f4dbea77200808cca2619cc6c00ff035410a15a3
---

# Design discussion · front y servidor local (#24)

## Summary of change request
Un paquete nuevo `front/` con un servidor local y una interfaz web que conecta el Intake, el Triage, el Gestor (#21), la API de permisos (#22) y notificaciones, auditoría y métricas (#23). Se levanta con un solo comando y usa solo datos ficticios. Incluye un simulador de entrada (mail o chat, a mano o desde la bandeja de demo), un selector de identidad simulada, una vista de Legales (incompletos, colas, tomar, escalar, subir versión, completar), una vista del solicitante («mis pedidos» y estado por `GET /pedidos/{id}/estado`), la bandeja de notificaciones, la auditoría y las métricas. Un E2E en navegador (Playwright) recorre el flujo completo con cada rol, en ancho de teléfono y de escritorio. El README raíz explica cómo levantarlo y recorrerlo.

## Current State
- Lo único que se puede correr son CLIs: el Intake procesa la bandeja de demo y muestra un resumen. La API de permisos atiende `curl` sobre ocho pedidos fijos que no cambian.
- Nadie puede mandar un pedido y ver qué pasa con él. El Intake detecta faltantes y fusiona duplicados, pero no le pasa nada a nadie: el Triage y el Gestor no reciben sus pedidos.
- Tomar, escalar, subir y completar «funcionan» solo como respuesta: el Gestor y el repositorio de #21 son mocks sin estado por decisión del dueño. Tomar no saca el pedido de la cola y nada lo recuerda después.
- Notificaciones, auditoría y métricas existen como librerías, pero solo las alimentan los tests con hechos de ejemplo.
- No hay interfaz, guía visual ni test en navegador.

## Desired End State
- `cd front && npm start` levanta en `http://127.0.0.1:8024` el servidor y la interfaz. No usa red ni servicios externos, no tiene login ni base persistente: todo vive en memoria y se reinicia al cortar el proceso.
- Elegís una identidad de las 10 ficticias. Mandás «Necesito un NDA» por chat, ves en tu bandeja el aviso de faltantes, respondés en el hilo y el pedido entra a la cola de plantilla. Con Carla lo tomás, subís un archivo y lo completás. Como Laura ves el estado y que lo tomó Carla, sin contenido. Como Beto, el mismo ID da «no encontrado». La auditoría y las métricas muestran esos pasos.
- Un mail y un chat del mismo pedido quedan como un solo ID y una sola fila.
- Toda decisión de qué ve o qué hace cada identidad la toma el servidor, con las reglas del contrato (`camposVisibles`, `decidir`) y el manejador HTTP de la API de permisos. El front solo muestra lo que recibe.
- El E2E corre como parte de `cd front && npm test`, en 390×844 y 1280×800.

## What we're not doing
- Ni login real ni sesiones: la identidad es la cabecera `X-User`, como en la API de permisos.
- Ninguna base persistente ni despliegue: el Intake usa `abrirStore(':memory:')`.
- El conector de Gmail queda afuera.
- No se tocan las reglas del Intake (clasificación, faltantes, fusión y su umbral), del Triage (`CRITERIOS_POR_TIPO`) ni de permisos (`QUE_VE`, `rolSobre`, `camposVisibles`). Tampoco el código de `api-permisos/`: se reusa tal cual. Ojo: la fusión por similitud entre solicitantes distintos les da a los dos la vista de solicitante del pedido. Eso ya es comportamiento del Intake más la tabla, y el E2E de duplicados usa un mismo solicitante.
- No hay endpoints de escritura en la API de permisos (fuera de la v1). Las escrituras pasan por el servidor local, y quien autoriza es el Gestor (`decidir`).
- No hay bundler, framework de UI ni dependencias de runtime. La única dependencia de desarrollo nueva es `@playwright/test`.
- No hay tablero de métricas avanzado: se muestran los `Indicadores` de #23 como tabla.
- No se entregan avisos por mail o chat real: la bandeja es la de #23, en memoria.
- No se cambia `.github/workflows/`.

## Proposed End State Architecture

### Forma de los datos (primero)
Dueños del estado, uno por pieza:

| Estado | Dueño | Cómo se lee |
|---|---|---|
| Mensajes, pedidos del Intake (estado `recibido`/`incompleto`, faltantes, solicitantes) y sus hechos | `Store` del Intake (`:memory:`) | `leerResultado()`, `leerDesde(cursor)` |
| Pedido en el Gestor (estado en ruta, responsable, `falta`, `aplicados`) y hechos `gestor:<n>` | Gestor con estado (ver **Q1**) | `ejecutar`, `cola`, `pedido(id)`, `leerDesde` |
| Versiones de documentos | Repositorio en memoria (ver **Q1**) | `vigente`, `historial` |
| Accesos a `GET /pedidos/{id}/estado` | `RegistroAccesos` de `api-permisos` | `leerDesde` |
| Bandeja, auditoría, indicadores | `crearNotificaciones` / `crearAuditoria` / `crearMetricas` (#23) | `sincronizar()` + lectura |
| Cursor del Intake ya derivado a Triage, mensajes enviados por remitente (para «responder en el hilo»), reloj | `Circuito` del servidor local | interno |

`FichaEstado` (lo que consume la API de permisos) **no tiene dueño propio**. La calcula una función pura a partir del pedido del Intake y del pedido del Gestor:

```ts
// front/servidor/ficha.ts
export function fichaDe(i: Pedido /* intake */, g: PedidoGestor | undefined): FichaEstado {
  if (g === undefined) return { id: i.id, estado: i.estado, responsable: null, falta: i.faltantes, solicitantes: i.solicitantes };
  return { id: i.id, estado: g.estado, responsable: 'responsable' in g ? g.responsable : null, falta: g.falta, solicitantes: i.solicitantes };
}
```
Los solicitantes siempre los aporta el Intake, que es quien fusiona. El estado y el responsable salen del Gestor desde que el pedido entra a Triage.

### Dos formas consideradas para el límite servidor ↔ módulos

**Forma A, elegida: un `Circuito` como única fachada con estado.** Las rutas HTTP solo traducen.
```ts
// front/servidor/circuito.ts
export interface Circuito {
  readonly permisos: Dependencias;                       // { lectura, registro } para crearManejador de api-permisos
  recibir(por: Usuario, m: MensajeSimulado): Promise<ResultadoEnvio>;
  cargarDemo(por: Usuario, archivo?: string): Promise<ResultadoCarga>;
  ejecutar(por: Usuario, a: AccionLegales): Promise<ResultadoAccion>;   // tomar | escalar | marcar_listo | completar
  subirVersion(por: Usuario, p: { requestId: string; pedidoId: string; contenido: Uint8Array }): Promise<ResultadoAccion>;
  misPedidos(u: Usuario): Promise<readonly string[]>;                    // solo IDs; el estado va por la API de permisos
  tablero(u: Usuario): Promise<TableroLegales | undefined>;              // undefined = 404 (no es de Legales)
  bandeja(u: Usuario): Promise<readonly Notificacion[]>;                 // las de `para === u.email`
  auditoria(u: Usuario): Promise<readonly EntradaAuditoria[] | undefined>;  // ver Q2
  metricas(u: Usuario): Promise<Indicadores | undefined>;                   // ver Q2
}
export function crearCircuito(o: { reloj?: () => string; bandejaDemo: string }): Circuito;
```
- Las escrituras pasan por una sola cola de promesas (`enSerie`). Cada escritura hace en orden: `procesarNuevos` o `ejecutar`, después «bombear» los hechos nuevos del Intake por `comandosDeTriage` hacia el Gestor, y después avanzar el cursor. Así el Triage nunca ve un estado a medias.
- `http.ts` resuelve `X-User` con `usuarioPorId`, decodifica el JSON, llama al `Circuito` y responde. Monta `crearManejador(circuito.permisos)` de `api-permisos/src/http.ts` para `/pedidos/…`. Cualquier denegación responde con el mismo 404 `{"error":"no encontrado"}`.
- Quien llama (HTTP, tests) no conoce cursores, el Triage, la composición de la ficha ni a qué fuente le corresponde cada módulo de #23.

**Forma B, descartada: rutas HTTP que cablean los módulos directamente.** Cada handler tocaría el `Store`, el Gestor y los módulos de #23. El cursor del Triage quedaría en una variable del módulo HTTP, la composición de la ficha se repetiría entre la API y los listados, y la autorización de cada lista viviría en cada ruta. Habría más de un dueño para el cursor y la ficha, y cada handler tendría que saber todo el circuito. Se descarta por eso.

### Superficie HTTP (`127.0.0.1:8024`, misma origen que la interfaz: sin CORS)
| Ruta | Quién | Devuelve |
|---|---|---|
| `GET /`, `/estilos.css`, `/navegador/*.ts` | todos | HTML, CSS y TS sin tipos (`stripTypeScriptTypes`) |
| `GET /api/usuarios` | todos | `id, nombre, rol, tarea?` de `USUARIOS` (selector) |
| `POST /api/simulador/mensajes` `{canal, asunto?, cuerpo, respondeA?}` | identidad válida (es el remitente) | `{pedidoId, idOrigen}` o error |
| `GET /api/simulador/enviados` | identidad válida | sus mensajes: `idOrigen, canal, pedidoId, en` (sin cuerpo) |
| `GET /api/simulador/demo` · `POST /api/simulador/demo` `{archivo?}` | identidad válida | lista de archivos (`nombre, canal`) · conteos procesados, repetidos y errores |
| `GET /pedidos/{id}/estado` | API de permisos (#22) sin cambios | 200 `{id, estado, responsable, falta}` o 404 |
| `GET /api/mis-pedidos` | identidad válida | IDs donde su email está en `solicitantes` |
| `GET /api/legales/tablero` | Legales; si no, 404 | incompletos `{id, tipo, falta}`, colas por ruta, «tomados por mí» |
| `POST /api/legales/acciones` `{requestId, tipo, pedidoId}` | la autoriza `decidir` | `{clase, error?}` |
| `POST /api/legales/versiones` `{requestId, pedidoId, contenidoBase64}` | la autoriza `decidir` (`no_es_responsable`) | `{clase, version?}` |
| `GET /api/pedidos/{id}/contenido` | ver **Q3** | — |
| `GET /api/notificaciones` | identidad válida | su bandeja |
| `GET /api/auditoria`, `GET /api/metricas` | ver **Q2** | — |

### Diagrama
```mermaid
flowchart LR
  subgraph Navegador["front/src/navegador (TS sin tipos, sin permisos)"]
    SEL[Selector X-User] --> SIM[Simulador]
    SEL --> SOL[Mis pedidos]
    SEL --> LEG[Vista Legales]
    SEL --> TRV[Bandeja · Auditoría · Métricas]
  end
  subgraph Servidor["front/servidor (un proceso, 127.0.0.1:8024)"]
    H[http.ts: X-User → Usuario, 404 único]
    C[Circuito: enSerie, cursor Triage, enviados, reloj]
    F[fichaDe: Intake + Gestor → FichaEstado]
    PM[crearManejador de api-permisos]
  end
  SIM & SOL & LEG & TRV --> H
  H --> C
  H -- "/pedidos/{id}/estado" --> PM
  PM --> F
  C --> I[(Intake Store :memory:)]
  I -- HechoIntake --> T[comandosDeTriage]
  T --> G[(Gestor con estado · Q1)]
  C --> G
  C --> R[(Repositorio en memoria · Q1)]
  F --> I & G
  PM --> RA[(RegistroAccesos)]
  I & G & RA -- leerDesde --> X[Notificaciones · Auditoría · Métricas]
```
`front/servidor` es lo único que importa `intake/src`, `api-permisos/src` y `app/src`. El navegador solo importa tipos del contrato (`import type`, que se borran al quitar los tipos).

### Archivos (orientativo; lo fija la spec técnica)
`front/package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore`, `playwright.config.ts`, `README.md`; `servidor/{main,http,circuito,ficha,estaticos}.ts`; `src/navegador/*.ts`, `publico/{index.html,estilos.css}`; `test/*.test.ts` (node --test), `e2e/*.spec.ts` (Playwright). Si Q1 = A, `app/src/gestor/{gestor,documentos}.ts` con fábricas en memoria y sus tests. `README.md` raíz, `docs/issue-workflow.md` (perfil). `.gitignore` raíz: sin cambios, porque `front/.gitignore` ignora `node_modules/`, `test-results/` y `playwright-report/`, como `app/.gitignore`.

## Decisiones tomadas

### Resueltas con prototipo (scratchpad, fuera del repo)
- **D1 · Playwright 1.64.1 usa el Chromium 1248 del caché, sin descargar nada.** `npm install -D @playwright/test@1.64.1` en un dir vacío tardó 1,2 s (3 paquetes). `~/.cache/ms-playwright` siguió con solo `chromium-1248`, `chromium_headless_shell-1248` y `ffmpeg-1013`. `npx playwright test` con dos proyectos (390×844 y 1280×800) pasó 2/2 en 1,7 s. Decisión: `@playwright/test` fijo en `1.64.1`, sin `^`, porque 1.65.x pide la revisión 1255, que no está. El README de `front/` documenta `npx playwright install chromium` para las máquinas sin caché (baja el navegador del CDN de Playwright, sin datos de pedidos).
- **D2 · Node 24 sirve la interfaz en TypeScript sin bundler.** `module.stripTypeScriptTypes` existe en Node 24.23 (emite un `ExperimentalWarning`) y en Node 26.14 figura «Stability 1.2 – Release candidate», sin las opciones `transform`/`sourceMap`. El prototipo sirvió `.ts` como `text/javascript`. Los `import type` del contrato quedan borrados y los imports relativos `./vista.ts` los resuelve el mismo servidor. En Playwright la página renderizó y un `fetch` con `X-User: beto` desde la página dio `404 {"error":"no encontrado"}`. Decisión: el navegador se escribe en TS estricto bajo `src/navegador/`. El servidor lo sirve con `stripTypeScriptTypes(código)` sin opciones y rechaza rutas con `..`. Se descartó compilar con `tsc` 7: necesita `rootDir` y emite también el contrato (error TS6059 en el prototipo). TS 7 no trae API JS de `transpileModule`.
- **D3 · El circuito completo corre en un proceso con el Intake en `:memory:`.** Prototipo: `abrirStore(':memory:')`, después `procesarNuevos` por request, el bombeo de `leerDesde` por `comandosDeTriage`, `decidir` sobre un `Map` y `crearManejador({lectura: fichaDe…, registro})`. Observado por HTTP: chat «Necesito un NDA» da P-0001 `incompleto` con falta `[contraparte, proposito]`. La respuesta en el hilo lo deja `en_plantilla`. `julia` tomar da `otra_tarea`. `carla` tomar, subir_version, marcar_listo y completar dan `aplicado`. Laura ve `{estado:'completado', responsable:'carla', falta:[]}` y Beto, el 404. La bandeja de #23 tuvo `faltan_datos`, `tomado` y `completado` para Laura, y la auditoría, los hechos de intake, gestor y permisos (`acceso_permitido` de Laura). El estado persiste entre requests.
- **D4 · Un solo `tsconfig` tipa el servidor y el navegador.** `lib: [esnext, dom]` y `types: [node]`, con las mismas opciones que los otros paquetes. `tsc` 7.0.2 sobre el prototipo (que importa `intake/src`, `api-permisos/src` y `app/src`) terminó con exit 0, y `postal-mime` se resuelve desde `intake/node_modules`. Por eso `preparar` necesita `npm ci` en `intake`, `app`, `api-permisos` y `front`.
- **D5 · Un solo reloj monótono, del `Circuito`.** En el prototipo, un `recibidoEn` desfasado dejó hechos del Gestor con `en` anterior a los del Intake que los causaron, y la auditoría ordena por `en`. Decisión: el `Circuito` da `recibidoEn` a los mensajes simulados y `ahora` al Gestor con un reloj estrictamente creciente (inyectable en tests). Los mensajes de la bandeja de demo conservan su fecha.
- **D6 · Cuidado con los duplicados en el E2E.** En el prototipo, un tercer mensaje de Laura «NDA con Acme SA para evaluar integración» se fusionó (duplicado) con el P-0001 ya completado. La fusión no mira el estado: es regla del Intake y no se cambia. El E2E del duplicado por chat usa otra contraparte y otro propósito.

### Deducidas del ticket, el perfil, `docs/decisiones.md` o patrones del repo
- **D7 · La API de permisos lee del circuito, no de `FICHAS`.** `consultarEstado` y `crearManejador` ya reciben `Dependencias { lectura, registro }` inyectables (#22 lo dejó así a propósito). El servidor local monta ese mismo manejador para `GET /pedidos/{id}/estado`, con `lectura` = `fichaDe` sobre Intake y Gestor y un `RegistroAccesos` propio que alimenta la auditoría. El código de `api-permisos/` no cambia y su `npm start` sigue andando aparte con `FICHAS`. Va en el mismo proceso y origen porque la v1 no tiene despliegue (`decisiones.md`, «Fuera de la v1»), la API no tiene CORS y así el 404, las cabeceras y el registro son los de #22, sin copia.
- **D8 · La autorización de las escrituras es `decidir`.** Ya chequea `usuario_desconocido`, `no_es_de_legales`, `otra_tarea`, `ya_tomado` y `no_es_responsable`, con `por` = identidad de `X-User` y nunca un campo del body (`decisiones.md`: «la autorización se decide en el servidor»). El front muestra el error, no lo decide.
- **D9 · Las listas se filtran en el servidor con la misma regla.** El tablero de Legales responde 404 si `X-User` no es de Legales. Cada fila se arma con `camposVisibles(u, fichaDe(...))`, que para `legales_otro` da estado, responsable y falta, más `id` y `tipo`. `tipo` no es contenido: aparece en los hechos, y `CLAVES_CONTENIDO` no lo incluye. «Mis pedidos» devuelve solo IDs, y el estado de cada uno se pide a `GET /pedidos/{id}/estado`, como dice el ticket. La búsqueda por ID va por la misma API, así que ajeno e inexistente dan el mismo «no encontrado».
- **D10 · Notificaciones: cada identidad ve las suyas.** Son las de `para === email`. La notificación de P solo lleva estado y faltan, campos que la tabla le permite al solicitante de P. Mostrar la bandeja entera le daría a Beto el estado de pedidos ajenos, y la tabla dice «Otro empleado: nada». El «aviso de que faltan datos» del E2E es la notificación `faltan_datos` de #23 (el ticket nombra a #23), no el `Aviso` interno del Intake.
- **D11 · Solo se responde en el hilo de un mensaje propio.** El Intake asocia por hilo sin exigir que el remitente sea solicitante, y suma al que responde como solicitante. Si el simulador dejara elegir cualquier hilo, Beto podría sumarse a un pedido ajeno y verlo (riesgo alto del perfil: «fusión de pedidos entre solicitantes»). Decisión: el `Circuito` guarda los `idOrigen` enviados por cada remitente (a mano o de la demo) y `respondeA` tiene que ser uno de los suyos. Si no, 404. El simulador no muestra cuerpos ni asuntos: ni de lo enviado ni de la demo (solo nombre de archivo y canal). La carga entera de la demo devuelve solo conteos.
- **D12 · Remitente y `idOrigen` los arma el servidor.** El remitente es el email de la identidad de `X-User`. Los mensajes de la demo conservan su remitente, porque `directorio.json` usa los mismos emails `@empresa.test` que `USUARIOS`. Los `idOrigen` son `sim-<n>@empresa.test` (correo) o `chat:sim-<n>` (chat), y `hiloOrigen = [respondeA]`. Así se respetan las convenciones de los lectores y no hay datos reales.
- **D13 · Los botones son los comandos del contrato, uno por uno.** Tomar, escalar, subir versión, marcar listo y completar. `decidir` exige `marcar_listo` antes de `completar`, y el estado `listo_para_entrega` es parte del contrato. El servidor no inventa un «completar» compuesto. El front genera el `requestId` por acción (`crypto.randomUUID()`), así un doble clic da `sin_cambio` gracias a la idempotencia de `decidir`.
- **D14 · El orden al subir versión es contenido no vacío, Gestor y después repositorio.** El `Circuito` rechaza el contenido vacío (400) y calcula `sha256` y `bytes`. Primero va `ejecutar(subir_version)`, que autoriza, y solo si queda `aplicado` se llama a `subirVersion` del repositorio. Así nadie sube un documento a un pedido que no tomó. El tope es 1 MB por archivo (413).
- **D15 · El paquete sigue el perfil.** `front/package.json` lleva `"type": "module"` y `engines.node >=26` (en Node 24 corre igual, como los otros tres). Scripts: `start` = `node servidor/main.ts`, `typecheck` = `tsc --noEmit`, `test` = `node --test 'test/**/*.test.ts' && playwright test`. El E2E queda dentro de `npm test`, así que «verificar» lo incluye. Puerto: `PUERTO`, por defecto 8024, solo `127.0.0.1` (patrón de #22). Playwright levanta el servidor con `webServer` en un puerto propio, `workers: 1`, un spec serial por flujo y un servidor nuevo por corrida (estado en memoria, sin endpoint de reinicio). La PR suma `cd front && npm ci` a «preparar», `cd front && npm run typecheck && npm test` a «verificar» y `(cd front && npm ci && npm test)` a «probar la PR».
- **D16 · Sin framework de UI.** TS con funciones que arman el DOM y un único `estado` del cliente: identidad elegida y última respuesta. El cliente no guarda permisos. Es la solución más chica: el repo no tiene ninguna librería de UI y el perfil prohíbe sumar complejidad sin necesidad.
- **D17 · Guía visual mínima propia, en `front/README.md` y como variables CSS en `estilos.css`.** Parte de la paleta del diagrama del repo (Open Color), para que se lea igual:
  - Texto `#1e1e1e`, secundario `#495057`, borde `#ced4da`, fondo `#f8f9fa`, superficie `#ffffff`, acción primaria `#1971c2`, Legales `#7048e8`, error `#c92a2a`.
  - Estados: incompleto `#ffc9c9`, en Triage `#e9ecef`, en ruta `#a5d8ff`, listo `#ffec99`, completado `#b2f2bb`, aviso `#fff9db`. El texto del estado siempre va escrito, nunca solo el color.
  - Tipografía `system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif`: 16 px base, 14 px secundaria, 20/24 px títulos.
  - Espaciado en múltiplos de 4 (4, 8, 12, 16, 24, 32) y radio 6 px.
  - Una columna por debajo de 720 px. Desde 720 px, dos columnas: navegación por rol a la izquierda y contenido a la derecha.
  - Objetivos táctiles de 44 px como mínimo, foco visible (contorno 2 px `#1971c2`) y tablas que en teléfono pasan a tarjetas.
  - El E2E corre en 390×844 y 1280×800 y además chequea que no haya scroll horizontal (`scrollWidth <= innerWidth`).
- **D18 · El navegador oculta lo que no corresponde, pero no decide.** La pestaña de Legales no aparece para Beto, aunque eso es solo comodidad. El E2E también le pega directo al endpoint como cada rol (`page.request` con `X-User`), para probar que el servidor niega aunque el front mostrara el botón.
- **D19 · `Store` no tiene `pedidoPorId`: se usa `leerResultado().pedidos`.** Con la escala de la demo alcanza y evita tocar `intake/`.
- **D20 · README.** El README raíz suma «Cómo levantarlo» y «Cómo recorrer el flujo», actualiza la tabla de piezas y la estructura (`front/ … (#24)` sin «pendiente») y deja de decir que el código no está. Siguen pasando `app/test/contrato/docs.test.ts` (exige `front/` en «Estructura») y `app/test/modulos/docs.test.ts`. `app/test/gestor/docs.test.ts` exige «Mock sin estado en» en las filas de Triage y Gestor: se actualiza solo si Q1 cambia el Gestor.

## Design Questions

### Q1 · El circuito necesita que tomar, subir y completar se vean después, pero el dueño decidió en #21 que el Gestor y el repositorio sean mocks sin estado
El mock devuelve siempre `aplicado`, no saca el pedido de la cola y su `leerDesde` repite cuatro hechos fijos. Con eso no se cumplen los pasos 2, 3 y 5 del E2E ni el criterio de que la auditoría y las métricas reflejen los pasos. En #21 el dueño descartó explícitamente «un mock con un Map mínimo».
- **A · Gestor y repositorio en memoria dentro de `app/src/gestor/`.** Nuevas fábricas, por ejemplo `crearGestorEnMemoria` y `crearRepositorioEnMemoria`, que aplican `decidir` (ya está en el contrato y testeada) y guardan en un `Map` con hechos `gestor:<n>`. Los mocks de #21 quedan como están para sus tests. El servidor solo los conecta. El estado del pedido queda en su módulo, como dice `decisiones.md` («Gestor con estados y quién tomó cada pedido»). Hay que actualizar la fila del README y `app/test/gestor/docs.test.ts`.
- **B · El mismo estado, pero dentro de `front/servidor`.** Un envoltorio sobre `decidir`, sin tocar `app/`. Respeta la letra de #21, pero el Gestor real termina viviendo en el servidor de la demo, separado de su módulo, y el ticket dice que #24 «no reimplementa» el Gestor.
- **C · Mantener los mocks.** El front muestra lo que devuelven. Es lo más chico y no contradice a #21, pero el E2E no puede verificar «lo toma, sube y completa», «el solicitante ve quién lo tomó» ni la auditoría y las métricas del flujo. Habría que bajar esos criterios.
- **Recommendation: A.** Es la única que cumple el ticket con un solo dueño del estado del Gestor y sin lógica nueva: la regla es `decidir`. El trade-off es que revierte en parte una decisión explícita del dueño y suma estado y tests a `app/`.

### Q2 · ¿Quién ve la auditoría y las métricas?
La tabla «Qué ve cada uno» cubre campos de un pedido, no estas vistas. La auditoría lista, por pedido, quién hizo qué y los estados `de`/`a`, e incluye los accesos: qué usuario consultó qué pedido, lo que deja inferir quién es solicitante de qué. Las métricas son agregadas, pero `completadosPorPersonaSemana` nombra personas de Legales. Las notificaciones quedan resueltas en D10.
- **A · Solo identidades de Legales, para las dos.** Es coherente con que `legales_otro` ya ve estado y responsable de todos los pedidos. Solicitantes y Beto reciben 404. Para mostrarlas, el dueño elige a una persona de Legales.
- **B · Auditoría solo para Legales y métricas para cualquier identidad.** Las métricas no tienen IDs de pedido ni emails, pero sí exponen la carga por persona de Legales a cualquier empleado.
- **C · Un panel de «observador de la demo» sin identidad, visible siempre.** Muestra todo sin contenido. Es cómodo para la demo, pero suma un rol que no está en el contrato ni en la tabla y abre una pantalla que le muestra estados ajenos a cualquiera.
- **Recommendation: A.** Es la que menos amplía lo que ya permite la tabla y no inventa roles. El trade-off es que, para ver la auditoría en la demo, hay que cambiar a una identidad de Legales.

### Q3 · ¿La vista de Legales le muestra contenido al responsable, y por dónde se autoriza?
La tabla dice que la persona de Legales que tomó P ve contenido y adjuntos. Pero la API de permisos solo tiene `GET /pedidos/{id}/estado` (nunca devuelve contenido) y sus endpoints nuevos están fuera de la v1. El ticket no pide mostrar contenido. Para el Intake, «contenido» son los `campos` extraídos (contraparte, propósito, objeto, plazo) y los metadatos de adjuntos. Para el repositorio, las versiones subidas.
- **A · Ninguna pantalla muestra contenido en la v1.** Todas las vistas usan solo estado, responsable, falta, id y tipo, y el E2E verifica la ausencia de contenido con cada rol. Es lo más chico y seguro, pero la fila «Legales que tomó P: ✔ contenido» no se ve en la demo y el responsable trabaja el pedido «a ciegas».
- **B · `GET /api/pedidos/{id}/contenido` en el servidor local.** Lo autoriza `camposVisibles(u, fichaDe(...))`, que tiene que incluir `contenido`. Devuelve `campos`, adjuntos (`nombre`, `tipoMime`, `bytes`) y versiones del repositorio (`version`, `bytes`, `subidoPor`, `en`, `link` interno, nunca los bytes del documento). Cualquier otro caso da el 404 único, y cada consulta queda en el `RegistroAccesos`. El E2E verifica que Carla, como responsable, lo ve y que Pablo (Legales, otro), Laura y Beto reciben 404. Es un segundo punto de autorización fuera de `api-permisos/`, con la misma regla del contrato.
- **C · Sumar el endpoint de contenido a `api-permisos/`.** Concentra toda lectura autorizada en el servicio de permisos, pero contradice «Endpoints de escritura/nuevos fuera de la v1» y toca el paquete de riesgo alto.
- **Recommendation: B.** Muestra las cuatro filas de la tabla, que es lo que el criterio «el E2E lo verifica con cada rol» busca probar, y usa la regla del contrato sin tocar `api-permisos/`. El trade-off es que agrega una superficie de lectura de contenido que hay que cuidar (claves exactas en tests de privacidad), además de la API de #22.

## Resolved Design Questions

## Patterns to follow

**Inyectar la lectura en la API de permisos** (actual, `api-permisos/src/main.ts`):
```ts
const server = await escuchar({ lectura: lecturaEnMemoria(Object.values(FICHAS)), registro: new RegistroAccesos() }, puerto);
```
Propuesto (`front/servidor/http.ts`): mismo manejador, otra lectura.
```ts
const permisos = crearManejador(circuito.permisos);           // { lectura: { ficha: fichaDelCircuito }, registro }
if (ruta.startsWith('/pedidos/')) return permisos(req, res);   // 404, cabeceras y registro de #22, sin copia
```

**Una sola salida de denegación** (actual, `api-permisos/src/http.ts`):
```ts
const CUERPO_404 = Buffer.from(JSON.stringify({ error: 'no encontrado' }));
function noEncontrado(res: ServerResponse): void { res.writeHead(404, cabeceras(CUERPO_404.length)); res.end(CUERPO_404); }
```
Propuesto: `front/servidor/http.ts` usa la misma función para identidad desconocida, tablero sin rol, `respondeA` ajeno y contenido denegado.

**Resultados como uniones por `clase`** (actual, `Decision` en `app/src/contrato/gestor.ts`). Propuesto:
```ts
export type ResultadoEnvio =
  | { readonly clase: 'procesado'; readonly pedidoId: string; readonly idOrigen: string }
  | { readonly clase: 'ya_procesado'; readonly idOrigen: string }
  | { readonly clase: 'error'; readonly error: 'cuerpo_vacio' | 'hilo_ajeno' | 'canal_invalido' };
export type ResultadoAccion = { readonly clase: 'aplicado' | 'sin_cambio' } | ({ readonly clase: 'error' } & ErrorGestor) | { readonly clase: 'error'; readonly error: 'contenido_vacio' | 'muy_grande' };
```

**Decidir y después guardar, sin `await` entre medio** (propuesto en #21 y usado en el prototipo D3; para Q1 = A):
```ts
#aplicar(c: ComandoGestor): Decision {
  const d = decidir(this.#pedidos.get(c.pedidoId), c, { ahora: this.#ahora(), usuario: usuarioPorId });
  if (d.clase === 'aplicado') {
    this.#pedidos.set(d.pedido.id, d.pedido);
    this.#hechos.push(Object.freeze({ id: cursor('gestor', this.#hechos.length + 1), ...d.hecho }));
  }
  return d;
}
```

**Bombear el Intake hacia Triage con un cursor de un solo dueño** (propuesto, `Circuito`, dentro de `enSerie`):
```ts
const l = await store.leerDesde(this.#cursorIntake);
if (l.clase !== 'ok') throw new Error('cursor del Intake inválido');
for (const h of l.hechos) for (const c of comandosDeTriage(h)) await gestor.ejecutar(c);
this.#cursorIntake = l.cursor;
```

**HTTP real en tests con puerto 0** (actual, `api-permisos/test/http.e2e.test.ts` con `escuchar(deps, 0)`). Propuesto: `front/test/http.test.ts` levanta `iniciar({ puerto: 0, reloj })` y prueba cada ruta como cada rol con `node:http`. El E2E de Playwright cubre el flujo en navegador.

**Privacidad por claves exactas** (actual, tests `privacidad.test.ts` con `CLAVES_CONTENIDO`). Propuesto: `front/test/privacidad.test.ts` recorre las respuestas de todas las rutas `/api/*` como cada identidad. Verifica que ninguna tenga claves de `CLAVES_CONTENIDO` (salvo `/contenido` para el responsable si Q3 = B) y que ningún texto de `cuerpo` o `asunto` enviado aparezca en ninguna respuesta.

<!-- Respuestas del dueño (2026-12-07), crudas; el architect las integra en «Resolved Design Questions» -->
## Respuestas del dueño
- **Q1 → A · Estado en `app/src/gestor/`.** `crearGestorEnMemoria` y `crearRepositorioEnMemoria` aplican `decidir` y guardan en un `Map`; los mocks de #21 quedan intactos.
- **Q2 → Ninguna de las opciones: solo admins.** Repreguntado: el rol `admin` se agrega **al contrato** (`ROLES`, unión `Usuario`, un usuario ficticio `@empresa.test`). Sobre los pedidos, `rolSobre` lo trata como otro empleado: 404 en todo pedido y nunca contenido. Auditoría y métricas solo para admin; el resto recibe 404.
- **Q2b → La bandeja de notificaciones completa es solo para admin.** Cada solicitante ve solo los avisos dirigidos a su email; Legales y otros empleados no ven avisos ajenos.
- **Q3 → Un solo endpoint por pedido que responde según los permisos, en `api-permisos/`.** El dueño preguntó si no era mejor un endpoint único en lugar de dos («estado, contenido o nada»); se explicó y eligió: extender `consultarEstado` para que, cuando `camposVisibles` incluya `contenido`/`adjuntos`, los devuelva, en la ruta nueva `GET /pedidos/{id}`. `GET /pedidos/{id}/estado` queda igual (#22 y el ticket). Nunca se devuelven los bytes del documento. El servidor local no autoriza contenido por su cuenta.
