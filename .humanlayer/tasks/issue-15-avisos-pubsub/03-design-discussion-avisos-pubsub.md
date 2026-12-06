---
task: issue-15-avisos-pubsub
type: design-discussion
repo: legales-pedidos
branch: agent/issue-15-intake-avisos-de-gmail-por-pubsub-pull-y-8ghh
sha: 3fcb46c
revision: 3
---

# Design discussion · avisos de Gmail por Pub/Sub pull y renovación del watch (#15)

## Summary of change request

`npm run recibir` en modo continuo se suscribe por **Pub/Sub pull** (conexión saliente, sin endpoint público) a los avisos de Gmail del buzón `legales@`. Cada aviso (`{emailAddress, historyId}`) dispara la sincronización por historial de #14. El proceso mantiene vigente el `watch` (`users.watch` al arrancar y al menos una vez por día) y conserva la sincronización periódica de respaldo con intervalo configurable, porque los avisos pueden demorarse o perderse.

Reglas del ticket: `ack` solo después de guardar la tanda; ráfagas agrupadas en una sola sincronización y nunca más de una a la vez; configuración por variables de entorno fuera del repo; logs solo con `historyId`, cantidades y códigos, cubiertos por `test/privacidad.test.ts`; tests sin red con un suscriptor falso; README con la puesta en marcha en Google Cloud.

