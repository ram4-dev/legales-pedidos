---
task: issue-15-avisos-pubsub
type: spec-funcional
revision: 4
repo: legales-pedidos
fuentes: ticket.md, 02-research-avisos-pubsub.md, 03-design-discussion-avisos-pubsub.md (decisiones 1–38, revisión 4, sin preguntas abiertas para esta PR)
---

# Spec funcional: ciclo de avisos de Gmail por Pub/Sub pull y renovación del watch (#15)

Comportamiento observable del **ciclo de avisos** (`correrContinuo`, en `intake/src/fuentes/gmail-avisos.ts`). Es lógica de consola sin UI, así que no aplican anchos de pantalla.

**Revisión 4 (sin ninguna conexión).** El dueño decidió: «no dejemos nada de esa conexión». Esta PR entrega **solo el ciclo**, probado con un suscriptor y un cliente de watch **falsos**: no habla con Google y **no está integrado en `recibir`**. `src/recibir.ts` y `test/recibir.test.ts` son idénticos a `main`; no hay variables `GMAIL_PUBSUB_*` ni configuración; el README solo suma una línea de estado en «Pendiente». **El issue #15 no se cierra con esta PR** (`Refs #15`): ningún criterio del ticket se cumple de punta a punta hasta que el ciclo se conecte.

