---
task: issue-24-front-servidor-local
type: tareas
fuente: 04-spec-funcional-front-servidor-local.md y 05-spec-tecnica-front-servidor-local.md
---

# Tareas · front y servidor local (#24)

12 tareas en orden. «04» es la spec funcional y «05» la técnica; cada tarea cita las secciones que necesita. Antes de empezar: `npm ci` en `intake/`, `app/` y `api-permisos/` (y en `front/` desde T4). Reglas de todo el issue: solo datos ficticios `@empresa.test`, nada de contenido a servicios externos, no tocar `.github/workflows/`, no cambiar reglas del Intake, del Triage, de `decidir` ni de `QUE_VE`.

## Acoplamiento

| Grupo | Tareas (en orden) | Por qué van juntas |
|---|---|---|
| **G1 · contrato y permisos** (mismo implementador) | T1 → T3 | T3 usa `LecturaContenido`, `DetallePedido`, `AdjuntoVisible` y el admin que crea T1. |
| **G2 · Gestor en memoria y servidor** (mismo implementador) | T2 → T4 → T5 → T6 → T7 → T8 → T9 → T10 | T5 usa `GestorEnMemoria` (T2). T4 a T8 escriben el mismo estado: `Circuito`, `src/servidor/http.ts` y el `estado` del navegador. T9 y T10 usan las rutas y los `data-testid` que crean T5 a T8, y sus fallas se arreglan en esos archivos. |
| **Independientes** | T11, T12 | T11 escribe solo docs y tests de docs. T12 solo verifica. |

**Entre G1 y G2:** T2 y T4 pueden avanzar en paralelo con G1. T5 empieza cuando T1 y T3 están terminados y usa sus firmas tal como las fija 05 §2.2 y §3.1. Si G2 necesita cambiarlas, frena y lo resuelve el implementador de G1: esas firmas son una interfaz compartida y tienen un solo dueño.

## T1 · Contrato: rol admin y tipos de lectura de contenido
- **Grupo:** G1 (crea la interfaz que usan T3 y T5).
- **Archivos:** borrar `app/src/contrato/*.js` (artefactos sin trackear del prototipo D2 de la discusión; `git status` los muestra como `??`). Editar `app/src/contrato/usuarios.ts`, `permisos.ts` y `ficticios.ts`. Tests: `app/test/contrato/tipos.test.ts`, `ficticios.test.ts`, `permisos.test.ts` y `gestor.test.ts`.
- **Estado que escribe:** tipos del contrato (`ROLES`, `Usuario`, `Admin`, `esAdmin`, `CampoContenido`, `AdjuntoVisible`, `ContenidoPedido`, `DetallePedido`, `LecturaContenido`) y el dato `USUARIOS` (+ `irene`).
- **Pasos:** aplicar 05 §2.1, §2.2 y §2.3. Actualizar los tests de 05 §8.1 (filas de `app/test/contrato`). Sumar `test('CA-F5: …')` en `permisos.test.ts` (`rolSobre(irene, ficha con su email en solicitantes) === 'otro_empleado'` y `camposVisibles` da `[]`) y en `gestor.test.ts` (`decidir` con `por: 'irene'` da `no_es_de_legales`).
- **CA:** CA-F5.
- **Verificación:** `cd app && npm run typecheck && npm test && cd ../api-permisos && npm run typecheck && npm test && cd ../intake && npm run typecheck`
- **Depende de:** nada.