> **Revisión 2 (después de implementar).** El dueño del repo decidió que Pub/Sub se lea con **OAuth, reutilizando el refresh token ya autorizado de `legales@`** (el de #14: `autorizar-gmail`, `GMAIL_CLIENT_ID/SECRET/REFRESH_TOKEN` o `GMAIL_CREDENCIALES`), y no con una cuenta de servicio. Esto **reemplaza la decisión 2** (cuenta de servicio + JWT RS256 + `GMAIL_PUBSUB_CREDENCIALES`), ajusta las decisiones 15 a 20 y agrega las 21 a 26. El resto (ciclo secuencial, ack después de guardar, respaldo, watch) no cambia. El código commiteado implementa la versión anterior: el delta está en [05-spec-tecnica](05-spec-tecnica-avisos-pubsub.md) §8 y en [06-tareas](06-tareas.md).

> **Revisión 3 (recorte de alcance, con todo implementado).** El dueño decidió **dejar solo lo simulado**. Esta PR conserva el ciclo de avisos (aviso, sincronización, `ack`; agrupación de ráfagas; una sincronización a la vez; respaldo periódico aunque falle Pub/Sub; renovación del watch cada 24 h; configuración por variables; privacidad de logs) probado con el suscriptor y el cliente de watch **falsos**, y saca todo lo que habla con Google: el cliente REST de Pub/Sub, `cuenta()`/`watch()` reales de Gmail y el cambio de OAuth (`--con-avisos`). **El issue #15 no se cierra con esta PR** (`Refs #15`). Las decisiones 2, 20 a 23 y 26 (OAuth, scopes, token, permisos de `legales@`) quedan **diferidas**: no se implementan ni se prueban acá y se reevaluarán cuando se conecte con Google. Ver «Alcance de esta PR (revisión 3)» y las decisiones 27 a 32. El código retirado sigue en el historial (árbol del commit `87e9194`).

## Alcance de esta PR (revisión 3)

| Pieza | En esta PR | Pendiente (no se implementa acá) |
|---|---|---|
| `fuentes/gmail-avisos.ts`: `Suscriptor`, `ClienteWatch`, `ConexionAvisos`, `ErrorPubSub`, `AvisosNoConectados`, `leerConfigAvisos`, `decodificarAviso`, `correrContinuo` | sí | |
| Modo continuo en `recibir.ts` con la conexión inyectable (`crearAvisos`) | sí | |
| Dobles de prueba: `SuscriptorFalso`, `relojFalso`, `BuzonFalso` con `cuenta()`/`watch()` falsos | sí | |
| Default de `recibir` con las tres `GMAIL_PUBSUB_*` y sin conexión real: sale con 1 y un mensaje cerrado (decisión 27) | sí | |
| Cliente REST de Pub/Sub (`pull`, `acknowledge`) y su token | no: se borra `pubsub-http.ts` con su test | sí |
| `users.getProfile` y `users.watch` reales (`cuenta()`/`watch()` en `gmail-http.ts`) | no: `gmail-http.ts` y su test vuelven a `main` | sí |
| OAuth con scope `pubsub` y `--con-avisos` (`oauth.ts`, `autorizar-gmail.ts`) | no: vuelven a `main` con sus tests | sí (y la decisión «OAuth o cuenta de servicio» vuelve a estar abierta) |
| README | estado honesto y lo que sigue siendo cierto sin código real (topic, suscripción, permisos, variables) | despliegue real, reautorización, errores del cliente real |

## Current State

- `npm run recibir` en bucle sincroniza cada `--intervalo` segundos (10–3600, 60 por defecto): un pedido nuevo tarda hasta ese intervalo en verse.
- Una vuelta guarda mensajes y cursor en una sola tanda atómica; repetirla es seguro (lo ya guardado da «ya procesado»). Dos sincronizaciones a la vez sobre la misma base **no** son seguras: el cursor se lee fuera de la transacción y gana la última escritura.
- Las credenciales de Gmail son un refresh token de `legales@` con un único scope (`gmail.readonly`); el comando de autorización rechaza cualquier otro scope.
- El README dice que el programa solo habla con `gmail.googleapis.com` y `oauth2.googleapis.com`, y lista #15 como pendiente.
- Un test fija que `package.json` no suma dependencias (solo `postal-mime`) y que `src/` no importa los SDK de Google.
- No hay código de Pub/Sub ni de `users.watch`, ni un reloj inyectable en `recibir`.

## Desired End State

> Revisión 3: lo que sigue es el objetivo del ticket completo. En esta PR solo se cumple lo que el ciclo hace con el suscriptor y el cliente de watch **falsos**; la conexión real a Google es pendiente. Los puntos que dependen de ella (reautorizar con `--con-avisos`, `scope_faltante`) no se implementan.

- Con las variables `GMAIL_PUBSUB_*` definidas, `npm run recibir -- [--intervalo N]` (sin `--una-vez`):
  1. llama a `users.watch` sobre `legales@` con el topic configurado y registra cuándo vence;
  2. hace una sincronización inicial (recupera lo que llegó mientras el proceso estaba caído);
  3. queda en un ciclo: pide avisos a la suscripción; si llegó alguno, sincroniza **una vez** y recién entonces los confirma (`ack`); si pasó `--intervalo` s sin ninguna sincronización, sincroniza igual (respaldo);
  4. renueva el `watch` cada 24 h.
- Ráfaga de avisos = una sincronización. Avisos que llegan mientras se sincroniza esperan en la suscripción y se atienden en la vuelta siguiente (otra sincronización, una sola para todos).
- Un aviso no confirmado (fallo al guardar, error transitorio, corte del proceso) vuelve a entregarse y vuelve a sincronizar: no se pierde ni duplica nada.
- Sin variables `GMAIL_PUBSUB_*` o con `--una-vez`, `recibir` se comporta exactamente como hoy.
- **(Revisión 3.)** Con las tres `GMAIL_PUBSUB_*` y sin conexión real inyectada (el caso de `npm run recibir` hoy), `recibir` sale con 1 y `Los avisos de Pub/Sub todavía no están conectados a Google: quitá las variables GMAIL_PUBSUB_* o usá --una-vez.`, sin abrir la base: no ignora las variables en silencio.
- Salida del modo continuo: solo `historyId`, cantidades, vencimiento del watch y códigos de error. Nunca direcciones, ids de mensaje, `ackId`, tokens, claves ni nombres de proyecto/topic/suscripción.
- *(Diferido, revisión 3.)* Para que eso funcione, `legales@` se reautoriza una vez con `npm run autorizar-gmail -- … --con-avisos` (scopes `gmail.readonly` + `pubsub`). Sin esa opción, `autorizar-gmail` sigue pidiendo solo `gmail.readonly` y `recibir` sin variables `GMAIL_PUBSUB_*` no necesita el scope nuevo.
- *(Diferido, revisión 3.)* Con un refresh token sin el scope `pubsub`, el modo continuo con avisos termina con 1 y un mensaje cerrado que indica reautorizar con `--con-avisos` (decisión 23).

## What we're not doing

- Endpoint HTTP público, webhook push o cualquier listener.
- StreamingPull (gRPC) y dependencias nuevas (`@google-cloud/pubsub`, `google-auth-library`, `googleapis`).
- `users.stop` al cortar el proceso (el watch vence solo; los avisos quedan retenidos en la suscripción).
- Persistir la expiración del watch o tocar el cursor y las tablas del Intake (estado propio: ninguno).
- Más de un proceso `recibir` por base (sigue sin lock).
- Usar el `historyId` del aviso para decidir nada: el cursor guardado manda.
- `modifyAckDeadline` (extender el plazo mientras se sincroniza).
- Crear el topic o la suscripción, ni dar permisos IAM, desde el programa: lo hace IT con el README.
- Cuenta de servicio, claves JSON, JWT o delegación de dominio (decisión 2).
- Acotar el access token de Gmail, cambiar el consentimiento (`prompt`) de `autorizar-gmail` o guardar en el archivo de credenciales qué scopes tiene el token (decisión 21).

## Proposed End State Architecture

### Forma de los datos primero

```ts
// gmail-avisos.ts (sin red ni store: todo inyectado)
interface MensajePubSub { ackId: string; data: string }          // data = base64 de {"emailAddress","historyId"}
interface Suscriptor {                                            // un solo método de ida y uno de vuelta
  pull(max: number, señal: AbortSignal): Promise<MensajePubSub[]>; // [] = nada; lanza ErrorPubSub; con señal abortada lanza señal.reason
  ack(ackIds: readonly string[]): Promise<void>;
}
interface ClienteWatch {                                          // lo que recibir necesita de Gmail además de sincronizar
  cuenta(): Promise<string>;                                      // users.getProfile.emailAddress
  watch(topic: string): Promise<{ expiracion: number }>;          // users.watch; expiración en epoch ms
}
interface ConexionAvisos { suscriptor: Suscriptor; watch: ClienteWatch }   // lo que `recibir` obtiene de la fábrica `crearAvisos`
interface Continuo {
  topic: string; intervaloMs: number;
  suscriptor: Suscriptor; watch: ClienteWatch;
  sincronizar(): Promise<boolean>;                                // true = tanda guardada; false = falla transitoria ya informada; lanza = fatal
  ahora(): number; esperar(ms: number, señal: AbortSignal): Promise<void>;
  salida(t: string): void; error(t: string): void; señal: AbortSignal;
}
function correrContinuo(c: Continuo): Promise<void>               // vuelve al abortar la señal; lanza ante error fatal
```

Estado de `correrContinuo` (locales, no persistido): `proximaRenovacion`, `proximoRespaldo`, `cuentaPropia`. Estado de `recibir`: igual que hoy (store, cliente, `importar`).

### Dos formas consideradas para cruzar el límite `recibir` ↔ avisos

| | A · el módulo de avisos es dueño del ciclo y recibe `sincronizar()` (elegida) | B · `recibir` conserva el bucle y consulta «siguiente disparo» |
|---|---|---|
| Interfaz | `correrContinuo({ …, sincronizar })` | `avisos.siguiente(): Promise<{motivo, confirmar()}>` |
| Dueño de «una sync a la vez» | uno: el ciclo (secuencial por construcción) | dos: el bucle de `recibir` y la cola interna de avisos |
| Dueño del ack | el módulo; la sincronización devuelve solo `boolean` | el que llama debe acordarse de `confirmar()` después de guardar |
| Qué sabe quien llama | «llamame cuando haga falta; devolveme si guardaste» | el protocolo ack/confirmación y el orden |
| `sincronizar` (gmail.ts) | sin cambios | sin cambios |

Se elige A: un solo dueño del ritmo y del ack, y `recibir` solo sabe cómo sincronizar e informar (lo que ya sabía). El ciclo secuencial elimina la concurrencia en vez de protegerla con un candado.

### Dos formas para el token de Pub/Sub (revisión 2; **diferida** en la 3)

El cliente de Pub/Sub necesita un access token con scope `pubsub` sacado del refresh token que `recibir` ya leyó.

| | A · `crearSuscriptor(config, cred, deps)` saca su propio token (elegida) | B · módulo compartido de tokens por refresh |
|---|---|---|
| Interfaz | el cliente recibe las `Credenciales` y hace el `grant_type=refresh_token` con `scope=pubsub` | `crearFuenteDeToken(cred, scope?)` que usan `gmail-http.ts` y `pubsub-http.ts`; `recibir` reparte `token()` |
| Dueño del access token | uno por cliente: su closure, en memoria | el módulo compartido (caché por scope) |
| Qué sabe quien llama (`recibir`) | solo las `Credenciales`, que ya tenía | además arma las fuentes de token y las reparte |
| Costo | ~20 líneas de POST de formulario repetidas; los errores se mapean a `ErrorPubSub`, donde ya se mapeaban | sacar `canjear` y sus reintentos de `gmail-http.ts` (que lanza `ErrorGmail`), generalizar el error y tocar código y tests de #14 |

Se elige A: cada token tiene un solo dueño, `recibir` no aprende nada nuevo y #14 no se toca. La repetición es chica y el protocolo del refresh es estable.

### Dos formas para los scopes de la autorización (revisión 2; **diferida** en la 3)

| | 1 · `autorizar({ conAvisos })` | 2 · `autorizar({ scopes })` (elegida) |
|---|---|---|
| Quién decide qué scopes | `oauth.ts` traduce el booleano a una lista | `autorizar-gmail.ts` pasa la lista; `oauth.ts` solo la pide y la verifica |
| Dueño de la verificación | `oauth.ts`, con una lista propia aparte de la pedida | `oauth.ts`, con **el mismo valor** que envió: lo pedido es lo que se comprueba, no pueden divergir |
| Qué sabe `oauth.ts` | qué es «avisos» | nada de avisos |

Se elige 2. Por defecto `scopes = [SCOPE]` y todo #14 queda igual.

### Dos formas para la conexión real (revisión 3)

Sin cliente real en esta PR, `recibir` tiene que saber de dónde saca el suscriptor y el cliente de watch, y qué hacer si no hay ninguno.

| | A · una fábrica `crearAvisos(config, cred, señal) => ConexionAvisos`, cuyo default lanza `AvisosNoConectados` (elegida) | B · dos dependencias opcionales `crearSuscriptor` y `crearWatch`, `null` por defecto |
|---|---|---|
| Forma | `ConexionAvisos = { suscriptor: Suscriptor; watch: ClienteWatch }` | dos fábricas que `recibir` debe tener ambas o ninguna |
| Dueño de «hay conexión o no» | uno: la fábrica; si falta, lanza | dos: `recibir` compara las dos contra `null` |
| Estados inválidos | ninguno (o hay conexión completa o la fábrica lanza) | uno solo de los dos presente: hay que definir qué pasa |
| Qué sabe `recibir` | «pedí la conexión antes de abrir la base» | además, que existen dos piezas y cuándo falta alguna |
| Cuando llegue el cliente real | se cambia el default de una fábrica | se cambian dos defaults y la comprobación |

Se elige A. Como la fábrica se invoca **antes** de `abrirStore` (construir un cliente no hace red ni toca la base), el default que lanza cumple solo el requisito «sale con 1 sin abrir la base» y `recibir` no necesita ninguna rama especial para la ausencia de conexión. `crearCliente` vuelve a su tipo de #14 (`ClienteGmail`): `cuenta()`/`watch()` ya no son parte del cliente HTTP.

### Flujo del ciclo

```mermaid
flowchart TD
  I[arranque] --> W[watch + cuenta propia]
  W --> S0[sincronizar inicial]
  S0 --> L{señal abortada?}
  L -- sí --> F[volver]
  L -- no --> R{toca renovar watch?}
  R -- sí --> W2[watch; ok: +24 h / error: en intervalo]
  R -- no --> P
  W2 --> P[pull max 100, tope min(resto del respaldo, 30 s)]
  P --> D{avisos propios?}
  D -- sí --> S[sincronizar]
  D -- no --> T{respaldo vencido?}
  T -- sí --> S
  T -- no --> Z[pausa 1 s si vacío]
  S -- true --> A[ack de lo recibido antes de empezar, propios e ignorados]
  S -- false --> Z2[sin ack; pausa 10 s]
  A --> L
  Z --> L
  Z2 --> L
```

Los avisos que llegan *durante* `sincronizar()` no se ven: están en la suscripción hasta el próximo `pull`. Por eso no hace falta distinguir «llegó antes/después del inicio de la sync»: solo se confirman los que ya estaban en la mano al empezar. Un aviso publicado antes de empezar la sync tiene `historyId` ≤ al que ve `history.list`, así que esa tanda lo cubre.

### Módulos

- `src/fuentes/gmail-avisos.ts` (hecho; **delta rev. 3**): tipos de arriba, `ConexionAvisos`, `ErrorPubSub` (movida desde `pubsub-http.ts`, sin `credencial_invalida` ni `scope_faltante`), `AvisosNoConectados`, `leerConfigAvisos(env)`, `decodificarAviso(data)`, `correrContinuo`.
- `src/recibir.ts` (hecho; **delta rev. 3**): `crearCliente` vuelve a `ClienteGmail`; `crearAvisos(config, cred, señal)` con default que lanza `AvisosNoConectados`; se invoca antes de `abrirStore`; `mensajeDeError` suma `AvisosNoConectados` y toma `ErrorPubSub` de `gmail-avisos.ts`.
- **Se retiran** (vuelven a `main` o se borran): `src/fuentes/pubsub-http.ts`, `cuenta()`/`watch()` de `src/fuentes/gmail-http.ts`, `src/fuentes/oauth.ts` y `src/autorizar-gmail.ts` (`--con-avisos`), con sus tests. `src/fuentes/credenciales.ts` ya es idéntico a `main`.

### Variables de entorno (todas o ninguna)

| Variable | Qué es |
|---|---|
| `GMAIL_PUBSUB_PROYECTO` | id del proyecto de Google Cloud |
| `GMAIL_PUBSUB_TOPIC` | nombre corto del topic (no `projects/…`) |
| `GMAIL_PUBSUB_SUSCRIPCION` | nombre corto de la suscripción pull |

Las credenciales con las que se hablará con Pub/Sub **no están definidas en esta PR** (diferido): `recibir` solo le pasa a `crearAvisos` las `Credenciales` de Gmail que ya leyó con `leerCredenciales`, para que la conexión real, cuando exista, decida qué hacer con ellas.

Si hay alguna y faltan otras, `recibir` sale con 1 nombrando las variables que faltan (nunca valores), antes de abrir la base. Con `--una-vez` no se leen.

## Decisiones tomadas

1. **REST con `fetch`, sin SDK** *(revisión 3: sin código en esta PR; queda como regla para la conexión real)* (se deduce). El ticket y la convención del repo piden no sumar dependencias; un test (CA-G33) fija `dependencies == ['postal-mime']` y prohíbe importar `googleapis`/`google-auth-library`. `@google-cloud/pubsub` trae 18 dependencias directas. El pull unario, `acknowledge` y el token por refresh son pocos pedidos documentados. El test de CA-G33 se amplía para prohibir también `@google-cloud/*`.
2. **[Diferida en la revisión 3: no se implementa en esta PR; la decisión «OAuth o cuenta de servicio» se reevalúa al conectar con Google]** **Credenciales de Pub/Sub: el mismo refresh token OAuth de `legales@`, con el scope `pubsub` sumado** (decisión del dueño, posterior a la implementación; **reemplaza** la versión anterior «cuenta de servicio con JWT RS256 y `GMAIL_PUBSUB_CREDENCIALES`»). Lo que había llevado a descartar esta opción se reevalúa así: (a) mínimo privilegio: el scope solo habilita llamar a la API; el permiso real lo da IAM, y a `legales@` se le da únicamente `roles/pubsub.subscriber` **sobre la suscripción** (README, decisión 26). Además el access token de Pub/Sub se pide acotado (`scope=…/pubsub`) y vive aparte del de Gmail (decisiones 22 y 23); (b) lo que se temía reescribir en #14 es mínimo: `autorizar` recibe la lista de scopes (por defecto solo `gmail.readonly`) y la verificación pasa de «un solo scope» a «exactamente el conjunto pedido» (decisión 21); (c) una sola credencial que rotar y ningún archivo secreto nuevo. Costo aceptado: el refresh token de `legales@` (un buzón compartido) pasa a poder actuar sobre Pub/Sub dentro de lo que IAM le permita, y hay que reautorizar una vez con `--con-avisos`. `users.watch` sigue usando el token de Gmail. **Prototipo** (descartable, fuera del repo): la comparación por conjunto da el resultado esperado en 9 casos (mismo conjunto en otro orden y con repetidos: acepta; falta uno, sobra uno, solo uno de dos, vacío o ausente: rechaza) y el cuerpo del refresh con `scope` se arma con `URLSearchParams`. Lo que depende de Google (si respeta `scope` en un refresh) no se puede probar sin proyecto real: el diseño tolera las dos conductas (decisión 23) y queda como riesgo de despliegue (decisión 20).
3. **Modelo secuencial: pull → sincronizar → ack** (se prueba con un modelo). Prototipo del ciclo con suscriptor falso: ráfaga de 3 avisos = 1 sync y `ack a1,a2,a3` después de ella; 2 avisos publicados *durante* la sync no se confirman con ella: se atienden en una segunda sync y `ack a4,a5`; máximo de syncs simultáneas = 1; con la sync fallando el aviso queda sin ack. Resuelve a la vez: una sync a la vez (no se necesita candado, porque `sincronizar` no es seguro en concurrencia), agrupación de ráfagas, y avisos que llegan durante una sync.
4. **«Ack solo después de guardar la tanda» = ack después de que `sincronizar()` resuelve** (se deduce de `gmail.ts`: mensajes y cursor se guardan en un único `procesarNuevos` dentro de `sincronizar`; si algo lanza, el cursor no se mueve). `sincronizar` no cambia su contrato con el store; el ciclo solo sabe si la función volvió bien.
5. **El `historyId` del aviso no decide nada** (se deduce): sirve solo para el log (el máximo del lote). Avisos repetidos, reentregados o fuera de orden disparan, como mucho, una sincronización que no encuentra nada nuevo; la deduplicación por id de mensaje ya existe en #14.
6. **Falla de la sincronización**: transitoria (`ErrorGmail.transitorio`, ya informada por `recibir`) → devuelve `false`, sin ack, pausa 10 s y sigue; Pub/Sub reentrega al vencer el plazo y el respaldo también reintenta. No transitoria (incluye error al guardar) → lanza, sale con 1, sin ack (igual que hoy). Corte por señal → vuelve sin ack (si la tanda se guardó, la reentrega es inocua).
7. **Sin `modifyAckDeadline`** (se deduce): si la sync tarda más que el plazo de la suscripción, el aviso se reentrega y causa una sincronización extra inocua. El README recomienda `--ack-deadline=60`.
8. **Sin ventana de agrupación extra** (se deduce): la propia sincronización es la ventana. Cada ráfaga se agrupa porque lo que llega durante una sync se junta en el `pull` siguiente (hasta 100 mensajes por pull). Agregar una espera fija solo sumaría latencia.
9. **Avisos ignorables** (se deduce del límite de Pub/Sub, at-least-once y topic compartido): un aviso de otra `emailAddress` (comparación sin distinguir mayúsculas contra `users.getProfile` leído al arrancar) o ilegible (no es base64/JSON, falta `historyId` numérico) no sincroniza y se confirma junto con el resto (si solo hay ignorables y no toca respaldo, se confirman de inmediato). Si no se confirmaran, se reentregarían para siempre. Se informa solo la cantidad y el código (`otra_cuenta`, `ilegible`).
10. **Respaldo en el mismo ciclo, con tope al `pull`** (se deduce): `proximoRespaldo = fin de la última sincronización + --intervalo`, sea cual sea su origen. El `pull` se limita a `min(resto del respaldo, 30 s)` (mínimo 1 s) con `AbortSignal.timeout`; si el tope vence, es un pull vacío. Se evita así un segundo temporizador concurrente. Si Pub/Sub anda mal, el respaldo igual corre en cada vuelta. La documentación de Pub/Sub no precisa cuánto espera un `pull` sin `returnImmediately` (deprecado) y no hay forma de probarlo sin proyecto real: el diseño tolera las dos conductas (espera larga → tope del cliente; devuelve vacío al instante → pausa de 1 s).
11. **Convivencia con `--una-vez` y `--intervalo`** (se deduce del ticket): `--una-vez` ignora los avisos y el watch (y las variables no se exigen). En modo continuo `--intervalo` pasa a ser el intervalo del respaldo (mismo rango 10–3600 y mismo valor por defecto, 60; no se cambia el contrato). Sin variables `GMAIL_PUBSUB_*`, el bucle de siempre queda intacto.
12. **Watch** *(revisión 3: la política de renovación y de errores es del ciclo y sigue; la llamada real con `labelIds` y `labelFilterBehavior` es diferida)*: `labelIds: ['INBOX']` con `labelFilterBehavior: 'include'` (se deduce: `sincronizar` solo lee Recibidos, así que los demás avisos serían sincronizaciones inútiles; si Gmail no avisara algún caso, el respaldo lo cubre). Se llama al arrancar y cuando pasaron 24 h desde la última llamada exitosa (constante, no configurable: el ticket pide «al menos una vez por día»). Si falla una renovación, se reintenta en `--intervalo`. Un fallo no transitorio **al arrancar** (topic inexistente, sin permiso de publicación) corta con 1: es un error de configuración. Un fallo transitorio al arrancar no corta: reintenta en `--intervalo`. Una renovación posterior con error no transitorio se informa y se reintenta cada `--intervalo`, sin cortar (el respaldo sigue vigente).
13. **Expiración del watch: en memoria y en el log** (se deduce): «Guarda la expiración y la informa» sin estado propio del Intake. Como se renueva siempre al arrancar y cada 24 h, persistirla no aporta nada y tocaría la base. Línea: `watch: vigente hasta 2026-12-13T10:00:00.000Z`.
14. **Reloj y esperas inyectables** (se deduce del patrón de `recibir.test.ts`): `ahora()` y `esperar()` en las dependencias; los tests mueven un reloj a mano y no duermen.
15. **Errores de Pub/Sub** *(revisión 3: en esta PR queda solo la clase `ErrorPubSub` en `gmail-avisos.ts`, con los códigos `red`, `cuota_o_servidor`, `no_autorizado`, `permiso`, `no_existe` y `http`; el mapeo desde HTTP, `credencial_invalida` y `scope_faltante` son del cliente real, diferido)* (se deduce de `ErrorGmail`): `ErrorPubSub` con códigos `red`, `cuota_o_servidor` (transitorios: red, tiempo, 429, 500, 502, 503, 504), `no_autorizado`, `credencial_invalida` (el endpoint de token rechaza el client id o el secret), `scope_faltante` (el refresh token no tiene el scope de Pub/Sub, decisión 23), `permiso` (403), `no_existe` (404), `http`. Mensaje `Pub/Sub: <codigo>` (+ ` (HTTP n)`; `scope_faltante` suma `: volvé a correr npm run autorizar-gmail con --con-avisos`, como `refresh_invalido` en Gmail), nunca cuerpo, URL, token ni nombres. Transitorios: se informa `<mensaje>; se reintenta en 10 s` y sigue (el `pull` no reintenta adentro: el ciclo es el reintento). Los demás cortan con 1. Falla del `ack`: se informa y se sigue (la reentrega es inocua), salvo error no transitorio.
16. **Logs** *(revisión 3: el caso de privacidad usa `BuzonFalso` para el watch y para el Gmail de la sincronización con `fetchDeBuzon`, y `SuscriptorFalso` con `ErrorPubSub('cuota_o_servidor', 500)`; ya no hay cliente HTTP de Pub/Sub ni cuerpo de error que no copiar)* (se deduce de CA-G28 y del perfil de riesgo): líneas de `salida`: `avisos: N recibidos (historyId máx H)`, `avisos: N ignorados (código)`, `watch: vigente hasta <ISO>`, más las líneas de informe de #14 con su regla actual (solo si hubo entradas). Todo lo demás (direcciones, `messageId`, `ackId`, nombres de recursos, tokens, el client secret) no se imprime. El caso nuevo de `test/privacidad.test.ts` corre `recibir` continuo con el cliente de Gmail y el de Pub/Sub reales sobre `fetch` falsos, con una dirección y un cuerpo de error sensibles, y comprueba la salida y los errores; la lista fija de CA-G31 suma `gmail-avisos.test.ts`, `pubsub-http.test.ts` y `suscriptor-falso.ts`. CA-G30 ya revisa `src/fuentes/*.ts` (sin `console.`) y los prefijos de secretos. Ya no hay claves privadas en el flujo (decisión 24); se conserva el chequeo estático de que ningún archivo de `src/` o `test/` contiene un PEM.
17. **Suscriptor falso** *(revisión 3: se van `fetchDePubSub`, `PedidoPubSub`, `CRED_PRUEBA` y toda la parte del endpoint de token; ver decisión 31 para `BuzonFalso`/`fetchDeBuzon`)* (se deduce del patrón `BuzonFalso`): `test/suscriptor-falso.ts` con una cola, `publicar(aviso)`, `pull` que entrega hasta `max` y los deja «en vuelo», `ack` que los borra, y un gancho `durantePull`/`durantePausa` para publicar a mitad. `BuzonFalso` suma `cuenta()` y `watch()` (registran llamadas y devuelven una expiración fija). Los mensajes que devuelve el buzón falso salen de `fixtures/bandeja-demo/correo/` (`demo()`), con direcciones `@empresa.test`. `fetchDePubSub` responde el endpoint de token con `{ access_token, expires_in, scope: <pubsub>, token_type }` y anota el cuerpo del formulario, para que los tests comprueben `grant_type`, `scope` y las credenciales enviadas.
18. **Config**: nombres validados con una expresión cerrada (`[A-Za-z0-9._~+%-]{1,255}`) y con `encodeURIComponent` al armar la URL; los mensajes de configuración nombran la variable, nunca el valor.
19. **README** *(revisión 3: se reescribe con el estado real, ver decisión 32)*: sección nueva dentro de «Recepción desde Gmail» (habilitar la API de Pub/Sub en el proyecto del cliente OAuth; crear topic y suscripción; permiso de publicación a `gmail-api-push@system.gserviceaccount.com` con `roles/pubsub.publisher`; dar a `legales@` `roles/pubsub.subscriber` solo sobre la suscripción; reautorizar con `npm run autorizar-gmail -- --cuenta … --credenciales … --con-avisos`; variables; cómo correrlo; retención y `--expiration-period never`; errores nuevos, incluido `scope_faltante`). Se corrige la línea que dice que solo habla con Gmail/OAuth (con avisos también con `pubsub.googleapis.com`, sin enviar contenido), se aclara que no hay cuenta de servicio y que sigue sin usarse delegación de dominio (la cadena la fija CA-G32), se marca #15 como hecho y se amplía el test de docs.
20. **[Diferida en la revisión 3: no hay conexión real que validar]** **Riesgos a validar en el despliegue** (no bloquean el diseño ni se pueden cerrar sin proyecto real): el rol exacto de Gmail sobre el topic (`roles/pubsub.publisher`, inferido); la espera real de un `pull` sin `returnImmediately`; que `labelIds: INBOX` cubra los movimientos por filtros (si no, lo cubre el respaldo); **(revisión 2)** (i) que Google acepte `scope` acotado en el refresh (si lo ignora, el token trae todos los otorgados y el cliente lo tolera; si rechazara con `invalid_scope` aun estando otorgado, se vería como `scope_faltante` incluso tras reautorizar y habría que revisar el diseño); (ii) que la reautorización devuelva un refresh token: `autorizar-gmail` no manda `prompt=consent`, y con el scope nuevo Google debería mostrar el consentimiento, pero si saliera `sin_refresh_token` el README indica revocar el acceso de la app en la cuenta de `legales@` y repetir; (iii) que el scope `pubsub` esté permitido para la app interna y que el control de sesión de Google Cloud de la organización no caduque el refresh token (si lo hiciera, habría que reautorizar cada tanto); (iv) que el topic, la suscripción y la API de Pub/Sub habilitada estén en el proyecto del cliente OAuth (decisión 26).
21. **[Diferida en la revisión 3]** **Scopes de `autorizar-gmail` y verificación por conjunto** (se deduce; el prototipo comprobó la comparación). Sin opción, pide solo `gmail.readonly` (`SCOPE`, sin cambios: los tests CA-G* de #14 siguen verdes). Con `--con-avisos`, pide `SCOPES_AVISOS = [SCOPE, SCOPE_PUBSUB]`. `autorizar(o)` recibe `scopes?: readonly string[]` (por defecto `[SCOPE]`), los manda en la URL separados por espacio y exige que el conjunto otorgado sea **igual** al pedido, sin importar orden ni repetidos: falta uno (en la pantalla de consentimiento se puede desmarcar un permiso) o sobra uno → `scope_distinto` y no se guarda nada. El cambio en `oauth.ts` es la línea de comparación. El archivo de credenciales no cambia (mismos tres campos). `USO` pasa a `Uso: npm run autorizar-gmail -- --cuenta <email> [--credenciales <ruta>] [--con-avisos]`; los tests de #14 comparan contra el `USO` importado, así que no se editan. El mensaje de éxito no cambia.
22. **[Diferida en la revisión 3]** **Token de Pub/Sub** (se deduce; forma A de «Dos formas para el token»): `POST https://oauth2.googleapis.com/token` con formulario `client_id`, `client_secret`, `refresh_token`, `grant_type=refresh_token`, `scope=https://www.googleapis.com/auth/pubsub`. Es propio del cliente de Pub/Sub (closure, solo en memoria, se reusa hasta 60 s antes de vencer, un 401 de la API lo renueva una vez) y distinto del de Gmail, que se sigue pidiendo sin `scope`. La constante del scope vive en `pubsub-http.ts` y también en `oauth.ts` (`SCOPE_PUBSUB`): `pubsub-http.ts` no importa `oauth.ts`, porque este arrastra el servidor de loopback (`node:http`) y CA-P16 prohíbe servidores en el camino de `recibir`. Los dos valores se fijan con tests contra el literal.
23. **[Diferida en la revisión 3]** **Refresh token sin scope `pubsub`** (se deduce; la parte que depende de Google queda como riesgo). Google responde 400 con `error: invalid_scope` (o `invalid_grant`) al pedir un scope que el refresh token no tiene. Se mapea a `ErrorPubSub('scope_faltante', estado)`, no transitorio, mensaje `Pub/Sub: scope_faltante (HTTP 400): volvé a correr npm run autorizar-gmail con --con-avisos`. Del cuerpo de error solo se lee el campo `error` para decidir; nunca se copia. `invalid_grant` también cubre un refresh token revocado a mitad de la corrida: reautorizar sirve igual, y uno revocado antes de arrancar ya falló antes con `Gmail: refresh_invalido`, porque `watch` va primero. Otros 400/401 (por ejemplo `invalid_client`) siguen siendo `credencial_invalida`. Tolera las dos conductas posibles de Google ante `scope` en un refresh: si lo respeta, el token trae solo `pubsub`; si lo ignora, trae todos los otorgados. En los dos casos, si la respuesta trae `scope` y no incluye `pubsub`, es `scope_faltante` (con `estado` nulo) sin esperar a un 403 confuso de la API. No hay fail-fast al arrancar: el error aparece en el primer `pull`, después del watch y de la sincronización inicial (que guarda lo que llegó) y sale con 1 sin confirmar nada.
24. **Se retira todo lo de la cuenta de servicio** *(hecho: `credenciales.ts` es idéntico a `main`; sigue valiendo)* (se deduce de la decisión 2). Se eliminan el JWT RS256 y `createSign`, `CuentaDeServicio`, `leerCuentaDeServicio`, `GMAIL_PUBSUB_CREDENCIALES` y `test/cuenta-de-servicio.ts`, y el test `CA-P15` de `credenciales.test.ts`. `credenciales.ts` vuelve a la versión de #14 (el refactor `leerJson` y sus textos con «rótulo» existían solo para la cuenta de servicio). Del helper no se reutiliza nada: `cuentaDePrueba`, `generateKeyPairSync` y la escritura 0600 de un JSON eran de la clave. Los tests que necesiten un archivo de credenciales de Gmail lo escriben en línea (`{ clientId, clientSecret, refreshToken }` con modo `0600` en un `mkdtemp`).
25. **Tres variables y credenciales de Gmail** *(revisión 3: las tres variables siguen; `crearSuscriptor(config, cred, deps)` pasa a ser `crearAvisos(config, cred, señal)`, ver decisión 28)* (se deduce de la decisión 2): `VARIABLES_AVISOS` y `ConfigAvisos` pierden `credenciales`; el mensaje es `Faltan variables de los avisos de Gmail (…): definí las tres o ninguna.`; `crearSuscriptor(config, cred, deps)` recibe las `Credenciales` que `recibir` ya leyó antes de abrir la base, así que no hay un paso nuevo de lectura ni errores de archivo propios. Orden de errores: base, credenciales de Gmail, configuración de avisos, apertura de la base.
26. **[Diferida en la revisión 3: la identidad que lee la suscripción depende de la decisión de credenciales]** **Permisos en Google Cloud** (se deduce de cómo se autoriza una llamada con credenciales de usuario; no verificable sin proyecto real). La identidad que llama a Pub/Sub es `legales@`: necesita `roles/pubsub.subscriber` **solo sobre la suscripción** (`--member=user:legales@<dominio>`; ningún rol de proyecto). La API de Pub/Sub tiene que estar habilitada en el proyecto del cliente OAuth, porque es el proyecto al que se atribuye la llamada. Se recomienda que topic y suscripción estén en ese mismo proyecto (el README original habla de un único «proyecto de Google Cloud del Workspace»). La delegación de dominio sigue sin usarse.
27. **Con las tres `GMAIL_PUBSUB_*` y sin conexión real, `recibir` sale con 1** (decisión del dueño, revisión 3). Ignorar las variables en silencio dejaría a quien las definió creyendo que tiene avisos; fallar de forma cerrada lo dice. Mensaje: `Los avisos de Pub/Sub todavía no están conectados a Google: quitá las variables GMAIL_PUBSUB_* o usá --una-vez.` (cadena fija, sin valores). Orden de errores: base, credenciales de Gmail, configuración de avisos (incompleta o inválida), conexión no disponible, apertura de la base. Sin ninguna variable o con `--una-vez`, nada cambia. **Evidencia:** la forma de `recibir` de #14 ya lee ruta y credenciales antes de abrir la base (CA-G22); la comprobación entra en esa misma cadena.
28. **La conexión real es una sola dependencia: `crearAvisos`** (se deduce; forma A de «Dos formas para la conexión real»). `DependenciasRecibir.crearAvisos: (config: ConfigAvisos, cred: Credenciales, señal: AbortSignal) => ConexionAvisos`. El default lanza `AvisosNoConectados`; los tests inyectan `{ suscriptor: SuscriptorFalso, watch: BuzonFalso }`. Se invoca justo después de leer la configuración y antes de `abrirStore`. Reemplaza a `crearSuscriptor` (rev. 2); `crearCliente` vuelve a devolver `ClienteGmail` porque `gmail-http.ts` vuelve a `main`. El cliente de sincronización y el de watch son objetos distintos: el estado de cada uno tiene un solo dueño y la sincronización no sabe nada de avisos.
29. **`ErrorPubSub` vive en `gmail-avisos.ts`** (se deduce). El ciclo ya decide por la propiedad `transitorio`, y `recibir` necesita mostrar el mensaje cerrado de un error de Pub/Sub no transitorio; sin la clase, un `permiso` se vería como `Error inesperado: Error`. Es el contrato de lo que un `Suscriptor` lanza (la interfaz ya lo nombra), no código de red. Códigos: `red` y `cuota_o_servidor` (transitorios), `no_autorizado`, `permiso`, `no_existe`, `http`. Mensaje `Pub/Sub: <código>` más ` (HTTP <n>)` si hay estado; nunca otra cosa. Cuando exista el cliente real podrá sumar códigos sin romper nada.
30. **Los tests de CA-P11 (error de Pub/Sub sale con 1) y CA-P20 (privacidad) se rehacen sobre los dobles** (se deduce). Antes pasaban por el cliente HTTP real sobre `fetch` falso; ahora el `SuscriptorFalso` lanza `ErrorPubSub('permiso', 403)` y `ErrorPubSub('cuota_o_servidor', 500)`. Se pierde la comprobación de que el cuerpo de una respuesta de error no se copia: pertenece al cliente real y vuelve con él. Se conserva la de que el ciclo, ante un error ajeno (sin `transitorio`), muestra solo nombre y código (CA-P3, unit).
31. **`BuzonFalso` conserva `cuenta()` y `watch()` y `fetchDeBuzon` pierde el endpoint `POST …/watch`** (se deduce; minimiza el diff contra `main`). Nada en `src/` hace ese pedido ahora, así que el endpoint sería código de prueba sin quien lo use; se revierten también el cambio de `/profile` (`b.cuentaPropia`) y la salida de `b.llamadas`. `BuzonFalso` queda con `cuentaPropia`, `expiracion`, `watches`, `cuentas`, `falloWatch`, `cuenta()` y `watch()` (aditivos, sin tocar `llamadas`).
32. **README honesto** (decisión del dueño, revisión 3): dice que el ciclo está implementado y probado con simulación y que la conexión real está **pendiente**; conserva como «cuando se conecte» solo lo que no depende de código real: crear topic y suscripción, permiso de publicación de `gmail-api-push@system.gserviceaccount.com`, un rol de suscriptor sobre la suscripción para la identidad que lea (cuál es, pendiente), las tres variables, el comportamiento del ciclo y su salida. Quita `--con-avisos`, el scope `pubsub`, `scope_faltante`, `sin_refresh_token` y la línea de «Qué hace» que decía que habla con `pubsub.googleapis.com`. «Pendiente» deja de decir «hecho» para #15. Las cadenas de CA-G32 y CA-S19 se conservan.

## Design Questions

Ninguna abierta para esta PR. La decisión de alcance (dejar solo lo simulado, comportamiento por defecto sin conexión) la tomó el dueño (decisiones 27 y 32). Quedan **pendientes para la PR que conecte con Google** (no son preguntas de esta): cuenta de servicio u OAuth (decisión 2), identidad y permisos de la suscripción (26) y los riesgos de despliegue (20).

## Resolved Design Questions

- Credenciales de Pub/Sub: OAuth con el refresh token de `legales@` (scope `pubsub` sumado), no cuenta de servicio. Respondió el dueño del repo después de la implementación (revisión 2). **Diferida en la revisión 3**, junto con todo lo que habla con Google.
- Alcance de la PR: dejar solo el ciclo probado con simulación; sin implementación real, `recibir` con las tres variables sale con 1 y un mensaje cerrado. Respondió el dueño (revisión 3).

## Patterns to follow

**Dependencias inyectables con `Partial` y mensajes cerrados** (`recibir.ts`):

```ts
// actual
crearCliente: (cred: Credenciales, señal: AbortSignal) => ClienteGmail;
// propuesto
crearCliente: (cred: Credenciales, señal: AbortSignal) => ClienteGmail;          // sin cambios respecto de #14
crearAvisos: (config: ConfigAvisos, cred: Credenciales, señal: AbortSignal) => ConexionAvisos;   // default: lanza AvisosNoConectados
ahora: () => number;
```

**Una sola tanda por sincronización; el ack va detrás** (`gmail.ts` ya lo garantiza; el ciclo no lo toca):

```ts
const guardada = await c.sincronizar();     // lanza o devuelve false si no se guardó
if (guardada && !c.señal.aborted) await confirmar(enLaMano);
```

**Errores con códigos y sin cuerpo** (`ErrorGmail` de `gmail-http.ts`; `ErrorPubSub` en `gmail-avisos.ts`):

```ts
class ErrorPubSub extends Error {
  constructor(codigo: CodigoErrorPubSub, estado: number | null) {
    super(`Pub/Sub: ${codigo}` + (estado === null ? '' : ` (HTTP ${estado})`));
  }
}
```

**Token de Pub/Sub en memoria** (decisión 22, **diferida**).

**Tests**: `recibir` en proceso con `esperar` espía y reloj a mano (`recibir.test.ts`), y el caso de privacidad de CA-G28 como modelo para CA-P20 (con `BuzonFalso` y `SuscriptorFalso` para el watch y los avisos).
