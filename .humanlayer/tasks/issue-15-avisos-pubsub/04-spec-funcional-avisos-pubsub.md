---
task: issue-15-avisos-pubsub
type: spec-funcional
repo: legales-pedidos
fuentes: ticket.md, 02-research-avisos-pubsub.md, 03-design-discussion-avisos-pubsub.md (decisiones 1–26, revisión 2, sin preguntas abiertas)
---

# Spec funcional: avisos de Gmail por Pub/Sub pull y renovación del watch (#15)

Comportamiento observable del modo continuo de `npm run recibir` en `intake/`. Es de consola y no tiene UI, así que no aplican anchos de pantalla.

**Revisión 2.** El dueño decidió que Pub/Sub se lea con OAuth, reutilizando el refresh token ya autorizado de `legales@` (scopes `gmail.readonly` + `pubsub`), y no con una cuenta de servicio (diseño, decisiones 2 y 21 a 26). Cambian CA-P13, CA-P15, CA-P17, CA-P18, CA-P20, CA-P21, CA-P23 y CA-P24; el resto sigue igual. El código commiteado implementa la versión anterior: el delta está en [05-spec-tecnica](05-spec-tecnica-avisos-pubsub.md) §8 y en [06-tareas](06-tareas.md).

**Numeración.** Los CA de este issue usan el prefijo `CA-P`. Siguen vigentes `CA-1…CA-24` (#6), `CA-S1…CA-S19` (#13) y `CA-G1…CA-G34` (#14), que nombran tests existentes. Si algo no coincide, la precedencia es: [03-design-discussion](03-design-discussion-avisos-pubsub.md) > [02-research](02-research-avisos-pubsub.md) > [ticket](ticket.md).

**Datos.** Todos ficticios, con dominio `@empresa.test`: buzón `legales@empresa.test` y otra cuenta `sofia.paz@empresa.test`. Recursos de prueba: proyecto `proyecto-de-prueba`, topic `topic-de-prueba`, suscripción `suscripcion-de-prueba`. Credenciales de Gmail de #14 (`id-cliente-de-prueba`, `secreto-de-prueba-no-real`, `refresh-de-prueba-no-real`, `acceso-de-prueba-no-real`), que son también las que usa el cliente de Pub/Sub para pedir su token; para Pub/Sub, access token `acceso-pubsub-de-prueba-no-real`, `ackId` `ack-de-prueba-<n>` y `messageId` `id-mensaje-de-prueba`. No hay claves ni cuentas de servicio. Los mails que devuelve el Gmail falso son los 12 `.eml` de `fixtures/bandeja-demo/correo/` (`demo()`). Bases y archivos viven en carpetas `mkdtemp` del sistema. Ningún test usa la red, credenciales reales ni mails reales.

## Vocabulario

- **Aviso:** mensaje de Pub/Sub cuyo `data` es `{"emailAddress","historyId"}` en base64. Solo dice que hay algo nuevo: el `historyId` del aviso no decide nada, manda el cursor guardado (#14).
- **Aviso propio:** legible y de la cuenta del buzón. **Aviso ignorable:** ilegible (no es base64/JSON, o falta un `historyId` numérico) o de otra `emailAddress`.
- **En la mano:** los avisos que devolvió un `pull` antes de empezar la sincronización siguiente.
- **Confirmar (`ack`):** decirle a Pub/Sub que el aviso ya se atendió. Sin confirmar, Pub/Sub lo entrega de nuevo.
- **Respaldo:** sincronización que se hace aunque no haya avisos, cuando pasaron `--intervalo` segundos desde el fin de la última sincronización (cualquiera sea su origen).
- **Watch:** el pedido `users.watch` que le dice a Gmail que publique avisos de Recibidos en el topic. Vence a los 7 días; se renueva cada 24 h.
- **Modo continuo con avisos:** `recibir` sin `--una-vez` y con las tres variables `GMAIL_PUBSUB_*`.

## Reglas

1. **Un solo dueño del ritmo.** Dentro del modo continuo todo es secuencial: renovar, pedir avisos, sincronizar, confirmar. Nunca hay dos sincronizaciones a la vez, porque la sincronización de #14 no es segura en concurrencia.
2. **Se confirma después de guardar.** Un aviso se confirma solo cuando la sincronización que lo cubre terminó bien (mensajes y cursor guardados en la tanda de #13). Un aviso sin confirmar se reentrega y vuelve a sincronizar; sincronizar de nuevo es inocuo.
3. **Los avisos que llegan durante una sincronización no se confirman con ella:** se atienden en la vuelta siguiente.
4. **Sin contenido en la salida.** El modo continuo imprime solo `historyId`, cantidades, la fecha de vencimiento del watch y códigos de error. Nunca direcciones, ids de mensaje, `ackId`, tokens, claves ni nombres de proyecto, topic o suscripción.
5. **`recibir` sin variables `GMAIL_PUBSUB_*`, o con `--una-vez`, se comporta exactamente como en #14.**

## Cobertura del ticket

| Criterio del ticket | CA |
|---|---|
| `users.watch` al arrancar, renovación diaria, expiración informada sin contenido | CA-P1, CA-P2, CA-P3, CA-P19 |
| Suscripción pull, aviso → sincronización → ack después de guardar, repetidos y desordenados no duplican | CA-P4, CA-P5, CA-P6, CA-P9, CA-P11, CA-P17, CA-P18 |
| Ráfagas en una sola sincronización, una a la vez | CA-P7, CA-P8 |
| Respaldo periódico con intervalo configurable | CA-P10 |
| Variables de entorno fuera del repo, sin endpoint público | CA-P13, CA-P14, CA-P15, CA-P16 |
| Credenciales de la cuenta que lee Pub/Sub (OAuth con el refresh token de `legales@`) | CA-P15, CA-P17, CA-P18 |
| Logs sin contenido, cubiertos por `test/privacidad.test.ts` | CA-P20 |
| Tests sin red con suscriptor falso y mails de `fixtures/bandeja-demo/correo/` | CA-P4 a CA-P8, CA-P21 |
| README | CA-P23 |
| Cierre limpio, paquete y compatibilidad (del diseño) | CA-P12, CA-P22, CA-P24 |

## Criterios de aceptación

### Watch

**CA-P1 · Al arrancar: watch, vencimiento informado y sincronización inicial.**
Dado `recibir --intervalo 60` en modo continuo con avisos, con el topic `topic-de-prueba` del proyecto `proyecto-de-prueba`, cuando arranca, entonces, en este orden:
- lee la dirección del buzón (`users.getProfile`) y llama a `users.watch` con `projects/proyecto-de-prueba/topics/topic-de-prueba`, solo para Recibidos (`INBOX`);
- imprime `watch: vigente hasta <fecha ISO UTC>` con la expiración que devolvió Gmail (por ejemplo `watch: vigente hasta 2026-12-13T10:00:00.000Z`); la expiración queda solo en memoria y en esa línea, no se guarda en la base;
- hace una sincronización inicial (recupera lo que llegó mientras el proceso estaba caído) con la misma salida de #14 (línea de informe y resumen, con la regla de #14 de cuándo se imprimen);
- recién entonces empieza a pedir avisos.

**CA-P2 · Renovación cada 24 horas.**
Dado un proceso en modo continuo cuyo último `watch` exitoso fue hace menos de 24 h, cuando pasa el tiempo, entonces no llama a `users.watch` de nuevo. Dado que pasaron 24 h o más desde el último `watch` exitoso, entonces antes del próximo pedido de avisos llama a `users.watch` con el mismo topic e imprime una nueva línea `watch: vigente hasta …`. El intervalo de 24 h es constante: no se configura.

**CA-P3 · Fallos del watch.**
- Dado un error **no transitorio** de `users.watch` o de la lectura de la dirección **al arrancar** (topic inexistente, sin permiso de publicación, credenciales inválidas), cuando arranca, entonces stderr muestra el mensaje cerrado del error (por ejemplo `Gmail: permiso (HTTP 403)`), sale con 1, no hace ninguna sincronización ni pide avisos, y cierra la base.
- Dado un error **transitorio** (`Gmail: red`, `cuota_o_servidor`, `cuota_diaria`) al arrancar, entonces stderr muestra `<mensaje>; se reintenta en <intervalo> s`, **no corta**, hace la sincronización inicial, sigue con el ciclo y reintenta el watch pasados `--intervalo` segundos.
- Dado un error de cualquier tipo en una **renovación posterior**, entonces se informa igual (`<mensaje>; se reintenta en <intervalo> s`), no corta y se reintenta cada `--intervalo` segundos: el respaldo sigue vigente.

### Avisos y sincronización

**CA-P4 · Un aviso dispara una sincronización y se confirma después de guardar.**
Dado un buzón sin cursor atrasado, un aviso propio publicado y 12 mails nuevos de la demo en el buzón, cuando el ciclo pide avisos, entonces:
- imprime `avisos: 1 recibidos (historyId máx <H>)` con el `historyId` del aviso;
- hace **una** sincronización (de #14) que guarda los 12 mails y el cursor en una tanda, con su línea de informe y el resumen;
- confirma el aviso **después** de esa sincronización (el orden observable es: pedir avisos, guardar la tanda, confirmar) y confirma exactamente los `ackId` que tenía en la mano;
- vuelve a pedir avisos.

**CA-P5 · Si no se guardó la tanda, no se confirma.**
- Dado un aviso propio y una sincronización que falla de forma **transitoria** (`Gmail: red`), entonces stderr muestra `<mensaje>; se reintenta en <intervalo> s`, el aviso no se confirma, espera 10 s y sigue; cuando Pub/Sub reentrega el aviso, la sincronización guarda y recién ahí se confirma.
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
- Dado un `pull` que devuelve vacío (la suscripción sin mensajes), entonces espera 1 s antes del siguiente y no imprime nada. Dado un `pull` que no responde en el tope del cliente (el menor entre lo que falta para el respaldo y 30 s, con un mínimo de 1 s), entonces se trata como vacío y el ciclo sigue.

**CA-P11 · Errores de Pub/Sub.**
- Dado un error **transitorio** al pedir avisos (`Pub/Sub: red`, `cuota_o_servidor`), cuando ocurre, entonces stderr muestra `Pub/Sub: <código>[ (HTTP n)]; se reintenta en 10 s`, espera 10 s y sigue. El respaldo corre igual cuando le toca, incluso si Pub/Sub sigue fallando (una sincronización por intervalo, sin confirmar nada).
- Dado un error **transitorio** al confirmar, entonces stderr muestra `<mensaje>; los avisos se reentregarán` y sigue (la reentrega es inocua).
- Dado un error **no transitorio** de Pub/Sub (`no_autorizado`, `credencial_invalida`, `scope_faltante`, `permiso`, `no_existe`, `http`) al pedir o al confirmar, entonces `recibir` sale con 1 con ese mensaje (`Pub/Sub: permiso (HTTP 403)`, por ejemplo), sin imprimir el cuerpo de la respuesta.

**CA-P12 · Corte limpio.**
Dado el modo continuo con avisos, cuando llega SIGINT o SIGTERM durante el pedido de avisos, durante una sincronización, durante el watch o durante una pausa, entonces no se confirma nada nuevo, se cierra la base, stdout termina con `Corte: se guardó hasta la última tanda completa` y sale con 0. Una segunda señal termina el proceso con el comportamiento por defecto de Node (como en #14).

### Configuración y compatibilidad

**CA-P13 · Variables de entorno: todas o ninguna.**
Las variables son `GMAIL_PUBSUB_PROYECTO` (id del proyecto), `GMAIL_PUBSUB_TOPIC` y `GMAIL_PUBSUB_SUSCRIPCION` (nombres cortos, no `projects/…`). Una variable vacía cuenta como no definida. Las credenciales no tienen variable propia: son las de Gmail (CA-P15).
- Dado ninguna definida, cuando se leen, entonces no hay avisos (CA-P14). La variable retirada `GMAIL_PUBSUB_CREDENCIALES` no se lee: sola no activa los avisos.
- Dado alguna definida y otras no, cuando corre `recibir` sin `--una-vez`, entonces sale con 1, stderr nombra **las variables que faltan** (nunca valores) y, por orden de chequeo, no abrió la base ni pidió nada a Gmail ni a Pub/Sub. Por ejemplo: `Faltan variables de los avisos de Gmail (GMAIL_PUBSUB_TOPIC, GMAIL_PUBSUB_SUSCRIPCION): definí las tres o ninguna.`
- Dado un proyecto, topic o suscripción que no cumple `[A-Za-z0-9._~+%-]{1,255}`, entonces sale con 1 y stderr nombra la variable inválida, sin mostrar su valor.
- Dado `--una-vez`, entonces las variables `GMAIL_PUBSUB_*` no se leen ni se validan (aunque estén incompletas).
- Dado que las credenciales de Gmail o la base fallan, entonces esos errores salen antes que los de los avisos, con los mensajes de #14.

**CA-P14 · Sin avisos o con `--una-vez`, nada cambia.**
Dado `recibir` sin ninguna variable `GMAIL_PUBSUB_*` (en bucle), cuando corre, entonces se comporta exactamente como en #14: sincroniza, espera `--intervalo`, repite; no crea el suscriptor de Pub/Sub, no llama a `users.getProfile` ni a `users.watch` y no imprime ninguna línea `watch:` ni `avisos:`. Lo mismo vale para `--una-vez` aunque las tres variables estén definidas. Los tests `CA-G21` a `CA-G26` de #14 pasan sin cambios.

**CA-P15 · Credenciales de Pub/Sub: el refresh token de `legales@` con el scope `pubsub`.**
- **Reautorizar.** Dado `npm run autorizar-gmail -- --cuenta <email> [--credenciales <ruta>]` sin más opciones, cuando autoriza, entonces se comporta como en #14: pide solo `gmail.readonly` y cualquier otro conjunto otorgado falla con `Autorización fallida: scope_distinto`, sin guardar nada. Dada la opción `--con-avisos`, entonces la URL de consentimiento pide `gmail.readonly` y `https://www.googleapis.com/auth/pubsub`, y la verificación acepta **exactamente** ese conjunto, en cualquier orden. Si Google otorga solo uno de los dos (por ejemplo, la persona desmarcó Pub/Sub), uno de más o ninguno, entonces falla con `Autorización fallida: scope_distinto`, no guarda nada y el archivo de credenciales anterior queda igual. Con éxito guarda los mismos tres campos de #14 (`clientId`, `clientSecret`, `refreshToken`) con permisos `0600` y con el mismo mensaje final. Ni el refresh token ni el código se imprimen. `--con-avisos` no lleva valor y `USO` la lista: `Uso: npm run autorizar-gmail -- --cuenta <email> [--credenciales <ruta>] [--con-avisos]`.
- **Leer las credenciales.** Dado `recibir` en modo continuo con avisos, cuando el cliente de Pub/Sub necesita credenciales, entonces usa las de Gmail que `recibir` ya leyó (variables `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, o el archivo de `--credenciales`/`GMAIL_CREDENCIALES`, con las reglas de #14: fuera del repo, `0600`). No hay variable ni archivo propios de Pub/Sub. El access token de Pub/Sub es propio, acotado a Pub/Sub y distinto del de Gmail (CA-P17).
- **Sin el scope.** Dado un refresh token sin el scope `pubsub` (Google responde `invalid_scope` o `invalid_grant` al pedirlo), cuando el ciclo pide el primer aviso, entonces `recibir` ya hizo el watch y la sincronización inicial, no confirma nada, sale con 1 y stderr muestra solo `Pub/Sub: scope_faltante (HTTP 400): volvé a correr npm run autorizar-gmail con --con-avisos`, sin cuerpo de respuesta, tokens ni nombres de recursos.
- No hay cuenta de servicio, clave JSON ni delegación de dominio.

**CA-P16 · Sin endpoint HTTP público.**
Dado el código nuevo, cuando se revisa, entonces `gmail-avisos.ts`, `pubsub-http.ts` y `recibir.ts` no importan módulos de servidor o sockets (`node:http`, `node:https`, `node:http2`, `node:net`, `node:tls`, `node:dgram`), no llaman a `.listen(` y no importan `oauth.ts` (el servidor de loopback es solo de `autorizar-gmail`). Toda la comunicación es saliente: `gmail.googleapis.com`, `oauth2.googleapis.com` y `pubsub.googleapis.com`. A Pub/Sub no se le envía contenido de mails.

### Cliente de Pub/Sub y de Gmail

**CA-P17 · Pull y ack por REST con un token propio sacado del refresh token.**
Dado el cliente de Pub/Sub sobre un `fetch` falso y las credenciales de Gmail de prueba, cuando pide avisos, entonces:
- hace `POST https://pubsub.googleapis.com/v1/projects/<proyecto>/subscriptions/<suscripción>:pull` con `{"maxMessages": <max>}` y `authorization: Bearer <access token>`; los nombres van con `encodeURIComponent`;
- el access token sale de `POST https://oauth2.googleapis.com/token` con un formulario `client_id`, `client_secret`, `refresh_token` (los de Gmail), `grant_type=refresh_token` y `scope=https://www.googleapis.com/auth/pubsub`, de modo que el token queda acotado a Pub/Sub; es **distinto del de Gmail**, que se sigue pidiendo sin `scope`; queda solo en memoria y se reusa hasta 60 s antes de vencer; ante un 401 de la API se pide otro una vez; no hay JWT ni clave privada;
- `pull` devuelve `[]` si la respuesta es `{}`, y por cada mensaje solo `ackId` y `data`;
- `ack` hace `POST …:acknowledge` con `{"ackIds": [...]}`; con una lista vacía no hace ningún pedido;
- no reintenta por dentro: el ciclo es el reintento.

**CA-P18 · Errores de Pub/Sub con códigos cerrados.**
Dado cualquier falla del cliente de Pub/Sub (de la API o del endpoint de token), entonces el error es `Pub/Sub: <código>` más ` (HTTP <estado>)` si hubo respuesta, con códigos de esta lista cerrada y nunca con cuerpo, URL, token, secreto ni nombres de recursos:

| Situación | Código | Transitorio |
|---|---|---|
| el `fetch` falla o vence el tiempo máximo del pedido | `red` | sí |
| 429, 500, 502, 503, 504 (de la API o del endpoint de token) | `cuota_o_servidor` | sí |
| 401 de la API (segunda vez en el mismo pedido) o token sin `access_token` | `no_autorizado` | no |
| el endpoint de token responde 400 o 401 con `error` `invalid_scope` o `invalid_grant`, o un token cuyo `scope` no incluye el de Pub/Sub | `scope_faltante` | no |
| el endpoint de token responde 400 o 401 con otro `error` (por ejemplo `invalid_client`) o sin uno legible | `credencial_invalida` | no |
| el endpoint de token responde otro no-2xx | `no_autorizado` | no |
| 403 | `permiso` | no |
| 404 | `no_existe` | no |
| cualquier otro no-2xx, o 2xx que no es JSON | `http` | no |

`scope_faltante` agrega al mensaje `: volvé a correr npm run autorizar-gmail con --con-avisos` (con un token 2xx sin el scope no hay estado: `Pub/Sub: scope_faltante: volvé a correr …`). Del cuerpo de un error del endpoint de token solo se lee el campo `error` para decidir; nunca se copia. Una señal abortada no es un error de red: el cliente relanza el motivo de la señal.

**CA-P19 · El cliente de Gmail suma `cuenta()` y `watch()`.**
Dado el cliente HTTP de Gmail de #14, cuando se llama a `cuenta()`, entonces hace `GET …/users/me/profile` y devuelve `emailAddress`. Cuando se llama a `watch(topic)`, entonces hace `POST …/users/me/watch` con `{"topicName": <topic>, "labelIds": ["INBOX"], "labelFilterBehavior": "INCLUDE"}` y devuelve `{ expiracion }` con el `expiration` de la respuesta como número (epoch ms). Reusa el access token, los reintentos y los timeouts de #14, y los errores son los `ErrorGmail` de #14 (`Gmail: permiso (HTTP 403)`, por ejemplo). Una respuesta 2xx sin `emailAddress` o sin una `expiration` numérica da `Gmail: http (HTTP <estado>)`. El resto del cliente no cambia.

### Privacidad, paquete y repo

**CA-P20 · La salida del modo continuo no tiene contenido ni secretos.**
Dado `recibir` en modo continuo de punta a punta (comando, cliente de Gmail y cliente de Pub/Sub reales sobre `fetch` falsos, base temporal), con los 12 correos de la demo, un mail ilegible, un aviso propio, uno de otra cuenta y uno ilegible, y un error 500 de Pub/Sub cuyo cuerpo tiene texto de la demo y una dirección, cuando se juntan stdout y stderr, entonces no contienen: ninguna cadena sensible de `test/privacidad.test.ts` (asuntos, líneas de cuerpo de más de 12 caracteres, nombres de adjuntos, base64, valores de campos), ninguna dirección (`legales@empresa.test`, `sofia.paz@empresa.test`), ningún `ackId` ni `messageId`, ningún nombre de proyecto, topic o suscripción, ni el client secret, el refresh token, los access tokens de Gmail y de Pub/Sub. Sí contienen las líneas `watch: vigente hasta …`, `avisos: 1 recibidos (historyId máx …)`, `avisos: 1 ignorados (otra_cuenta)`, `avisos: 1 ignorados (ilegible)` y el error `Pub/Sub: cuota_o_servidor (HTTP 500); se reintenta en 10 s`.

**CA-P21 · Los tests nuevos no usan red ni datos reales.**
- Los archivos de test nuevos y `suscriptor-falso.ts` solo tienen direcciones `@empresa.test` (sin distinguir mayúsculas).
- Ningún archivo de `src/` ni de `test/` escribe una clave privada PEM (`BEGIN PRIVATE KEY`, `BEGIN RSA PRIVATE KEY`) y `src/` y `test/` siguen sin prefijos de secretos reales de Google (CA-G30). Ya no hay claves ni cuentas de servicio en el flujo.
- Los mails que devuelve el Gmail falso salen de `fixtures/bandeja-demo/correo/` (`demo()`) o de `correo()` de `test/buzon-falso.ts`.
- Todos inyectan `fetch`, el cliente, el suscriptor, el reloj y `esperar`: ningún test hace un pedido real ni duerme.
- Los escenarios del ticket quedan cubiertos: aviso → sincronización → ack (CA-P4), ráfaga → una sincronización (CA-P7), fallo al guardar → sin ack (CA-P5), renovación del watch (CA-P2).

**CA-P22 · Sin dependencias nuevas.**
Dado `intake/package.json`, cuando se lee, entonces `dependencies` sigue siendo solo `postal-mime`, `devDependencies`, `engines` y `scripts` no cambian, y ningún archivo de `src/` importa `googleapis`, `google-auth-library` ni `@google-cloud/*`.

**CA-P23 · El README explica la puesta en marcha en Google Cloud.**
Dado `intake/README.md`, cuando se lee, entonces dentro de «Recepción desde Gmail (`legales@`)» hay una subsección «Avisos por Pub/Sub (modo continuo)» que explica:
- que el modo continuo con avisos es por pull (conexión saliente, **sin endpoint público**), que hace `users.watch` al arrancar y cada 24 h, que mantiene el respaldo periódico y que sin las variables o con `--una-vez` el comportamiento no cambia;
- qué pedirle a IT, en el proyecto de Google Cloud del cliente OAuth: habilitar la API de Pub/Sub, crear el topic y la suscripción pull (con `gcloud pubsub topics create`, `gcloud pubsub subscriptions create … --topic=… --ack-deadline=60 --expiration-period=never`), darle permiso de publicación a `gmail-api-push@system.gserviceaccount.com` sobre el topic (`roles/pubsub.publisher`) y darle a `legales@` `roles/pubsub.subscriber` **solo sobre la suscripción**, sin roles de proyecto (`gcloud pubsub subscriptions add-iam-policy-binding … --member=user:legales@<dominio>`);
- cómo reautorizar a `legales@` con el scope nuevo: `npm run autorizar-gmail -- --cuenta legales@<dominio> --credenciales <ruta> --con-avisos` (la misma sintaxis de «Autorizar»), que sin la opción se sigue pidiendo solo `gmail.readonly`, y qué hacer si sale `sin_refresh_token` (revocar el acceso de la app en la cuenta de `legales@` y repetir);
- las tres variables `GMAIL_PUBSUB_*`, que se definen todas o ninguna, y que las credenciales son las de Gmail (el archivo sigue siendo un secreto fuera del repo con `chmod 600`);
- cómo correrlo (`npm run recibir -- --intervalo 60`), qué significa `--intervalo` en este modo, un ejemplo de la salida y los códigos de error nuevos (`Pub/Sub: …`, incluido `scope_faltante` → reautorizar con `--con-avisos`, y `permiso` → falta `roles/pubsub.subscriber` en la suscripción o la API de Pub/Sub no está habilitada en el proyecto del cliente OAuth);
- que el programa ahora también habla con `pubsub.googleapis.com` (sin enviar contenido de mails), que no hace `users.stop` al cortar (el watch vence solo y los avisos quedan retenidos en la suscripción), que sigue habiendo un solo proceso `recibir` por base y que, si la organización aplica el control de sesión de Google Cloud, el refresh token puede caducar y habrá que reautorizar.

Otras correcciones del README: la línea que dice que solo habla con `gmail.googleapis.com` y `oauth2.googleapis.com` se corrige; la frase «nada de delegación de dominio …» de «Qué pedirle a IT» se aclara (no hay cuenta de servicio; sigue sin haber delegación de dominio, cadena que fija CA-G32); la fila de `autorizar-gmail` de la tabla de comandos y los pasos de «Autorizar» mencionan `--con-avisos` y el conjunto de scopes; «Estado persistente» deja de decir que Pub/Sub queda afuera; «Pendiente» marca #15 como hecho.

**CA-P24 · Lo existente no cambia.**
- Los 260 tests anteriores a #15 pasan sin modificarse. Los únicos archivos de test existentes que se tocan (`buzon-falso.ts`, `gmail-http.test.ts`, `privacidad.test.ts`, `docs.test.ts`, `oauth.test.ts`, `autorizar-gmail.test.ts`) solo reciben código o tests agregados. `credenciales.test.ts` y `src/fuentes/credenciales.ts` quedan idénticos a `main`.
- `npm start` imprime lo mismo que antes.
- No cambian `src/cli.ts`, `src/intake.ts`, `src/reporte.ts`, `src/resumen.ts`, `src/tipos.ts`, `src/lectores/`, `src/store.ts`, `src/fuentes/gmail.ts`, `src/fuentes/credenciales.ts`, `fixtures/`, `.github/workflows/`, `docs/`. Cambian solo de forma acotada `src/fuentes/oauth.ts` (parámetro `scopes` y comparación por conjunto) y `src/autorizar-gmail.ts` (opción `--con-avisos`). No hay tablas ni migraciones nuevas.
- `npm run typecheck` pasa (sintaxis borrable: sin `enum` ni parameter properties).

## Qué queda afuera

- Endpoint HTTP público, webhook push o cualquier listener.
- StreamingPull (gRPC) y dependencias nuevas.
- `users.stop` al cortar el proceso.
- Persistir la expiración del watch, o tocar el cursor y las tablas del Intake (estado propio: ninguno).
- Más de un proceso `recibir` por base (sigue sin lock).
- Usar el `historyId` o la dirección del aviso para decidir qué leer.
- `modifyAckDeadline`: si la sincronización tarda más que el plazo de la suscripción, el aviso se reentrega y causa una sincronización extra inocua (el README recomienda `--ack-deadline=60`).
- Crear el topic, la suscripción o los permisos IAM desde el programa: lo hace IT con el README.
- Cuenta de servicio, claves JSON, JWT y delegación de dominio.
- Cambiar lo que pide `autorizar-gmail` por defecto (sigue siendo solo `gmail.readonly`), acotar el access token de Gmail o guardar en el archivo de credenciales qué scopes tiene el token.
- Cambiar el contrato de `--intervalo` (rango y valor por defecto).
- Validar contra un proyecto real de Google Cloud: el rol exacto de Gmail sobre el topic, la espera real de un `pull`, la cobertura de `labelIds: INBOX`, que Google respete `scope` en un refresh (si lo ignora, el cliente lo tolera), que la reautorización devuelva refresh token, que el scope `pubsub` esté permitido para la app interna, que el control de sesión de Google Cloud no caduque el refresh token y que topic, suscripción y API habilitada estén en el proyecto del cliente OAuth son riesgos de despliegue (diseño, decisión 20).