## T2 · Gestor y repositorio con estado en memoria
- **Grupo:** G2 (crea `GestorEnMemoria`, que usa T5).
- **Archivos:** `app/src/gestor/memoria.ts` (nuevo) y `app/test/gestor/memoria.test.ts` (nuevo). No tocar `gestor.ts` ni `documentos.ts` (mocks de #21).
- **Estado que escribe:** pedidos del Gestor y hechos `gestor:<n>`; versiones y sus bytes.
- **Pasos:** implementar 05 §2.4. Tests (nombres `CA-F14` a `CA-F17`): ingresar y asignar ruta dejan el pedido en la cola; Julia tomar da `otra_tarea`; Carla tomar lo saca de la cola; Pablo después da `ya_tomado`; el mismo `requestId` da `sin_cambio` sin hecho nuevo; escalar lo deja en revisión especializada sin responsable y fuera de plantilla da `transicion_invalida`; `subir_version` de un no responsable da `no_es_responsable`; completar antes de listo da `transicion_invalida`; listo y completar aplican; `leerDesde` con `null`, cursor válido, cursor pasado del final y cursor de otro origen; los hechos tienen las claves exactas de `app/test/gestor/privacidad.test.ts` y ninguna de `CLAVES_CONTENIDO`. Repositorio: vacío → `contenido_vacio`; versiones 1 y 2; `vigente` es la última; mismo `requestId` y mismo contenido → `sin_cambio`; mismo `requestId` con otro contenido → `request_id_reusado`; `contenido(id, v)` devuelve una copia.
- **CA:** CA-F14, CA-F15, CA-F16, CA-F17 (nivel módulo).
- **Verificación:** `cd app && npm run typecheck && npm test` (incluye `app/test/gestor/reglas.test.ts`: `memoria.ts` solo importa `../contrato/index.ts` y `node:crypto`).
- **Depende de:** nada.

## T3 · API de permisos: `GET /pedidos/{id}` según permisos
- **Grupo:** G1 (usa la interfaz de T1; crea `consultarPedido`, `RUTA_PEDIDO` y `Dependencias.contenido`, que usa T5).
- **Archivos:** `api-permisos/src/consulta.ts`, `api-permisos/src/http.ts`; tests `api-permisos/test/pedido.test.ts` (nuevo), `http.e2e.test.ts`, `privacidad.test.ts`, `ayudas.ts` (sumar `contenidoFicticio()` sobre `P-0004` con campos, un adjunto y una versión, y `contenidoTrampa()` con claves extra). No tocar `main.ts` ni el README (va en T11).
- **Estado que escribe:** ninguno nuevo; cada consulta a la ruta nueva deja un `HechoPermisos` en el registro, como `/estado`.
- **Pasos:** implementar 05 §3.1 y §3.2 (extraer `autorizar` sin cambiar `consultarEstado`). Tests: la tabla de 05 §3.3 en unitario y por HTTP, incluidos `irene`, desconocido y `P-9999` con el 404 idéntico; espía de `detalle` con 0 llamadas para solicitante, Legales otro y denegados; un hecho por consulta; sin `contenido` en deps, el responsable recibe `contenido: {campos: {}, versiones: []}` y `adjuntos: []`; `detalle` que rechaza → 404 y una sola línea `AVISO_CONTENIDO`; `contenidoTrampa` no deja salir claves extra; `/estado` sin `contenido` ni `adjuntos` para el responsable aunque haya fuente. Actualizar CA-P10 según 05 §8.1.
- **CA:** CA-F22, CA-F23, CA-F25, CA-F31 (parte de `api-permisos`).
- **Verificación:** `cd api-permisos && npm run typecheck && npm test`
- **Depende de:** T1.

## T4 · Paquete `front/`: esqueleto, servidor HTTP, estáticos y selector
- **Grupo:** G2 (crea `http.ts`, `iniciar` y el `estado` del navegador, que extienden T5 a T8).
- **Archivos:** `front/package.json`, `front/package-lock.json` (con `npm install` la primera vez), `front/tsconfig.json`, `front/.gitignore`, `front/src/servidor/{main,http,estaticos,reloj}.ts`, `front/publico/{index.html,estilos.css}`, `front/src/navegador/{app,api,dom,textos}.ts`; tests `front/test/{ayudas,arranque,paquete,reglas,http}.test.ts` (`ayudas.ts` sin `.test`).
- **Estado que escribe:** `estado` del navegador (identidad elegida). En el servidor, ninguno todavía.
- **Pasos:** 05 §4.1, §4.2, §4.3 (por ahora `iniciar` sin `Circuito`; T5 lo conecta), §4.7, §4.8 (solo `GET /api/usuarios`, resolución de `X-User`, cuerpo JSON y 404 único para el resto), §4.9 (selector, navegación por rol, `api.ts`, `dom.ts`, `textos.ts`, `mensaje-global`) y la guía visual de 03 D17 en `estilos.css`. Tests: arranque como proceso hijo (línea exacta, `PUERTO`, `PUERTO` inválido → código 1 y línea fija), claves exactas de `/api/usuarios` (11, sin `email`), 404 único para `X-User` ausente, repetido, `Ana` y desconocido, estáticos (`/`, `/estilos.css`, `/navegador/app.ts` sin tipos, rechazo de `..`, `%2e`, `/navegador/x.js` y `src/servidor`), cabeceras CSP y `nosniff`, paquete según CA-F3, y reglas de 05 §4.9 sobre `src/navegador` (solo `import type` de afuera, sin `innerHTML` ni las funciones del contrato), un solo `.listen(` en `http.ts` con `127.0.0.1`, sin `console.` en `src/`, solo correos `@empresa.test`.
- **CA:** CA-F1, CA-F3, CA-F4 (servidor), CA-F33 (reglas de fuentes), CA-F36 (región `aria-live` en el HTML).
- **Verificación:** `cd front && npm ci && npm run typecheck && npm run test:unit`
- **Depende de:** T1 (las 11 identidades).

## T5 · Circuito: mensajes a mano, bombeo a Triage, API de permisos y «Mis pedidos»
- **Grupo:** G2 (crea el `Circuito`; usa `GestorEnMemoria` de T2 y `Dependencias`/`crearManejador` de T3).
- **Archivos:** `front/src/servidor/{circuito,ficha}.ts` (nuevos), `front/src/servidor/http.ts`, `front/src/navegador/{simulador,pedidos}.ts`, `front/src/navegador/app.ts`; tests `front/test/{simulador,circuito,solicitante}.test.ts`, `front/test/arranque.test.ts` (reinicio) y `front/test/ayudas.ts` (`levantar`, `pedir`, `TRAMPAS`).
- **Estado que escribe:** `Store` del Intake, pedidos del Gestor (por bombeo), registro de accesos, mapa `m-<n>`, contador de `idOrigen`, cursor del Intake y reloj.
- **Pasos:** 05 §4.3 (`iniciar` arma el `Circuito` y monta `crearManejador(circuito.permisos)` para `/pedidos/…`), §4.4 (`enSerie`, bombeo, `recibir`, `enviados`, `misPedidos`, `permisos.lectura`, `permisos.contenido`; el resto de los métodos puede quedar para T6–T8), §4.5 y las rutas de §4.8 `POST /api/simulador/mensajes`, `GET /api/simulador/enviados` y `GET /api/mis-pedidos`. Navegador: formulario del simulador a mano y «Mis pedidos» con «Buscar por ID» (05 §4.9 y la tabla de `data-testid`). Tests con los textos de 04 (`T-INC`, `T-RESP`): pedido incompleto con falta `contraparte, proposito`; la respuesta en el hilo lo deja `en_plantilla` por `/estado`; errores de CA-F7; admin → 404; `respondeA` ajeno o inexistente → 404 idéntico y sin pedidos nuevos; «Enviados» sin cuerpo ni asunto; `misPedidos` solo con lo propio y vacío para Irene; Beto con el ID de Laura y con `P-9999` → 404 idéntico salvo `Date`, y cada uno deja `acceso_denegado`; tras reiniciar el proceso no queda ningún pedido y no hay `*.sqlite`/`*.db` nuevos en el repo.
- **CA:** CA-F2, CA-F6, CA-F7, CA-F8, CA-F11 (estado y faltantes), CA-F12 (estado en plantilla), CA-F19, CA-F21.
- **Verificación:** `cd front && npm run typecheck && npm run test:unit`
- **Depende de:** T2, T3, T4.

## T6 · Vista de Legales: tablero, acciones, versiones y detalle
- **Grupo:** G2 (extiende el `Circuito` y `http.ts` de T5).
- **Archivos:** `front/src/servidor/{circuito,http}.ts`, `front/src/navegador/{legales,app,textos}.ts`; test `front/test/legales.test.ts`; `front/test/ayudas.ts` (`flujoBasico`).
- **Estado que escribe:** pedidos y hechos del Gestor (acciones), versiones del repositorio.
- **Pasos:** 05 §4.4 (`tablero`, `accion`, `subirVersion`, `TOPE_VERSION`) y las rutas `/api/legales/*` de §4.8. Navegador: secciones del tablero, botones por fila (Tomar solo en la cola de la propia tarea), subida de archivo en base64, «Abrir por ID» y el detalle que dibuja lo que trae `GET /pedidos/{id}` (05 §4.9). Tests: claves exactas de las filas (sin `contenido` ni `adjuntos`, ni para el responsable); secciones vacías; los casos de CA-F14 a CA-F17 por HTTP con los códigos de 05 §4.8 (409 con el detalle del error, 400, 413); el repositorio no guarda nada si `decidir` falla; Laura, Beto e Irene reciben 404 en las tres rutas con ID existente e inexistente y el Gestor no suma hechos; `GET /pedidos/{id}` de Carla trae contenido con los campos `Acme SA` y `evaluar integracion` y la versión subida, Pablo y Laura 4 claves; Laura ve `completado` y `responsable: carla` por `/estado`.
- **CA:** CA-F12 (cola), CA-F13, CA-F14, CA-F15, CA-F16, CA-F17, CA-F18, CA-F20, CA-F22 (desde el front), CA-F24 (servidor).
- **Verificación:** `cd front && npm run typecheck && npm run test:unit`
- **Depende de:** T5.

## T7 · Bandeja de demo
- **Grupo:** G2 (extiende el `Circuito`, `http.ts` y `simulador.ts`).
- **Archivos:** `front/src/servidor/demo.ts` (nuevo), `front/src/servidor/{circuito,http}.ts`, `front/src/navegador/simulador.ts`; test `front/test/demo.test.ts`.
- **Estado que escribe:** `Store` del Intake, pedidos del Gestor (por bombeo), mapa `m-<n>`.
- **Pasos:** 05 §4.6, `archivosDemo` y `cargarDemo` de §4.4, y las rutas de demo de §4.8. Navegador: selector de archivo, «Mandar» y «Cargar todo» (05 §4.9). Tests: la lista tiene 20 archivos con canal y sin asuntos ni cuerpos; un archivo se procesa con su remitente original y repetido da `repetidos: 1`; `../directorio.json`, `/etc/passwd` y `correo/x.eml` dan 404; carga entera en un servidor nuevo: `{procesados: 19, repetidos: 0, errores: 1}`, 11 pedidos en el Intake y 9 pedidos en las colas del tablero según su ruta; la segunda carga da `{procesados: 0, repetidos: 19, errores: 1}`.
- **CA:** CA-F9, CA-F10.
- **Verificación:** `cd front && npm run typecheck && npm run test:unit`
- **Depende de:** T6 (el tablero, para verificar las colas).

## T8 · Avisos, auditoría y métricas
- **Grupo:** G2 (extiende el `Circuito`, `http.ts` y el navegador).
- **Archivos:** `front/src/servidor/{circuito,http}.ts`, `front/src/navegador/{transversales,app}.ts`; test `front/test/transversales.test.ts`.
- **Estado que escribe:** bandeja, entradas de auditoría e indicadores (por `sincronizar()` de #23).
- **Pasos:** 05 §4.4 (`notificaciones`, `auditoria`, `metricas`) y sus rutas de §4.8. Navegador: «Avisos» para todos, «Auditoría» con filtro y «Métricas» en tabla para el admin (05 §4.9). Tests con `flujoBasico`: Laura tiene `faltan_datos`, `tomado` y `completado` de su pedido y nada más; Carla, Pablo y Beto, nada ajeno; Irene, la bandeja completa; claves exactas de cada aviso (las de #23) y emails solo en `para`; auditoría y métricas dan 404 a las 10 identidades que no son admin; la auditoría filtrada contiene la subsecuencia de CA-F28 en orden y sin contenido; los indicadores de CA-F28.
- **CA:** CA-F11 (aviso), CA-F26, CA-F27, CA-F28.
- **Verificación:** `cd front && npm run typecheck && npm run test:unit`
- **Depende de:** T6.

## T9 · Tests de fusión, privacidad y logs
- **Grupo:** G2 (usa las rutas de T5 a T8; si un test falla, el arreglo va en esos archivos).
- **Archivos:** `front/test/{fusion,privacidad,logs}.test.ts` (nuevos). Solo se tocan archivos de `src/` si un test destapa un error.
- **Estado que escribe:** ninguno (solo tests).
- **Pasos:** implementar lo de 05 §8.3 para fusión, privacidad y logs. Fusión con los textos verificados de 04 y 03 D6: (a) Beto «Consulta sobre P-NNNN, como va?»; (b) `respondeA` ajeno e inexistente; (c) Ana con `T-DUP-1` después de Diego; (d) Diego `T-DUP-1` + `T-DUP-2` = un ID y una fila. Privacidad: flujo con `TRAMPAS` en asuntos y cuerpos (palabras que el Intake no extrae como campos), recorrido de todas las rutas de 05 §4.8 y §3 como las 11 identidades, claves exactas por ruta y ninguna clave de `CLAVES_CONTENIDO` salvo `GET /pedidos/{id}` del responsable. Logs: proceso hijo `node src/servidor/main.ts` con `PUERTO` libre, flujo por HTTP, stdout = solo la línea de arranque y stderr solo líneas fijas `front: …`, `api-permisos: …` o del `ExperimentalWarning`, sin trampas, valores de campos, IDs de pedido ni `@`.
- **CA:** CA-F8 (fusión), CA-F29 (servidor), CA-F30, CA-F31, CA-F32.
- **Verificación:** `cd front && npm run typecheck && npm run test:unit`
- **Depende de:** T8.

## T10 · E2E en navegador (Playwright 1.64.1, teléfono y escritorio)
- **Grupo:** G2 (usa los `data-testid` de T4 a T8; un ajuste de selector o de CSS se hace en esos archivos).
- **Archivos:** `front/playwright.config.ts`, `front/e2e/{ayudas,circuito.spec,diseno.spec}.ts` (`ayudas.ts` sin `.spec`); `front/publico/estilos.css` y `front/src/navegador/*.ts` solo si hace falta.
- **Estado que escribe:** ninguno propio (cada proyecto usa su servidor con estado vacío).
- **Pasos:** 05 §4.10. `circuito.spec.ts`, serial y sin IDs fijos: Laura `T-INC` (lee el ID de `sim-resultado`) → aviso de faltan datos en «Avisos» → «Mis pedidos» incompleto → `T-RESP` respondiendo a su mensaje; Pablo ve el ID en `cola-plantilla`; Julia no ve «Tomar» en la cola de plantilla (CA-F13) y su `POST /api/legales/acciones` con `tomar` por `page.request` da 409 `otra_tarea`; Carla toma, sube un archivo ficticio (`Buffer.from('borrador ficticio')`), abre el detalle y ve «Acme SA», marca listo y completa; Pablo «Abrir por ID» sin «Acme SA» ni versiones; Laura ve «Completado» y «Carla Ríos» sin «Acme SA»; Beto busca el ID y `P-9999` → «No encontrado»; Irene ve la subsecuencia de auditoría, las métricas y la bandeja completa; Diego `T-DUP-1` y `T-DUP-2` → mismo ID y una sola tarjeta. En cada identidad: `page.locator('body')` no contiene «Acme SA» ni «evaluar integracion» salvo en `detalle` de Carla, y las pestañas que no corresponden no están. `page.request` con `X-User` de Laura, Beto e Irene contra `/api/legales/tablero`, `/api/legales/acciones` y `/api/auditoria` (según el rol) → 404, y Beto e Irene contra `/pedidos/<ID>` → 404. `diseno.spec.ts`: en cada pantalla, `scrollWidth <= innerWidth`, altura de botones y controles ≥ 44 px, foco visible con teclado, cada estado escrito como texto, botón `disabled` mientras espera y «No se pudo conectar con el servidor» si la ruta falla (`page.route` que aborta).
- **CA:** CA-F4, CA-F6, CA-F11, CA-F12, CA-F13, CA-F14, CA-F16, CA-F17, CA-F19, CA-F20, CA-F21, CA-F24, CA-F26, CA-F27, CA-F28, CA-F29, CA-F33 (por rol), CA-F34, CA-F35, CA-F36.
- **Verificación:** `cd front && npm run typecheck && npm test` (unitarios y E2E en los dos proyectos). Sin `connectOverCDP`: solo el Chromium 1248 del caché de Playwright.
- **Depende de:** T9.

## T11 · Documentación y perfil
- **Grupo:** independiente (solo docs y tests de docs).
- **Archivos:** `README.md`, `front/README.md` (nuevo), `app/README.md`, `api-permisos/README.md`, `docs/decisiones.md`, `docs/issue-workflow.md`; tests `front/test/docs.test.ts` (nuevo), `app/test/gestor/docs.test.ts`, `api-permisos/test/docs.test.ts`.
- **Estado que escribe:** ninguno.
- **Pasos:** aplicar 05 §7 tal cual. Actualizar los dos tests de 05 §8.1 que leen docs (CA-T31 y CA-P3). `front/test/docs.test.ts`: README raíz (`## Cómo levantarlo`, `## Cómo recorrer el flujo`, `cd front && npm start`, `127.0.0.1:8024`, `laura`, `carla`, `pablo`, `beto`, `irene`, `diego`, fila `Front y servidor local`, sin «El código de las piezas todavía no está», `front/` sin «pendiente» en la estructura); `front/README.md` (`npm ci`, `npm start`, `npm run typecheck`, `npm test`, `PUERTO`, `8024`, `1.64.1`, `npx playwright install chromium`, `X-User`, `GET /pedidos/{id}`, `admin`, `en memoria`); `docs/decisiones.md` (punto del admin; la tabla sigue con 4 filas); perfil: las tres filas incluyen los bloques de `front/` de 05 §7 y siguen con dos columnas. No romper los tests de 05 §8.2.
- **CA:** CA-F37, CA-F38, CA-F39.
- **Verificación:** `cd app && npm test && cd ../api-permisos && npm test && cd ../front && npm run test:unit`
- **Depende de:** T10 (documenta comandos, rutas y pantallas ya hechos).

## T12 · Verificación del perfil
- **Grupo:** independiente.
- **Archivos:** ninguno, salvo arreglos que destape la corrida (van al dueño del archivo según los grupos de arriba).
- **Estado que escribe:** ninguno.
- **Pasos:** en un checkout limpio de la rama (`git status` sin `??` en `app/src/contrato`), correr «preparar» y «verificar» del perfil tal como quedaron en `docs/issue-workflow.md`.
- **CA:** CA-F40.
- **Verificación:** `cd intake && npm ci && cd ../app && npm ci && cd ../api-permisos && npm ci && cd ../front && npm ci && cd .. && (cd intake && npm run typecheck && npm test && npm start) && (cd app && npm run typecheck && npm test) && (cd api-permisos && npm run typecheck && npm test) && (cd front && npm run typecheck && npm test)`
- **Depende de:** T1 a T11.

## Cobertura CA → tarea
| CA | Tareas | | CA | Tareas |
|---|---|---|---|---|
| CA-F1 | T4 | | CA-F21 | T5, T10 |
| CA-F2 | T5 | | CA-F22 | T3, T6 |
| CA-F3 | T4 | | CA-F23 | T3 |
| CA-F4 | T4, T10 | | CA-F24 | T6, T10 |
| CA-F5 | T1 | | CA-F25 | T3 |
| CA-F6 | T5, T10 | | CA-F26 | T8, T10 |
| CA-F7 | T5 | | CA-F27 | T8, T10 |
| CA-F8 | T5, T9 | | CA-F28 | T8, T10 |
| CA-F9 | T7 | | CA-F29 | T9, T10 |
| CA-F10 | T7 | | CA-F30 | T9 |
| CA-F11 | T5, T8, T10 | | CA-F31 | T3, T9 |
| CA-F12 | T5, T6, T10 | | CA-F32 | T9 |
| CA-F13 | T6, T10 | | CA-F33 | T4, T10 |
| CA-F14 | T2, T6, T10 | | CA-F34 | T10 |
| CA-F15 | T2, T6 | | CA-F35 | T10 |
| CA-F16 | T2, T6, T10 | | CA-F36 | T4, T10 |
| CA-F17 | T2, T6, T10 | | CA-F37 | T11 |
| CA-F18 | T6 | | CA-F38 | T11 |
| CA-F19 | T5, T10 | | CA-F39 | T11 |
| CA-F20 | T6, T10 | | CA-F40 | T12 |
