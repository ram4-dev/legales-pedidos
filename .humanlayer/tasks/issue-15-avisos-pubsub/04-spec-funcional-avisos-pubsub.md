---
task: issue-15-avisos-pubsub
type: spec-funcional
revision: 3
repo: legales-pedidos
fuentes: ticket.md, 02-research-avisos-pubsub.md, 03-design-discussion-avisos-pubsub.md (decisiones 1–32, revisión 3, sin preguntas abiertas para esta PR)
---

# Spec funcional: avisos de Gmail por Pub/Sub pull y renovación del watch (#15)

Comportamiento observable del modo continuo de `npm run recibir` en `intake/`. Es de consola y no tiene UI, así que no aplican anchos de pantalla.

**Revisión 3 (recorte de alcance).** El dueño decidió dejar solo lo simulado. Esta PR entrega el **ciclo** de avisos, probado con un suscriptor y un cliente de watch **falsos**: no habla con Google. **El issue #15 no se cierra con esta PR** (`Refs #15`). Qué queda y qué no está en «Alcance de esta PR» más abajo; el código retirado (cliente REST de Pub/Sub, `users.watch` real, OAuth con `--con-avisos`) sigue en el historial (árbol del commit `87e9194`) y en la spec de la revisión 2 de ese commit.

**Numeración.** Los CA de este issue usan el prefijo `CA-P`. Se conserva la numeración de la revisión 2; los CA que no se implementan quedan marcados **FUERA DE ESTA PR** y no se renumeran. Siguen vigentes `CA-1…CA-24` (#6), `CA-S1…CA-S19` (#13) y `CA-G1…CA-G34` (#14). Si algo no coincide, la precedencia es: [03-design-discussion](03-design-discussion-avisos-pubsub.md) > [02-research](02-research-avisos-pubsub.md) > [ticket](ticket.md).

**Datos.** Todos ficticios, con dominio `@empresa.test`: buzón `legales@empresa.test` y otra cuenta `sofia.paz@empresa.test`. Recursos de prueba: proyecto `proyecto-de-prueba`, topic `topic-de-prueba`, suscripción `suscripcion-de-prueba`, `ackId` `ack-de-prueba-<n>`. Credenciales de Gmail de #14 (`id-cliente-de-prueba`, `secreto-de-prueba-no-real`, `refresh-de-prueba-no-real`, `acceso-de-prueba-no-real`). Los mails que devuelve el Gmail falso son los 12 `.eml` de `fixtures/bandeja-demo/correo/` (`demo()`). Bases y archivos viven en carpetas `mkdtemp` del sistema. Ningún test usa la red, credenciales reales ni mails reales.

## Alcance de esta PR

| En esta PR (simulado) | Fuera de esta PR (pendiente) |
|---|---|
| Ciclo: aviso, sincronización, ack; ráfagas en una sola sincronización; una sincronización a la vez; respaldo periódico aunque falle Pub/Sub; renovación del watch cada 24 h | Llamar a `users.watch` y `users.getProfile` contra Gmail (watch real) |
| Interfaces `Suscriptor` y `ClienteWatch` y sus dobles (`SuscriptorFalso`, `BuzonFalso`) | Suscripción real a Pub/Sub (`pull`/`acknowledge` por REST) |
| Configuración por variables `GMAIL_PUBSUB_PROYECTO`, `_TOPIC`, `_SUSCRIPCION` (todas o ninguna) | Credenciales reales de Pub/Sub: OAuth con scope `pubsub` y `--con-avisos`, o cuenta de servicio (decisión sin tomar) |
| Privacidad de la salida del ciclo (`test/privacidad.test.ts`) | Errores del cliente real: mapeo de HTTP a códigos, `scope_faltante`, `credencial_invalida` |
| Falla cerrada de `recibir` con las tres variables y sin conexión real (CA-P25) | Validar contra un proyecto real de Google Cloud (riesgos de despliegue, diseño decisión 20) |
| README con el estado real y la preparación de Google Cloud | README: despliegue real, reautorización y puesta en marcha de punta a punta |

## Vocabulario

- **Aviso:** mensaje de Pub/Sub cuyo `data` es `{"emailAddress","historyId"}` en base64. Solo dice que hay algo nuevo: el `historyId` del aviso no decide nada, manda el cursor guardado (#14).
- **Aviso propio:** legible y de la cuenta del buzón. **Aviso ignorable:** ilegible (no es base64/JSON, o falta un `historyId` numérico) o de otra `emailAddress`.
- **En la mano:** los avisos que devolvió un `pull` antes de empezar la sincronización siguiente.
- **Confirmar (`ack`):** decirle a Pub/Sub que el aviso ya se atendió. Sin confirmar, Pub/Sub lo entrega de nuevo.
- **Respaldo:** sincronización que se hace aunque no haya avisos, cuando pasaron `--intervalo` segundos desde el fin de la última sincronización (cualquiera sea su origen).
- **Watch:** el pedido `users.watch` que le dice a Gmail que publique avisos de Recibidos en el topic. Vence a los 7 días; el ciclo lo renueva cada 24 h.
- **Conexión de avisos:** el par `{ suscriptor, watch }` que `recibir` obtiene de su dependencia `crearAvisos`. En esta PR solo existe la de los tests; el valor por defecto no la tiene (CA-P25).
- **Modo continuo con avisos:** `recibir` sin `--una-vez`, con las tres variables `GMAIL_PUBSUB_*` y con una conexión de avisos disponible.

En los CA siguientes, «llama a `users.watch`», «pide avisos» y «confirma» significan: el ciclo invoca `ClienteWatch.watch`, `Suscriptor.pull` y `Suscriptor.ack`. En esta PR esas llamadas van a los dobles; su efecto contra Google es pendiente.

## Reglas

1. **Un solo dueño del ritmo.** Dentro del modo continuo todo es secuencial: renovar, pedir avisos, sincronizar, confirmar. Nunca hay dos sincronizaciones a la vez, porque la sincronización de #14 no es segura en concurrencia.
2. **Se confirma después de guardar.** Un aviso se confirma solo cuando la sincronización que lo cubre terminó bien (mensajes y cursor guardados en la tanda de #13). Un aviso sin confirmar se reentrega y vuelve a sincronizar; sincronizar de nuevo es inocuo.
3. **Los avisos que llegan durante una sincronización no se confirman con ella:** se atienden en la vuelta siguiente.
4. **Sin contenido en la salida.** El modo continuo imprime solo `historyId`, cantidades, la fecha de vencimiento del watch y códigos de error. Nunca direcciones, ids de mensaje, `ackId`, tokens, claves ni nombres de proyecto, topic o suscripción.
5. **`recibir` sin variables `GMAIL_PUBSUB_*`, o con `--una-vez`, se comporta exactamente como en #14.**
6. **Con las tres variables y sin conexión de avisos, `recibir` falla de forma cerrada** (CA-P25): no las ignora en silencio.

## Cobertura del ticket

| Criterio del ticket | CA | Estado en esta PR |
|---|---|---|
| `users.watch` al arrancar, renovación diaria, expiración informada sin contenido | CA-P1, CA-P2, CA-P3 | **Parcial**: el ciclo (cuándo llamar, qué informar, qué hacer si falla) está hecho y probado con un cliente de watch falso. **Pendiente**: la llamada real a Gmail (CA-P19) |
| Suscripción pull, aviso → sincronización → ack después de guardar, repetidos y desordenados no duplican | CA-P4, CA-P5, CA-P6, CA-P9, CA-P11 | **Parcial**: el ciclo está hecho y probado con un suscriptor falso. **Pendiente**: la suscripción real (CA-P17, CA-P18) |
| Ráfagas en una sola sincronización, una a la vez | CA-P7, CA-P8 | **Hecho** (es lógica del ciclo) |
| Respaldo periódico con intervalo configurable | CA-P10 | **Hecho** |
| Variables de entorno fuera del repo, sin endpoint público | CA-P13, CA-P14, CA-P16 | **Hecho** para proyecto, topic y suscripción y para «sin endpoint». |
| Credenciales de la cuenta que lee Pub/Sub | CA-P15 | **FUERA DE ESTA PR / pendiente** |
| Logs sin contenido, cubiertos por `test/privacidad.test.ts` | CA-P20 | **Hecho** sobre el ciclo simulado |
| Tests sin red con suscriptor falso y mails de `fixtures/bandeja-demo/correo/` | CA-P4 a CA-P8, CA-P21 | **Hecho** |
| README: topic, suscripción, permiso de publicación, variables y cómo correrlo | CA-P23 | **Parcial**: topic, suscripción, permisos, variables y comportamiento del ciclo. **Pendiente**: la parte de despliegue real (correrlo contra Google, reautorizar) |
| (Del diseño) cierre limpio, paquete, compatibilidad, falla cerrada sin conexión | CA-P12, CA-P22, CA-P24, CA-P25 | **Hecho** |

**Pendiente, no cubierto por esta PR:** CA-P15 (credenciales de Pub/Sub), CA-P17 (cliente REST), CA-P18 (errores del cliente real; solo queda el contrato de `ErrorPubSub`) y CA-P19 (`users.getProfile`/`users.watch` reales). **El issue #15 sigue abierto.**

## Criterios de aceptación

### Watch

**CA-P1 · Al arrancar: watch, vencimiento informado y sincronización inicial.**
Dado `recibir --intervalo 60` en modo continuo con avisos, con el topic `topic-de-prueba` del proyecto `proyecto-de-prueba`, cuando arranca, entonces, en este orden:
- lee la dirección del buzón (`ClienteWatch.cuenta`) y llama a `ClienteWatch.watch` con `projects/proyecto-de-prueba/topics/topic-de-prueba`;
- imprime `watch: vigente hasta <fecha ISO UTC>` con la expiración que devolvió el cliente (por ejemplo `watch: vigente hasta 2026-12-13T10:00:00.000Z`); la expiración queda solo en memoria y en esa línea, no se guarda en la base;
- hace una sincronización inicial (recupera lo que llegó mientras el proceso estaba caído) con la misma salida de #14 (línea de informe y resumen, con la regla de #14 de cuándo se imprimen);
- recién entonces empieza a pedir avisos.

**CA-P2 · Renovación cada 24 horas.**
Dado un proceso en modo continuo cuyo último `watch` exitoso fue hace menos de 24 h, cuando pasa el tiempo, entonces no llama a `watch` de nuevo. Dado que pasaron 24 h o más desde el último `watch` exitoso, entonces antes del próximo pedido de avisos llama a `watch` con el mismo topic e imprime una nueva línea `watch: vigente hasta …`. El intervalo de 24 h es constante: no se configura.

**CA-P3 · Fallos del watch.**
- Dado un error **no transitorio** de `watch` o de la lectura de la dirección **al arrancar** (por ejemplo `Gmail: permiso (HTTP 403)`), cuando arranca, entonces stderr muestra el mensaje cerrado del error, sale con 1, no hace ninguna sincronización ni pide avisos, y cierra la base.
- Dado un error **transitorio** (`Gmail: red`, `cuota_o_servidor`, `cuota_diaria`) al arrancar, entonces stderr muestra `<mensaje>; se reintenta en <intervalo> s`, **no corta**, hace la sincronización inicial, sigue con el ciclo y reintenta el watch pasados `--intervalo` segundos.
- Dado un error de cualquier tipo en una **renovación posterior**, entonces se informa igual (`<mensaje>; se reintenta en <intervalo> s`), no corta y se reintenta cada `--intervalo` segundos: el respaldo sigue vigente. Un error que no es de los propios (sin `transitorio`) muestra solo su nombre y código, nunca su mensaje.

### Avisos y sincronización

**CA-P4 · Un aviso dispara una sincronización y se confirma después de guardar.**
Dado un buzón sin cursor atrasado, un aviso propio publicado y 12 mails nuevos de la demo en el buzón, cuando el ciclo pide avisos, entonces:
- imprime `avisos: 1 recibidos (historyId máx <H>)` con el `historyId` del aviso;
- hace **una** sincronización (de #14) que guarda los 12 mails y el cursor en una tanda, con su línea de informe y el resumen;
- confirma el aviso **después** de esa sincronización (el orden observable es: pedir avisos, guardar la tanda, confirmar) y confirma exactamente los `ackId` que tenía en la mano;
- vuelve a pedir avisos.

**CA-P5 · Si no se guardó la tanda, no se confirma.**
- Dado un aviso propio y una sincronización que falla de forma **transitoria** (`Gmail: red`), entonces stderr muestra `<mensaje>; se reintenta en <intervalo> s`, el aviso no se confirma, espera 10 s y sigue; cuando se reentrega el aviso, la sincronización guarda y recién ahí se confirma.
- Dado un fallo **no transitorio** al guardar (por ejemplo la base rechaza la tanda), entonces `recibir` sale con 1 con `Error inesperado: <name>[ (<code>)]`, sin confirmar, y la base queda como estaba (el cursor no se movió). Al volver a arrancar, el aviso se reentrega y se guarda.
- Dado un corte por señal durante la sincronización, entonces no se confirma nada (si la tanda llegó a guardarse, la reentrega es inocua).

**CA-P6 · Avisos repetidos, reentregados o fuera de orden no duplican pedidos.**
Dados el mismo aviso entregado dos veces, un aviso con un `historyId` menor que uno anterior y un aviso reentregado después de confirmado, cuando el ciclo los atiende, entonces cada uno dispara como mucho una sincronización que no encuentra nada nuevo (0 entradas, sin línea de informe) y el resultado guardado (`leerResultado()`) es idéntico al de una sola sincronización: ningún mail se guarda dos veces ni cambia ningún pedido.

**CA-P7 · Una ráfaga de avisos es una sola sincronización.**
Dados 3 avisos propios ya publicados cuando el ciclo pide avisos, cuando los recibe en un mismo pedido, entonces imprime `avisos: 3 recibidos (historyId máx <el mayor>)`, hace **una** sincronización y confirma los 3 con una sola confirmación después de ella. Se piden hasta 100 avisos por pedido: si hay más, el resto se atiende en la vuelta siguiente (otra sincronización, una sola para todos los de ese pedido).

**CA-P8 · Nunca más de una sincronización a la vez; lo que llega durante una espera su turno.**
Dado que mientras corre una sincronización se publican 2 avisos más, cuando esa sincronización termina, entonces:
- esos 2 avisos no se confirman con ella;
- el ciclo los pide, hace **una** segunda sincronización para ambos y los confirma después de ella;
- en ningún momento hay dos sincronizaciones en curso.

**CA-P9 · Avisos ignorables: no sincronizan y se confirman.**
- Dado un aviso de otra dirección (`sofia.paz@empresa.test`) o ilegible (texto que no es base64/JSON, JSON sin `historyId` numérico, `data` vacío), cuando llega, entonces no dispara ninguna sincronización, se confirma de inmediato junto con los demás de ese pedido y se imprime solo la cantidad y el código: `avisos: 1 ignorados (otra_cuenta)` o `avisos: 1 ignorados (ilegible)`. Nunca la dirección ni el contenido.
- La comparación de la dirección del aviso con la del buzón no distingue mayúsculas (`Legales@Empresa.test` es el buzón).
- Dado un pedido que mezcla avisos propios e ignorables, entonces se hace una sincronización y se confirman todos juntos después de ella.
- El `historyId` y la dirección de los avisos no se usan para nada más que para la línea de log y esta clasificación.

**CA-P10 · Sincronización periódica de respaldo.**
- Dado un modo continuo sin ningún aviso, cuando pasan `--intervalo` segundos desde el fin de la última sincronización, entonces hace una sincronización de respaldo con la misma salida que en #14 (nada si no hubo mails nuevos) y reinicia ese plazo.
- Dada una sincronización disparada por avisos, entonces el plazo del respaldo también se cuenta desde su fin.
- `--intervalo` conserva el rango de #14 (10 a 3600 s, 60 por defecto); en modo continuo con avisos es el intervalo del respaldo y del reintento de watch. Sigue sin poder combinarse con `--una-vez`.
- Dado un pedido de avisos que devuelve vacío, entonces espera 1 s antes del siguiente y no imprime nada. Dado un pedido que no responde en el tope del ciclo (el menor entre lo que falta para el respaldo y 30 s, con un mínimo de 1 s), entonces se trata como vacío y el ciclo sigue.

**CA-P11 · Errores de Pub/Sub.**
- Dado un error **transitorio** al pedir avisos (`Pub/Sub: red`, `cuota_o_servidor`), cuando ocurre, entonces stderr muestra `Pub/Sub: <código>[ (HTTP n)]; se reintenta en 10 s`, espera 10 s y sigue. El respaldo corre igual cuando le toca, incluso si Pub/Sub sigue fallando (una sincronización por intervalo, sin confirmar nada).
- Dado un error **transitorio** al confirmar, entonces stderr muestra `<mensaje>; los avisos se reentregarán` y sigue (la reentrega es inocua).
- Dado un error **no transitorio** de Pub/Sub (`no_autorizado`, `permiso`, `no_existe`, `http`) al pedir o al confirmar, entonces `recibir` sale con 1 con ese mensaje (`Pub/Sub: permiso (HTTP 403)`, por ejemplo) y cierra la base.

**CA-P12 · Corte limpio.**
Dado el modo continuo con avisos, cuando llega SIGINT o SIGTERM durante el pedido de avisos, durante una sincronización, durante el watch o durante una pausa, entonces no se confirma nada nuevo, se cierra la base, stdout termina con `Corte: se guardó hasta la última tanda completa` y sale con 0. Una segunda señal termina el proceso con el comportamiento por defecto de Node (como en #14).

### Configuración y compatibilidad

**CA-P13 · Variables de entorno: todas o ninguna.**
Las variables son `GMAIL_PUBSUB_PROYECTO` (id del proyecto), `GMAIL_PUBSUB_TOPIC` y `GMAIL_PUBSUB_SUSCRIPCION` (nombres cortos, no `projects/…`). Una variable vacía cuenta como no definida. Las credenciales con las que se hablará con Pub/Sub no tienen variable propia (pendiente, CA-P15). La variable retirada `GMAIL_PUBSUB_CREDENCIALES` no se lee: sola no activa los avisos.
- Dado ninguna definida, cuando se leen, entonces no hay avisos (CA-P14).
- Dado alguna definida y otras no, cuando corre `recibir` sin `--una-vez`, entonces sale con 1, stderr nombra **las variables que faltan** (nunca valores) y, por orden de chequeo, no abrió la base ni pidió nada a Gmail ni a la conexión de avisos. Por ejemplo: `Faltan variables de los avisos de Gmail (GMAIL_PUBSUB_TOPIC, GMAIL_PUBSUB_SUSCRIPCION): definí las tres o ninguna.`
- Dado un proyecto, topic o suscripción que no cumple `[A-Za-z0-9._~+%-]{1,255}`, entonces sale con 1 y stderr nombra la variable inválida, sin mostrar su valor.
- Dado `--una-vez`, entonces las variables `GMAIL_PUBSUB_*` no se leen ni se validan (aunque estén incompletas).
- Dado que las credenciales de Gmail o la base fallan, entonces esos errores salen antes que los de los avisos, con los mensajes de #14.

**CA-P14 · Sin avisos o con `--una-vez`, nada cambia.**
Dado `recibir` sin ninguna variable `GMAIL_PUBSUB_*` (en bucle), cuando corre, entonces se comporta exactamente como en #14: sincroniza, espera `--intervalo`, repite; no pide la conexión de avisos, no llama a `cuenta` ni a `watch` y no imprime ninguna línea `watch:` ni `avisos:`. Lo mismo vale para `--una-vez` aunque las tres variables estén definidas. Los tests `CA-G21` a `CA-G26` de #14 pasan sin cambios.

**CA-P15 · Credenciales de Pub/Sub (OAuth con scope `pubsub`, `--con-avisos`, cuenta de servicio).** **FUERA DE ESTA PR / PENDIENTE.** No se implementa ni se prueba nada de esto: `autorizar-gmail` sigue pidiendo solo `gmail.readonly` (CA-G1 a CA-G4 intactos), no existe `--con-avisos` y no hay token de Pub/Sub. La decisión entre OAuth con el refresh token de `legales@` y una cuenta de servicio vuelve a estar abierta (diseño, decisiones 2 y 21 a 23).

**CA-P16 · Sin endpoint HTTP público.**
Dado el código nuevo, cuando se revisa, entonces `gmail-avisos.ts` y `recibir.ts` no importan módulos de servidor o sockets (`node:http`, `node:https`, `node:http2`, `node:net`, `node:tls`, `node:dgram`), no llaman a `.listen(` y no importan `oauth.ts` (el servidor de loopback es solo de `autorizar-gmail`). El código de esta PR no hace ninguna comunicación de red nueva.

**CA-P17 · Cliente REST de Pub/Sub (`pull` y `acknowledge`, token propio).** **FUERA DE ESTA PR / PENDIENTE.** No existe `src/fuentes/pubsub-http.ts` ni su test. La interfaz `Suscriptor` es el contrato que ese cliente tendrá que cumplir.

**CA-P18 · Errores de Pub/Sub con códigos cerrados.** **PARCIAL.**
- **En esta PR** (el contrato del error, no su origen): `ErrorPubSub` es `Pub/Sub: <código>` más ` (HTTP <estado>)` si hay estado, con códigos de la lista cerrada `red`, `cuota_o_servidor` (transitorios), `no_autorizado`, `permiso`, `no_existe` y `http` (no transitorios). El mensaje nunca lleva otra cosa. El ciclo decide transitorio o no por esa propiedad (CA-P11) y `recibir` muestra el mensaje tal cual.
- **Fuera de esta PR:** cómo se traducen las respuestas HTTP y del endpoint de token a esos códigos, `credencial_invalida`, `scope_faltante` y que el cuerpo de un error de Google no se copie.

**CA-P19 · El cliente de Gmail suma `cuenta()` y `watch()` reales.** **FUERA DE ESTA PR / PENDIENTE.** `src/fuentes/gmail-http.ts` y `test/gmail-http.test.ts` quedan idénticos a `main`. `ClienteWatch` es una interfaz que hoy solo implementa `BuzonFalso`.

### Privacidad, paquete y repo

**CA-P20 · La salida del modo continuo no tiene contenido ni secretos.**
Dado `recibir` en modo continuo de punta a punta (comando real, cliente de Gmail de #14 sobre `fetch` falso para sincronizar, `BuzonFalso` como cliente de watch, `SuscriptorFalso`, base temporal), con los 12 correos de la demo, un mail ilegible, un aviso propio, uno de otra cuenta y uno ilegible, y un `ErrorPubSub('cuota_o_servidor', 500)` en un pedido de avisos, cuando se juntan stdout y stderr, entonces no contienen: ninguna cadena sensible de `test/privacidad.test.ts` (asuntos, líneas de cuerpo de más de 12 caracteres, nombres de adjuntos, base64, valores de campos), ninguna dirección (`legales@empresa.test`, `sofia.paz@empresa.test`), ningún `ackId`, ningún nombre de proyecto, topic o suscripción, ni el client secret, el refresh token o el access token de Gmail. Sí contienen las líneas `watch: vigente hasta …`, `avisos: 1 recibidos (historyId máx …)`, `avisos: 1 ignorados (otra_cuenta)`, `avisos: 1 ignorados (ilegible)` y el error `Pub/Sub: cuota_o_servidor (HTTP 500); se reintenta en 10 s`.

**CA-P21 · Los tests nuevos no usan red ni datos reales.**
- Los archivos de test nuevos (`gmail-avisos.test.ts`, `recibir-avisos.test.ts`) y `suscriptor-falso.ts` solo tienen direcciones `@empresa.test` (sin distinguir mayúsculas).
- Ningún archivo de `src/` ni de `test/` escribe una clave privada PEM (`BEGIN PRIVATE KEY`, `BEGIN RSA PRIVATE KEY`) y `src/` y `test/` siguen sin prefijos de secretos reales de Google (CA-G30).
- Los mails que devuelve el Gmail falso salen de `fixtures/bandeja-demo/correo/` (`demo()`) o de `correo()` de `test/buzon-falso.ts`.
- Todos inyectan el cliente, el suscriptor, el reloj y `esperar`: ningún test hace un pedido real ni duerme.
- Los escenarios del ticket quedan cubiertos: aviso → sincronización → ack (CA-P4), ráfaga → una sincronización (CA-P7), fallo al guardar → sin ack (CA-P5), renovación del watch (CA-P2).

**CA-P22 · Sin dependencias nuevas.**
Dado `intake/package.json`, cuando se lee, entonces `dependencies` sigue siendo solo `postal-mime`, `devDependencies`, `engines` y `scripts` no cambian, y ningún archivo de `src/` importa `googleapis`, `google-auth-library` ni `@google-cloud/*`.

**CA-P23 · El README dice la verdad sobre el estado y prepara la conexión.**
Dado `intake/README.md`, cuando se lee, entonces dentro de «Recepción desde Gmail (`legales@`)» hay una subsección «Avisos por Pub/Sub (modo continuo)» que:
- **abre con el estado**: el ciclo de avisos (pull, watch, ráfagas, respaldo) está implementado y probado con simulación; la conexión real con Google (watch real, suscripción real, credenciales de Pub/Sub) está **pendiente** y el issue #15 sigue abierto; y con las tres variables `recibir` hoy sale con 1 y el mensaje de CA-P25 («los avisos de Pub/Sub todavía no están conectados a Google»);
- describe lo que hace el ciclo (pull por conexión saliente, **sin endpoint público**, `users.watch` al arrancar y cada 24 h, una sincronización por ráfaga, `ack` después de guardar, respaldo cada `--intervalo`) como comportamiento probado con simulación, y que sin variables o con `--una-vez` no cambia nada;
- bajo «Cuando se conecte», solo lo que sigue siendo cierto sin código real: habilitar la API de Pub/Sub, crear el topic y la suscripción pull (`gcloud pubsub topics create`, `gcloud pubsub subscriptions create … --topic=… --ack-deadline=60 --expiration-period=never`), darle permiso de publicación a `gmail-api-push@system.gserviceaccount.com` sobre el topic (`roles/pubsub.publisher`) y un `roles/pubsub.subscriber` **solo sobre la suscripción** a la identidad que la lea (cuál es, pendiente: depende de la decisión de credenciales), con `add-iam-policy-binding`;
- explica las tres variables `GMAIL_PUBSUB_*` (todas o ninguna) y los dos mensajes de configuración, y que las credenciales con las que se hablará con Pub/Sub no están definidas todavía;
- muestra la salida del ciclo (`watch: vigente hasta …`, `avisos: …`), qué significa `--intervalo` en este modo y la tabla de errores del ciclo (`Pub/Sub: <código>` transitorios y no transitorios, reintento de 10 s, reentrega);
- lista los límites (un solo proceso por base, sin `users.stop`, `--ack-deadline`, avisos que pueden demorarse o perderse).
No menciona `--con-avisos`, el scope `pubsub`, `scope_faltante`, `sin_refresh_token` ni `GMAIL_PUBSUB_CREDENCIALES`, ni dice que `recibir` ya habla con `pubsub.googleapis.com`. La línea de `[#15]` en «Pendiente» dice que es **parcial** y que la conexión real está **pendiente**, y no dice «hecho». Se conservan las cadenas que fijan CA-G32 y CA-S19 (`INTAKE_BASE`, `infraestructura aprobada`, `0600`, `delegación de dominio`, `revocar`, `chmod 600`, `Desktop app`, `Internal`, `refresh_invalido`, etc.). La fila de `autorizar-gmail` de la tabla de comandos, el paso 3 de «Autorizar», la línea de «Qué hace» (solo Google: `gmail.googleapis.com` y `oauth2.googleapis.com`), la viñeta de «Qué pedirle a IT» y «Estado persistente» quedan como en `main`.

**CA-P24 · Lo existente no cambia.**
- Los 260 tests anteriores a #15 pasan sin modificarse. Los únicos archivos de test existentes que se tocan (`buzon-falso.ts`, `privacidad.test.ts`, `docs.test.ts`) solo reciben código o tests agregados (respecto de `main`, ninguna línea eliminada). `gmail-http.test.ts`, `oauth.test.ts`, `autorizar-gmail.test.ts` y `credenciales.test.ts` quedan idénticos a `main`.
- `npm start` imprime lo mismo que antes.
- No cambian `src/cli.ts`, `src/intake.ts`, `src/reporte.ts`, `src/resumen.ts`, `src/tipos.ts`, `src/lectores/`, `src/store.ts`, `src/fuentes/gmail.ts`, `src/fuentes/gmail-http.ts`, `src/fuentes/credenciales.ts`, `src/fuentes/oauth.ts`, `src/autorizar-gmail.ts`, `package.json`, `fixtures/`, `.github/workflows/`, `docs/`. No existe `src/fuentes/pubsub-http.ts`. Cambian solo `src/recibir.ts` (modo continuo, dependencia `crearAvisos`) y el archivo nuevo `src/fuentes/gmail-avisos.ts`. No hay tablas ni migraciones nuevas.
- `npm run typecheck` pasa (sintaxis borrable: sin `enum` ni parameter properties).

**CA-P25 · Con las tres variables y sin conexión de avisos, `recibir` no las ignora.**
Dado `recibir` sin `--una-vez`, con las tres variables `GMAIL_PUBSUB_*` bien definidas, credenciales de Gmail válidas y **sin** una conexión de avisos inyectada (el caso real en esta PR), cuando corre, entonces:
- stderr muestra exactamente `Los avisos de Pub/Sub todavía no están conectados a Google: quitá las variables GMAIL_PUBSUB_* o usá --una-vez.` (sin valores de las variables);
- sale con 1, stdout queda vacío, **no abre ni crea la base** y no crea el cliente de Gmail;
- el orden de los errores es: base (`INTAKE_BASE`), credenciales de Gmail, configuración de avisos (CA-P13) y, por último, este;
- dado `--una-vez`, o ninguna variable, entonces corre como en #14 (CA-P14).

## Qué queda afuera

- Todo lo marcado **FUERA DE ESTA PR** (CA-P15, CA-P17, CA-P19 y el mapeo de errores de CA-P18) y los pendientes de «Alcance de esta PR».
- Endpoint HTTP público, webhook push o cualquier listener.
- StreamingPull (gRPC) y dependencias nuevas.
- `users.stop` al cortar el proceso.
- Persistir la expiración del watch, o tocar el cursor y las tablas del Intake (estado propio: ninguno).
- Más de un proceso `recibir` por base (sigue sin lock).
- Usar el `historyId` o la dirección del aviso para decidir qué leer.
- `modifyAckDeadline`: si la sincronización tarda más que el plazo de la suscripción, el aviso se reentrega y causa una sincronización extra inocua (el README recomienda `--ack-deadline=60`).
- Crear el topic, la suscripción o los permisos IAM desde el programa: lo hace IT con el README.
- Cambiar lo que pide `autorizar-gmail` (sigue siendo solo `gmail.readonly`).
- Cambiar el contrato de `--intervalo` (rango y valor por defecto).
- Validar contra un proyecto real de Google Cloud (diseño, decisión 20, diferida).
