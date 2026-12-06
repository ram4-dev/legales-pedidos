---
task: issue-21-triage-gestor
type: spec-funcional
precedencia: 03-design-discussion-triage-gestor.md > 02-research-triage-gestor.md > ticket.md
---

# Spec funcional · Triage y Gestor de pedidos

Qué tiene que poder observar quien usa los módulos `app/src/triage/` y `app/src/gestor/`: quien arma la app (crea el Gestor y lo sincroniza con el Intake), las personas de Legales (por medio de `ejecutar` y `subirDocumento`), la API de permisos (#22, por medio de `ficha`) y los consumidores de hechos (#23, por medio de `leerDesde`). No hay UI: no aplican anchos de pantalla.

Nombres usados abajo (las firmas exactas están en `05-spec-tecnica-triage-gestor.md`):
- **Gestor**: el objeto que devuelve `crearGestor({ intake, ahora })`. Es el único dueño del estado del pedido desde que se deriva, del cursor sobre los hechos del Intake, de lo que la ficha necesita del Intake y del repositorio de documentos ficticio (03 D1).
- **sincronizar**: lee los hechos nuevos del Intake desde el cursor del Gestor, y por cada `derivado_a_triage` aplica `ingresar` y `asignar_ruta` con la ruta que decide el Triage.
- **usuarios ficticios** (del contrato): Legales `carla` y `pablo` (tarea plantilla), `julia` (redacción) y `tomas` (revisión especializada); solicitantes `laura`, `ana`, `sofia`, `martin`, `diego`; otro empleado `beto`. Todos con email `@empresa.test`.
- **sin cambios**: los hechos de `leerDesde(null)`, las tres `cola(ruta)`, la `ficha` del pedido y `documentos.historial` del pedido son iguales antes y después.
- Los errores son **resultados** (`{ clase: 'error', error: … }`), nunca excepciones, salvo que se diga lo contrario.

## Criterios de aceptación

### Triage (reglas de ruteo)

**CA-T1 · `rutaPara` aplica los tres criterios de `decisiones.md` en orden.** (03 D2)
Dados los tres criterios (`plantillaAprobada`, `cambiosContraparte`, `revisionEspecializada`, cada uno `'si'` o `'no'`), cuando se llama a `rutaPara`, entonces:
1. si `revisionEspecializada` es `'si'`, devuelve `revision_especializada`, sin importar los otros dos;
2. si no, y `plantillaAprobada` es `'si'` y `cambiosContraparte` es `'no'`, devuelve `plantilla`;
3. en cualquier otro caso devuelve `redaccion`.
Las 8 combinaciones dan ese resultado.

**CA-T2 · Las reglas son una tabla fácil de cambiar.** (03 D2, ticket «constantes o tablas»)
Dada la tabla `CRITERIOS_POR_TIPO`, cuando se calcula la ruta de cada tipo, entonces `nda` va a `plantilla`, `proveedor` a `redaccion` y `revision_documento` a `revision_especializada`. La tabla tiene una entrada por cada tipo conocido y un comentario que dice que es un supuesto a validar con Legales. La ruta se calcula solo con el `tipo` del hecho: el Triage no lee contenido del Intake.

**CA-T3 · `comandosDeTriage` traduce un hecho del Intake en comandos deterministas.** (03 D3)
Dado un hecho `derivado_a_triage` con `id` `intake:<n>`, `pedidoId` y `tipo`, cuando se llama a `comandosDeTriage`, entonces devuelve exactamente dos comandos, en este orden: `ingresar` (`requestId` = el `id` del hecho, `tipoPedido` = `tipo`) y `asignar_ruta` (`requestId` = `triage:` + el `id` del hecho, `ruta` = la de CA-T2). Para cualquier otra acción del Intake devuelve `[]`. Llamarla dos veces con el mismo hecho da el mismo resultado y no modifica el hecho.

### Sincronizar con el Intake

**CA-T4 · Cada pedido derivado entra a la cola de su ruta.** (ticket CA 1)
Dado un Intake con un pedido derivado, cuando se llama a `sincronizar`, entonces:
- el resultado es `{ clase: 'ok' }`, con el cursor del último hecho leído y `rechazados: []`;
- el pedido aparece en `cola(ruta)` de su ruta, sin responsable, y en ninguna otra cola;
- el Gestor publicó dos hechos: `ingresado` (actor módulo `gestor`, de `null` a `en_triage`) y `ruta_asignada` (actor módulo `triage`, de `en_triage` al estado de la ruta).

**CA-T5 · Releer no duplica nada.** (ticket CA 1, 03 D4)
Dado un Gestor ya sincronizado, cuando:
- se vuelve a llamar a `sincronizar` sin hechos nuevos, entonces devuelve el mismo cursor, no publica hechos nuevos y las colas no cambian;
- la fuente ignora el cursor y devuelve todos los hechos otra vez (o repetidos), entonces el resultado es el mismo que con una fuente correcta: cada pedido una sola vez en su cola y la misma cantidad de hechos del Gestor;
- se crea un Gestor nuevo sobre el mismo Intake y se sincroniza, entonces las colas quedan iguales a las del primero (el Gestor se reconstruye releyendo desde el principio).

**CA-T6 · Un pedido incompleto no entra a ninguna cola hasta que se deriva.** (ticket CA 4)
Dado un pedido con `pedido_creado` y `pedido_incompleto` en el Intake, cuando se sincroniza, entonces no está en ninguna cola y su ficha dice `incompleto` con lo que falta. Cuando después llegan `datos_completados` y `derivado_a_triage` y se vuelve a sincronizar, entonces entra a la cola de su ruta.

**CA-T7 · Un cursor rechazado por el Intake no cambia nada.** (03 D5)
Dado un Intake cuyo `leerDesde` responde `cursor_invalido`, cuando se llama a `sincronizar`, entonces devuelve `{ clase: 'error', error: 'cursor_invalido' }`, no vuelve a leer desde el principio y el Gestor queda sin cambios (incluido su cursor). Si `leerDesde` rechaza la promesa, `sincronizar` rechaza con ese mismo error y el Gestor queda sin cambios.

**CA-T8 · Un hecho que el Gestor rechaza no frena la sincronización.** (03 §2 `ResultadoSincronizacion`)
Dado un Intake que, por un error del productor, publica dos `derivado_a_triage` del mismo pedido con distinto `id`, cuando se sincroniza, entonces no hay excepción, el pedido queda una sola vez en su cola, el segundo `ingresar` no hace nada (`ya_estaba`), el segundo `asignar_ruta` queda en `rechazados` con el `id` del hecho y el error `transicion_invalida`, y el cursor avanza hasta el último hecho.

### Colas y acciones de Legales

**CA-T9 · Una persona de Legales toma un pedido de la cola de su tarea.** (ticket «sin asignación central»)
Dado un pedido en la cola de plantilla, cuando `carla` ejecuta `tomar`, entonces el resultado es `aplicado`, el pedido sale de la cola, su ficha tiene `responsable: 'carla'` y se publica el hecho `tomado` con actor `carla`. Si `carla` y `pablo` lo toman a la vez (sin esperar uno al otro), exactamente uno recibe `aplicado` y el otro `ya_tomado` con el responsable del primero.

**CA-T10 · Nadie toma pedidos fuera de la cola de su tarea.** (ticket CA 3)
Dado un pedido en la cola de plantilla, cuando lo intenta tomar `julia` (redacción), entonces recibe `otra_tarea` (con su tarea y la ruta del pedido). Si lo intenta `laura` (solicitante), recibe `no_es_de_legales`; si lo intenta un ID que no existe, `usuario_desconocido`. En los tres casos, sin cambios.

**CA-T11 · Las transiciones inválidas devuelven un error del contrato y no cambian nada.** (ticket CA 2, 03 D7)
Dado un Gestor con pedidos en distintos estados, cuando se ejecuta cada uno de estos comandos, entonces `ejecutar` no rechaza la promesa, devuelve el error indicado y deja todo sin cambios:

| Caso | Error |
|---|---|
| tomar un pedido que ya tomó otra persona | `ya_tomado` |
| completar un pedido en cola que nadie tomó | `transicion_invalida` |
| escalar un pedido que está en redacción | `transicion_invalida` |
| escalar, pedir datos, subir versión o marcar listo sin ser el responsable | `no_es_responsable` |
| marcar listo un pedido al que le faltan datos | `faltan_datos` |
| cualquier comando sobre un pedido que el Gestor no conoce | `pedido_inexistente` |
| tomar un pedido de otra tarea | `otra_tarea` |
| un usuario que no existe | `usuario_desconocido` |

**CA-T12 · Un pedido se trabaja de punta a punta.**
Dado un pedido en la cola de redacción, cuando `julia` lo toma, pide datos (`contraparte`), después indica que ya no falta nada (`pedir_datos` con lista vacía), sube un documento, lo marca listo y lo completa, entonces cada paso da `aplicado`, la ficha muestra en cada paso el estado, el responsable y lo que falta, el pedido completado no está en ninguna cola y los hechos publicados son, en orden, `ingresado`, `ruta_asignada`, `tomado`, `datos_pedidos`, `datos_pedidos`, `version_subida`, `listo` y `completado`.

**CA-T13 · Escalar pasa un pedido de plantilla a revisión especializada.** (ticket «escalar»)
Dado un pedido en plantilla tomado por `carla`, cuando `carla` lo escala, entonces queda en `en_revision_especializada` sin responsable, aparece en la cola de revisión especializada (en el lugar que le da su orden de ingreso original) y `tomas` lo puede tomar. Después de escalar, `carla` recibe `no_es_responsable` si intenta actuar sobre él.

**CA-T14 · Reintentar un comando es seguro.**
Dado un comando ya aplicado, cuando se lo vuelve a ejecutar con el mismo `requestId` y los mismos datos, entonces devuelve `sin_cambio · repetido` y no publica otro hecho. Con el mismo `requestId` y otros datos (por ejemplo, otro usuario), devuelve `request_id_reusado` y no cambia nada.

**CA-T15 · La cola es por orden de ingreso y solo tiene pedidos libres.** (03 D12)
Dados varios pedidos derivados en distinto orden, cuando se lee `cola(ruta)`, entonces aparecen en el orden en que entraron al Gestor y solo los que están en esa ruta y sin responsable: los tomados, listos y completados no aparecen. Una ruta sin pedidos devuelve `[]`.

### Documento vigente

**CA-T16 · Una sola versión vigente por pedido, con historial y sin links públicos.** (ticket CA 5)
Dado un pedido tomado por su responsable, cuando sube un documento y después otro distinto, entonces `documentos.vigente(id)` es la versión 2, `documentos.historial(id)` tiene las versiones 1 y 2 en orden, `documentos.contenido(id, 1)` devuelve los bytes de la primera, y todos los links tienen la forma `interno:documentos/<id>/v<n>` (ninguno empieza con `http`). Un pedido sin documentos tiene `vigente` `undefined` e `historial` `[]`.

**CA-T17 · Solo el responsable sube documentos, y un rechazo no deja nada.** (03 D8)
Dado un pedido en plantilla, cuando se llama a `subirDocumento`:
- con un usuario que no es el responsable, devuelve `no_es_responsable` y no queda ninguna versión ni hecho;
- sobre un pedido en cola (sin responsable) o completado, devuelve el error de `decidir` y no sube nada;
- con contenido vacío, devuelve `contenido_vacio` y no cambia nada;
- dos veces con el mismo `requestId` y el mismo contenido, la segunda da `sin_cambio · repetido` y queda una sola versión y un solo `version_subida`;
- con el mismo `requestId` y otro contenido, devuelve `request_id_reusado` y no agrega versión.

**CA-T18 · No hay `version_subida` sin documento.** (03 D8)
Dado un pedido tomado por `carla`, cuando alguien llama a `ejecutar` con `subir_version` y un `sha256`/`bytes` que no coinciden con la versión vigente subida por `carla` (o sin ninguna versión), entonces devuelve `sin_documento` y no cambia nada. Si lo llama alguien que no es el responsable, recibe `no_es_responsable` (no `sin_documento`), sin enterarse de nada del repositorio.

**CA-T19 · El repositorio ficticio guarda versiones de forma segura.** (03 D9)
Dado el repositorio en memoria, cuando se suben versiones, entonces las versiones se numeran desde 1 por pedido, el `sha256` y los `bytes` son los del contenido (`sha256` de `abc` = `ba7816bf…`), `en` es la hora del reloj, la idempotencia es por pedido y `requestId` (mismo contenido y autor: `repetido`; otro: `request_id_reusado`), el contenido vacío da `contenido_vacio`, y modificar el arreglo que se subió o el que se recibió no cambia lo guardado.

**CA-T20 · Desde afuera, los documentos solo se leen.** (03 D9)
Dado un Gestor, cuando se mira `documentos`, entonces solo tiene `vigente`, `historial` y `contenido`: no hay forma de subir una versión salvo `subirDocumento` (no compila y en tiempo de ejecución `subirVersion` no existe en `documentos`).

### Ficha (lectura de estado para #22)

**CA-T21 · La ficha de un pedido que sigue en el Intake.** (03 D10)
Dado un Intake con pedidos sin derivar, cuando se sincroniza y se pide `ficha(id)`, entonces un pedido creado sin faltantes da `recibido` con `falta: []` y `responsable: null`; uno incompleto da `incompleto` con lo que falta (sin repetidos y en el orden del contrato); si después completa parte de lo que faltaba, `falta` resta lo completado y sigue `incompleto`, y si completa todo, pasa a `recibido`. Un ID que nadie conoce da `undefined`.

**CA-T22 · La ficha desde que se deriva.** (03 D10, ticket «fuente de verdad»)
Dado un pedido derivado, cuando se pide `ficha(id)`, entonces el estado, el responsable y lo que falta son los del Gestor, y los solicitantes son los del Intake: el creador y los que se sumaron, incluso después de derivar, sin repetir (comparando en minúsculas). Modificar el objeto recibido no cambia la ficha siguiente.

**CA-T23 · Leer la ficha no sincroniza.** (03 D11)
Dado un Gestor sincronizado, cuando el Intake publica un hecho nuevo y se pide `ficha(id)` sin sincronizar, entonces la ficha es la de antes. Después de `sincronizar` refleja el hecho nuevo.

**CA-T24 · La ficha sirve para decidir permisos con el contrato.** (ticket «lectura de estado que usa la API de permisos»)
Dado un pedido derivado de `laura`, tomado por `carla`, cuando se pasa su ficha a `camposVisibles` del contrato, entonces `laura` ve estado, responsable y falta; `carla` ve además contenido y adjuntos; `pablo` ve estado, responsable y falta; `beto` no ve nada (`[]`); y una ficha `undefined` da `[]`.

### Hechos publicados

**CA-T25 · `leerDesde` del Gestor se comporta como el del Intake.** (03 D13)
Dado un Gestor, cuando se llama a `leerDesde`, entonces: sin hechos y con `null` devuelve `[]` con cursor `null`; con `null` devuelve todos, con `id` `gestor:1`, `gestor:2`… contiguos; con el cursor del último devuelve `[]` y el mismo cursor; con un cursor intermedio devuelve los siguientes; con un cursor mal formado, de otro origen o posterior al último devuelve `cursor_invalido`. Los hechos de `leerDesde` y los pedidos de `cola` están congelados: quien los lee no puede cambiar el estado del Gestor.

**CA-T26 · Los hechos publicados no llevan contenido.** (ticket CA 6, 03 D13)
Dado un Gestor que recorrió todas las acciones (ingresar, asignar ruta, tomar, escalar, pedir datos, subir versión, marcar listo, completar), cuando se leen sus hechos, entonces cada uno tiene exactamente las claves de su acción: `id`, `origen`, `en`, `pedidoId`, `requestId`, `actor`, `de`, `a`, `accion`, más `tipo`, `ruta` o `faltan` según la acción. Es decir, solo ID, estado, quién, acción y cuándo. Ninguna clave está en `CLAVES_CONTENIDO`. Además, una cadena trampa dentro de un documento subido no aparece en el JSON de los hechos, las fichas, las colas ni los resultados de `ejecutar`, `subirDocumento` y `sincronizar`.

### Consistencia

**CA-T27 · Las operaciones que cambian el estado se aplican de a una, en orden.** (03 D6)
Dado un pedido tomado por `carla`, cuando se lanzan a la vez `subirDocumento` y `escalar` (en ese orden), entonces se aplican en ese orden: la versión queda registrada con su `version_subida` antes del `escalado`, y no se ve ningún estado intermedio. Si una operación rechaza (por ejemplo, `sincronizar` con un Intake que rechaza), la siguiente operación se ejecuta igual.

**CA-T28 · El contrato suma `sin_documento` sin romper nada.** (03 D8)
Dado el contrato, cuando se compila, entonces `ErrorGestor` acepta `{ error: 'sin_documento' }` y sigue rechazando errores desconocidos. `decidir` no cambia: los tests existentes del contrato pasan sin modificarse.

### De punta a punta

**CA-T29 · La bandeja de demo del Intake queda en colas por ruta.** (ticket CA 7, 03 D15)
Dada la bandeja de demo del Intake procesada en una base en memoria, cuando se crea el Gestor sobre ese Intake y se sincroniza, entonces:
- `cola('plantilla')` = P-0001, P-0005, P-0006, P-0007, P-0008;
- `cola('redaccion')` = P-0002, P-0004;
- `cola('revision_especializada')` = P-0003, P-0010;
- P-0009 y P-0011 no están en ninguna cola, y sus fichas dicen `incompleto` con `[plazo]` y `[tipo]`;
- la ficha de P-0002 tiene como solicitantes a martin y sofia;
- hay 18 hechos del Gestor y `rechazados: []`;
- un segundo `sincronizar` no cambia las colas ni la cantidad de hechos.

### Reglas, documentación y verificación

**CA-T30 · Los módulos respetan sus límites.** (03 D14, ticket «no escribe en la base del Intake»)
Dados los archivos de `app/src/triage/` y `app/src/gestor/`, cuando se revisan sus imports, entonces `triage/` importa solo `../contrato/*.ts` y `./*.ts`, y `gestor/` además `../triage/*.ts` y `node:crypto`. Ninguno importa `intake/`, usa `require(` ni `console.`, ni contiene `any`, `TODO`, `enum` ni `namespace`.

**CA-T31 · La documentación dice dónde están y cómo se usan.** (03 D17)
Dado el repo, cuando alguien lo lee, entonces:
- en el `README.md` raíz, «Estructura del repo» sigue listando `src/triage/` y `src/gestor/`, ya sin «(#21, pendiente)», y la tabla «Piezas» ya no dice «Pendiente» para Triage ni para Gestor de pedidos;
- `app/README.md` tiene una sección para el Triage (las reglas son un supuesto a validar con Legales y se cambian en `CRITERIOS_POR_TIPO`) y otra para el Gestor (`crearGestor`, `sincronizar`, `ejecutar`, `subirDocumento`, `ficha`, `cola` y que el estado vive en memoria y se reconstruye sincronizando), y conserva todo lo que exige CA-C3.

**CA-T32 · Solo datos ficticios y el perfil pasa.** (ticket CA 8, perfil)
Dados los archivos nuevos de `app/src/triage/`, `app/src/gestor/`, `app/test/triage/` y `app/test/gestor/`, cuando se buscan correos y URLs, entonces todos los correos son `@empresa.test` y no hay links `http://` ni `https://`. Los comandos de verificación del perfil (`cd intake && npm run typecheck && npm test && cd ../app && npm run typecheck && npm test`, y `cd intake && npm start`) terminan con código 0. El perfil de `docs/issue-workflow.md` y `.github/workflows/` no cambian.

## Qué queda afuera
- Base de datos o persistencia en disco: el Gestor vive en memoria y las acciones de Legales no sobreviven a un reinicio (03 D6).
- Leer contenido del Intake (`leerResultado`, campos, adjuntos): el Triage decide solo con el `tipo` (03 D2).
- API HTTP, endpoints, front, notificaciones, auditoría, métricas y decisión de permisos (#22, #23, #24).
- Prioridades o asignación central de pedidos (03 D12).
- Cambiar `decidir` o los tipos del contrato, salvo el error aditivo `sin_documento` (CA-T28).
- Cambiar el esquema del Intake o el perfil de verificación.
- Validar las reglas del Triage con Legales: quedan como supuesto en `CRITERIOS_POR_TIPO`.