**Numeración.** Los CA de este issue usan el prefijo `CA-P`. Se conserva la numeración de las revisiones anteriores; los CA que no se implementan quedan marcados **FUERA DE ESTA PR** y no se renumeran. Siguen vigentes `CA-1…CA-24` (#6), `CA-S1…CA-S19` (#13) y `CA-G1…CA-G34` (#14). Precedencia si algo no coincide: [03-design-discussion](03-design-discussion-avisos-pubsub.md) > [02-research](02-research-avisos-pubsub.md) > [ticket](ticket.md).

**Datos.** Todos ficticios, con dominio `@empresa.test`: buzón `legales@empresa.test` y otra cuenta `sofia.paz@empresa.test`. Topic de prueba (string opaco para el ciclo): `projects/proyecto-de-prueba/topics/topic-de-prueba`. `ackId`: `ack-de-prueba-<n>`. Credenciales de Gmail de prueba (solo en CA-P20): `id-cliente-de-prueba`, `secreto-de-prueba-no-real`, `refresh-de-prueba-no-real`, `acceso-de-prueba-no-real`. Los mails que devuelve el Gmail falso son los 12 `.eml` de `fixtures/bandeja-demo/correo/` (`demo()`) o los de `correo()` de `test/buzon-falso.ts`. Bases y archivos viven en carpetas `mkdtemp` del sistema. Ningún test usa la red, credenciales reales ni mails reales.

## Alcance de esta PR

| En esta PR (simulado) | Fuera de esta PR (pendiente) |
|---|---|
| El ciclo: aviso, sincronización, ack; ráfagas en una sola sincronización; una sincronización a la vez; respaldo periódico aunque falle Pub/Sub; renovación del watch cada 24 h | Modo continuo de `recibir`: usar el ciclo, `--intervalo` como respaldo, cierre limpio con `Corte`, códigos de salida |
| Interfaces `Suscriptor` y `ClienteWatch` y sus dobles (`SuscriptorFalso`, `BuzonFalso`) | Variables `GMAIL_PUBSUB_PROYECTO/_TOPIC/_SUSCRIPCION`, su validación y la falla cerrada |
| Contrato de `ErrorPubSub` (códigos y transitoriedad) | Llamar a `users.watch` y `users.getProfile` contra Gmail (watch real) |
| Prueba de integración del ciclo con la base real y la sincronización de #14 | Suscripción real a Pub/Sub (`pull`/`acknowledge` por REST) y su mapeo de errores |
| Privacidad de la salida del ciclo | Credenciales de Pub/Sub: OAuth con scope `pubsub` y `--con-avisos`, o cuenta de servicio (decisión sin tomar) |
| Una línea de estado en el README («Pendiente») | README: topic, suscripción, permisos IAM, variables, salida, errores y puesta en marcha |

## Vocabulario

- **Aviso:** mensaje de Pub/Sub cuyo `data` es `{"emailAddress","historyId"}` en base64. Solo dice que hay algo nuevo: el `historyId` del aviso no decide nada, manda el cursor guardado (#14).
- **Aviso propio:** legible y de la cuenta del buzón. **Aviso ignorable:** ilegible (no es base64/JSON, o falta un `historyId` numérico) o de otra `emailAddress`.
- **En la mano:** los avisos que devolvió un `pull` antes de empezar la sincronización siguiente.
- **Confirmar (`ack`):** decirle a Pub/Sub que el aviso ya se atendió. Sin confirmar, Pub/Sub lo entrega de nuevo.
- **Respaldo:** sincronización que se hace aunque no haya avisos, cuando pasó `intervaloMs` desde el fin de la última sincronización (cualquiera sea su origen).
- **Watch:** el pedido `users.watch` que le dice a Gmail que publique avisos en el topic. Vence a los 7 días; el ciclo lo renueva cada 24 h.
- **Quien llama:** el código que arma el `Continuo` y llama a `correrContinuo`. En esta PR solo son los tests; más adelante será `recibir`.

En los CA siguientes, «llama a `watch`», «pide avisos» y «confirma» significan: el ciclo invoca `ClienteWatch.watch`, `Suscriptor.pull` y `Suscriptor.ack`; «sincroniza» es invocar `Continuo.sincronizar`; «informa» es escribir en `Continuo.salida` o `Continuo.error`. «Rechaza» significa que la promesa de `correrContinuo` termina con ese error; «vuelve» que se resuelve sin error (solo al abortar la señal). Nada de esto toca Google: los dobles hacen de Pub/Sub y de Gmail.

## Reglas

1. **Un solo dueño del ritmo.** Dentro del ciclo todo es secuencial: renovar, pedir avisos, sincronizar, confirmar. Nunca hay dos sincronizaciones a la vez, porque la sincronización de #14 no es segura en concurrencia.
2. **Se confirma después de guardar.** Un aviso se confirma solo cuando la sincronización que lo cubre terminó bien (mensajes y cursor guardados en la tanda de #13). Un aviso sin confirmar se reentrega y vuelve a sincronizar; sincronizar de nuevo es inocuo.
3. **Los avisos que llegan durante una sincronización no se confirman con ella:** se atienden en la vuelta siguiente.
4. **Sin contenido en la salida.** El ciclo informa solo `historyId`, cantidades, la fecha de vencimiento del watch y códigos de error. Nunca direcciones, ids de mensaje, `ackId`, tokens, claves ni nombres de topic.
5. **El programa no cambia.** Ningún comando, variable ni salida de `npm run recibir` o `npm start` cambia con esta PR.

## Cobertura del ticket

| Criterio del ticket | CA | Estado en esta PR |
|---|---|---|
| `users.watch` al arrancar, renovación diaria, expiración informada sin contenido | CA-P1, CA-P2, CA-P3 | **Parcial:** la política (cuándo llamar, qué informar, qué hacer si falla) está hecha y probada con un cliente de watch falso. **Pendiente:** la llamada real (CA-P19) |
| Suscripción pull, aviso → sincronización → ack después de guardar, repetidos y desordenados no duplican | CA-P4, CA-P5, CA-P6, CA-P9, CA-P11 | **Parcial:** el ciclo está hecho y probado con suscriptor falso y base real. **Pendiente:** la suscripción real (CA-P17, CA-P18) |
| Ráfagas en una sola sincronización, una a la vez | CA-P7, CA-P8 | **Hecho** (lógica del ciclo) |
| Respaldo periódico con intervalo configurable | CA-P10 | **Parcial:** el ciclo tiene `intervaloMs` y respalda; **pendiente:** que `--intervalo` de `recibir` lo alimente |
| Variables de entorno fuera del repo; sin endpoint público | CA-P13, CA-P16 | **FUERA DE ESTA PR** las variables (CA-P13); «sin endpoint» **hecho** (CA-P16) |
| Credenciales de la cuenta que lee Pub/Sub | CA-P15 | **FUERA DE ESTA PR** |
| Logs sin contenido, cubiertos por `test/privacidad.test.ts` | CA-P20 | **Hecho** sobre el ciclo |
| Tests sin red con suscriptor falso y mails de `fixtures/bandeja-demo/correo/` | CA-P4 a CA-P8, CA-P21 | **Hecho** |
| README con puesta en marcha en Google Cloud | CA-P23 | **FUERA DE ESTA PR** (solo la línea de estado en «Pendiente») |
| (Del diseño) cierre limpio, paquete, compatibilidad | CA-P12, CA-P22, CA-P24 | **Hecho** (CA-P12 sobre el ciclo) |

**Pendiente, no cubierto por esta PR:** CA-P13, CA-P14, CA-P15, CA-P17, CA-P19, CA-P25 y el mapeo de CA-P18 (solo queda el contrato de `ErrorPubSub`). **El issue #15 sigue abierto.**

## Criterios de aceptación

### Watch

**CA-P1 · Al arrancar: watch, vencimiento informado y sincronización inicial.**
Dado un ciclo con `intervaloMs` de 60 000 y el topic de prueba, cuando arranca, entonces, en este orden:
- lee la dirección del buzón (`ClienteWatch.cuenta`) y llama a `ClienteWatch.watch` con el topic recibido, tal cual;
- informa `watch: vigente hasta <fecha ISO UTC>` con la expiración que devolvió el cliente (por ejemplo `watch: vigente hasta 2026-12-13T10:00:00.000Z`); la expiración queda solo en memoria y en esa línea, no se guarda en la base;
- hace una sincronización inicial (recupera lo que llegó mientras el proceso estaba caído);
- recién entonces empieza a pedir avisos.

**CA-P2 · Renovación cada 24 horas.**
Dado un ciclo cuyo último `watch` exitoso fue hace menos de 24 h, cuando pasa el tiempo, entonces no llama a `watch` de nuevo. Dado que pasaron 24 h o más desde el último `watch` exitoso, entonces antes del próximo pedido de avisos llama a `watch` con el mismo topic e informa una nueva línea `watch: vigente hasta …`. El intervalo de 24 h es constante: no se configura.

**CA-P3 · Fallos del watch.**
- Dado un error **no transitorio** de `watch` o de la lectura de la dirección **al arrancar** (por ejemplo `Gmail: permiso (HTTP 403)`), cuando arranca, entonces el ciclo **rechaza** con ese error, no sincroniza ni pide avisos y no informa nada.
- Dado un error **transitorio** (`transitorio === true`) al arrancar, entonces `error` recibe `<mensaje>; se reintenta en <intervalo> s`, el ciclo **no corta**, hace la sincronización inicial, sigue y reintenta el watch pasado `intervaloMs`.
- Dado un error de cualquier tipo en una **renovación posterior**, entonces se informa igual (`<mensaje>; se reintenta en <intervalo> s`), no corta y se reintenta cada `intervaloMs`: el respaldo sigue vigente. Un error que no es de los propios (sin `transitorio` booleano) muestra solo su nombre y código, nunca su mensaje.
- Dado que la lectura de la dirección falló de forma transitoria al arrancar y nunca se pudo leer, entonces todo aviso legible cuenta como propio (una sincronización de más es inocua).

### Avisos y sincronización

**CA-P4 · Un aviso dispara una sincronización y se confirma después de guardar.**
Dado un buzón sin cursor atrasado, un aviso propio publicado y 12 mails nuevos de la demo en el buzón, cuando el ciclo pide avisos, entonces:
- informa `avisos: 1 recibidos (historyId máx <H>)` con el `historyId` del aviso;
- hace **una** sincronización (de #14) que guarda los 12 mails y el cursor en una tanda;
- confirma el aviso **después** de esa sincronización (orden observable: pedir avisos, guardar la tanda, confirmar) y confirma exactamente los `ackId` que tenía en la mano;
- vuelve a pedir avisos.

**CA-P5 · Si no se guardó la tanda, no se confirma.**
- Dado un aviso propio y una sincronización que devuelve `false` (falla transitoria ya informada por quien llama), entonces el aviso no se confirma, el ciclo espera 10 s y sigue; cuando se reentrega el aviso, la sincronización guarda y recién ahí se confirma.
- Dado un fallo **no transitorio** al guardar (la sincronización lanza; con la base real, que `procesarNuevos` rechace la tanda), entonces el ciclo **rechaza** con ese error, sin confirmar, y la base queda como estaba (el cursor no se movió). Al volver a correr el ciclo sobre la misma base, el aviso reentregado se guarda y se confirma.
- Dado un corte por señal durante la sincronización, aunque esa sincronización haya guardado la tanda, entonces no se confirma nada y el ciclo vuelve; al volver a correrlo, la reentrega no duplica nada.

**CA-P6 · Avisos repetidos, reentregados o fuera de orden no duplican pedidos.**
Dados el mismo aviso entregado dos veces, un aviso con un `historyId` menor que uno anterior y un aviso reentregado después de confirmado, cuando el ciclo los atiende (con la base real), entonces cada uno dispara como mucho una sincronización que no encuentra nada nuevo (0 entradas, sin línea de informe) y el resultado guardado (`leerResultado()`) es idéntico al de una sola sincronización: ningún mail se guarda dos veces ni cambia ningún pedido.

**CA-P7 · Una ráfaga de avisos es una sola sincronización.**
Dados 3 avisos propios ya publicados cuando el ciclo pide avisos, cuando los recibe en un mismo pedido, entonces informa `avisos: 3 recibidos (historyId máx <el mayor>)`, hace **una** sincronización y confirma los 3 con una sola confirmación después de ella. Se piden hasta 100 avisos por pedido: si hay más, el resto se atiende en la vuelta siguiente (otra sincronización, una sola para todos los de ese pedido).

**CA-P8 · Nunca más de una sincronización a la vez; lo que llega durante una espera su turno.**
Dado que mientras corre una sincronización se publican 2 avisos más, cuando esa sincronización termina, entonces:
- esos 2 avisos no se confirman con ella;
- el ciclo los pide, hace **una** segunda sincronización para ambos y los confirma después de ella;
- en ningún momento hay dos sincronizaciones en curso.

**CA-P9 · Avisos ignorables: no sincronizan y se confirman.**
- Dado un aviso de otra dirección (`sofia.paz@empresa.test`) o ilegible (texto que no es base64/JSON, JSON sin `historyId` numérico, `data` vacío), cuando llega, entonces no dispara ninguna sincronización, se confirma de inmediato junto con los demás de ese pedido y se informa solo la cantidad y el código: `avisos: 1 ignorados (otra_cuenta)` o `avisos: 1 ignorados (ilegible)`. Nunca la dirección ni el contenido.
- La comparación de la dirección del aviso con la del buzón no distingue mayúsculas (`Legales@Empresa.test` es el buzón).
- Dado un pedido que mezcla avisos propios e ignorables, entonces se hace una sincronización y se confirman todos juntos después de ella.
- El `historyId` y la dirección de los avisos no se usan para nada más que para la línea de log y esta clasificación.
- `decodificarAviso` lee base64 estándar y URL y acepta `historyId` como texto de 1 a 20 dígitos o como entero seguro ≥ 0.

**CA-P10 · Sincronización periódica de respaldo.**
- Dado un ciclo sin ningún aviso, cuando pasan `intervaloMs` desde el fin de la última sincronización, entonces hace una sincronización de respaldo y reinicia ese plazo. Con la base real, un mail que llegó **sin que se publicara ningún aviso** se guarda en esa sincronización, y como no había avisos no se confirma nada.
- Dada una sincronización disparada por avisos, entonces el plazo del respaldo también se cuenta desde su fin.
- Dado un pedido de avisos que devuelve vacío, entonces espera 1 s antes del siguiente y no informa nada. Dado un pedido que no responde en el tope del ciclo (`topeDePull`: el menor entre lo que falta para el respaldo y 30 s, con un mínimo de 1 s), entonces se trata como vacío y el ciclo sigue; cada pedido recibe una señal propia con ese tope.
- El rango de `intervaloMs` (10 a 3600 s en el contrato de `--intervalo` de #14) y el valor por defecto son asunto de quien llama; el ciclo acepta el que le pasan.

**CA-P11 · Errores de Pub/Sub.**
- Dado un error **transitorio** al pedir avisos (`Pub/Sub: red`, `Pub/Sub: cuota_o_servidor`), cuando ocurre, entonces `error` recibe `Pub/Sub: <código>[ (HTTP n)]; se reintenta en 10 s`, el ciclo espera 10 s y sigue. El respaldo corre igual cuando le toca, incluso si Pub/Sub sigue fallando (una sincronización por intervalo, sin confirmar nada).
- Dado un error **transitorio** al confirmar, entonces `error` recibe `<mensaje>; los avisos se reentregarán` y el ciclo sigue (la reentrega es inocua).
- Dado un error **no transitorio** de Pub/Sub (`no_autorizado`, `permiso`, `no_existe`, `http`) al pedir o al confirmar, entonces el ciclo **rechaza** con ese error (`Pub/Sub: permiso (HTTP 403)`, por ejemplo) y no confirma nada más.

**CA-P12 · Corte limpio.**
Dado el ciclo en marcha, cuando se aborta la señal durante el pedido de avisos, durante una sincronización, durante el watch, durante una pausa o durante el `ack` (aunque el `ack` lance el motivo de la señal), entonces no se confirma nada nuevo, no se informa ningún error y el ciclo **vuelve** sin lanzar. El mensaje `Corte: …` y el código de salida son de quien llama (`recibir`, pendiente).

### Configuración y compatibilidad

**CA-P13 · Variables de entorno `GMAIL_PUBSUB_*` (todas o ninguna).** **FUERA DE ESTA PR / PENDIENTE.** No existen variables de Pub/Sub, ni su lectura, validación ni mensajes (`ConfigAvisos`, `leerConfigAvisos`, `topicCompleto`, `VARIABLES_AVISOS`, `ConfigAvisosInvalida` se borran). El ciclo recibe el topic como string opaco en `Continuo.topic`. Ninguna cadena `GMAIL_PUBSUB` aparece en `src/` ni en el README.

**CA-P14 · Sin avisos o con `--una-vez`, nada cambia.** **FUERA DE ESTA PR / PENDIENTE como criterio propio.** Se cumple porque `recibir.ts` es idéntico a `main` (CA-P24): `CA-G21` a `CA-G26` de #14 pasan sin cambios y no existe ningún `test/recibir-avisos.test.ts`.

**CA-P15 · Credenciales de Pub/Sub (OAuth con scope `pubsub`, `--con-avisos`, cuenta de servicio).** **FUERA DE ESTA PR / PENDIENTE.** `autorizar-gmail` sigue pidiendo solo `gmail.readonly`. La decisión entre OAuth con el refresh token de `legales@` y una cuenta de servicio está abierta (diseño, decisión 2).

**CA-P16 · Sin endpoint HTTP público.**
Dado el código nuevo, cuando se revisa, entonces `gmail-avisos.ts` no importa módulos de servidor o sockets (`node:http`, `node:https`, `node:http2`, `node:net`, `node:tls`, `node:dgram`), no llama a `.listen(` y no importa `oauth.ts`. El código de esta PR no hace ninguna comunicación de red.

**CA-P17 · Cliente REST de Pub/Sub (`pull` y `acknowledge`, token propio).** **FUERA DE ESTA PR / PENDIENTE.** No existe `src/fuentes/pubsub-http.ts` ni su test. La interfaz `Suscriptor` es el contrato que ese cliente tendrá que cumplir.

**CA-P18 · Errores de Pub/Sub con códigos cerrados.** **PARCIAL.**
- **En esta PR** (el contrato, no su origen): `ErrorPubSub` es `Pub/Sub: <código>` más ` (HTTP <estado>)` si hay estado, con códigos de la lista cerrada `red`, `cuota_o_servidor` (transitorios), `no_autorizado`, `permiso`, `no_existe` y `http` (no transitorios); `name === 'ErrorPubSub'`, es un `Error` y no tiene `cause`. El ciclo decide transitorio o no por la propiedad `transitorio` (CA-P11).
- **Fuera de esta PR:** cómo se traducen las respuestas HTTP y del endpoint de token a esos códigos, `credencial_invalida`, `scope_faltante` y que el cuerpo de un error de Google no se copie.

**CA-P19 · El cliente de Gmail suma `cuenta()` y `watch()` reales.** **FUERA DE ESTA PR / PENDIENTE.** `src/fuentes/gmail-http.ts` y `test/gmail-http.test.ts` quedan idénticos a `main`. `ClienteWatch` es una interfaz que hoy solo implementa `BuzonFalso`.

### Privacidad, paquete y repo

**CA-P20 · La salida del ciclo no tiene contenido ni secretos.**
Dado `correrContinuo` llamado directo con el cliente de Gmail de #14 (`crearClienteGmail`) sobre `fetchDeBuzon` para sincronizar con una base real temporal, `BuzonFalso` como `ClienteWatch` y `SuscriptorFalso`, con los 12 correos de la demo y un mail ilegible en el buzón; un aviso propio, uno de otra cuenta y uno ilegible; y un `ErrorPubSub('cuota_o_servidor', 500)` en un pedido de avisos, cuando se juntan todo lo que recibieron `salida` y `error` (más la línea de informe de cada sincronización, que imprime la copia de prueba de la vuelta con `lineaInforme`), entonces no contienen: ninguna cadena sensible de `test/privacidad.test.ts` (asuntos, líneas de cuerpo de más de 12 caracteres, nombres de adjuntos, base64, valores de campos), ninguna dirección (`legales@empresa.test`, `sofia.paz@empresa.test`), ningún `ackId`, ningún nombre de proyecto o topic, ni el client id, el client secret, el refresh token o el access token de Gmail. Sí contienen las líneas `watch: vigente hasta …`, `avisos: 1 recibidos (historyId máx …)`, `avisos: 1 ignorados (otra_cuenta)`, `avisos: 1 ignorados (ilegible)` y el error `Pub/Sub: cuota_o_servidor (HTTP 500); se reintenta en 10 s`.

**CA-P21 · Los tests nuevos no usan red ni datos reales.**
- Los archivos nuevos (`gmail-avisos.test.ts`, `gmail-avisos.e2e.test.ts`, `suscriptor-falso.ts`, `vuelta-de-prueba.ts`) solo tienen direcciones `@empresa.test` (sin distinguir mayúsculas) y no llaman a `fetch` global ni importan `node:http`, `node:https` o `node:net`.
- Ningún archivo de `src/` ni de `test/` escribe una clave privada PEM y `src/` y `test/` siguen sin prefijos de secretos reales de Google (CA-G30).
- Los mails que devuelve el Gmail falso salen de `fixtures/bandeja-demo/correo/` (`demo()`) o de `correo()` de `test/buzon-falso.ts`; el test de integración usa `demo()` y `buzon-falso.ts`.
- Todos inyectan el cliente, el suscriptor, el reloj y `esperar`: ningún test hace un pedido real ni duerme.
- Los escenarios del ticket quedan cubiertos: aviso → sincronización → ack (CA-P4), ráfaga → una sincronización (CA-P7), fallo al guardar → sin ack (CA-P5), renovación del watch (CA-P2).

**CA-P22 · Sin dependencias nuevas.**
Dado `intake/package.json`, cuando se lee, entonces `dependencies` sigue siendo solo `postal-mime`, `devDependencies`, `engines` y `scripts` no cambian, y ningún archivo de `src/` importa `googleapis`, `google-auth-library` ni `@google-cloud/*`.

**CA-P23 · El README solo suma el estado en «Pendiente».**
Dado `intake/README.md`, cuando se lee, entonces es idéntico al de `main` salvo la línea de `[#15]` en «Pendiente», que dice que es **parcial** (ciclo de avisos **simulado** en `src/fuentes/gmail-avisos.ts`, **sin conexión** a Google ni integración en `recibir`; el issue sigue abierto) y no dice «hecho». El README no contiene `GMAIL_PUBSUB`, `gcloud pubsub`, `--con-avisos`, `scope_faltante`, `sin_refresh_token`, `todavía no están conectados`, `Avisos por Pub/Sub` ni prefijos de secretos (`GOCSPX-`, `ya29.`, `googleusercontent`, `PRIVATE KEY`). Se conservan las cadenas que fijan CA-G32 y CA-S19 (`INTAKE_BASE`, `infraestructura aprobada`, `0600`, `delegación de dominio`, `revocar`, `chmod 600`, `Desktop app`, `Internal`, `refresh_invalido`, etc.), la línea «Qué hace» (solo `gmail.googleapis.com` y `oauth2.googleapis.com`) y «Estado persistente» (`Quedan afuera: Pub/Sub (#15), …`).

**CA-P24 · Lo existente no cambia.**
- Los 260 tests anteriores a #15 pasan sin modificarse. Los únicos archivos de test existentes que se tocan (`buzon-falso.ts`, `privacidad.test.ts`, `docs.test.ts`) solo reciben código o tests agregados (respecto de `main`, ninguna línea eliminada). `recibir.test.ts`, `gmail-http.test.ts`, `oauth.test.ts`, `autorizar-gmail.test.ts` y `credenciales.test.ts` quedan idénticos a `main`.
- `npm start` y `npm run recibir` imprimen lo mismo que antes.
- Respecto de `main`, `src/` solo cambia `src/fuentes/gmail-avisos.ts` (archivo nuevo). **`src/recibir.ts` es idéntico a `main`.** No cambian `src/cli.ts`, `src/intake.ts`, `src/reporte.ts`, `src/resumen.ts`, `src/tipos.ts`, `src/lectores/`, `src/store.ts`, `src/fuentes/gmail.ts`, `src/fuentes/gmail-http.ts`, `src/fuentes/credenciales.ts`, `src/fuentes/oauth.ts`, `src/autorizar-gmail.ts`, `package.json`, `fixtures/`, `.github/workflows/`, `docs/`. No existe `src/fuentes/pubsub-http.ts`. No hay tablas ni migraciones nuevas.
- `npm run typecheck` pasa (sintaxis borrable: sin `enum` ni parameter properties).

**CA-P25 · Con las tres variables y sin conexión de avisos, `recibir` no las ignora.** **FUERA DE ESTA PR / PENDIENTE.** Sin variables ni cableado no hay nada que cerrar: `recibir` no lee `GMAIL_PUBSUB_*`. Se retiran `AvisosNoConectados` y el mensaje `Los avisos de Pub/Sub todavía no están conectados a Google…`. Cuando se haga la conexión hay que volver a decidir qué hace `recibir` si las variables están y el ciclo no.

## Resumen de estado de los CA

| Estado | CA |
|---|---|
| Hecho (ciclo; unit y, donde dice, integración con base real) | CA-P1, CA-P2, CA-P3, CA-P4, CA-P5, CA-P6, CA-P7, CA-P8, CA-P9, CA-P10, CA-P11, CA-P12, CA-P16, CA-P20, CA-P21, CA-P22, CA-P23, CA-P24 |
| Parcial | CA-P18 (solo el contrato de `ErrorPubSub`) |
| **Fuera de esta PR / pendiente** | CA-P13, CA-P14, CA-P15, CA-P17, CA-P19, CA-P25 |

## Qué queda afuera

- Todo lo marcado **FUERA DE ESTA PR** y los pendientes de «Alcance de esta PR».
- Endpoint HTTP público, webhook push o cualquier listener.
- StreamingPull (gRPC) y dependencias nuevas.
- `users.stop` al cortar el proceso.
- Persistir la expiración del watch, o tocar el cursor y las tablas del Intake (estado propio: ninguno).
- Más de un proceso por base (sigue sin lock).
- Usar el `historyId` o la dirección del aviso para decidir qué leer.
- `modifyAckDeadline`: si la sincronización tarda más que el plazo de la suscripción, el aviso se reentrega y causa una sincronización extra inocua.
- Crear el topic, la suscripción o los permisos IAM desde el programa.
- Cambiar lo que pide `autorizar-gmail` y el contrato de `--intervalo`.
- Validar contra un proyecto real de Google Cloud (diseño, decisión 20, diferida).

**Revisión 5 (el dueño cierra #15 con este alcance).** El dueño decidió que la integración real con Google no se va a hacer y que #15 se cierra con esta PR (`Closes #15`), con la descripción del issue reescrita al alcance simulado. Cambia solo la línea de `[#15]` en «Pendiente» del README (ahora «hecho como ciclo simulado … la integración real queda fuera de alcance») y el test `CA-P23`, que exige `hecho`, `simulado`, `gmail-avisos.ts`, `sin conexión`, `recibir` y `fuera de alcance`. Donde esta spec dice «parcial», «abierto» o `Refs #15`, rige esta revisión.
