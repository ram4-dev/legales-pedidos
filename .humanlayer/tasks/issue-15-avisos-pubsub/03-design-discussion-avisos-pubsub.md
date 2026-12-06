---
task: issue-15-avisos-pubsub
type: design-discussion
repo: legales-pedidos
branch: agent/issue-15-intake-avisos-de-gmail-por-pubsub-pull-y-8ghh
sha: f510a67
revision: 4
---

# Design discussion · avisos de Gmail por Pub/Sub pull y renovación del watch (#15)

## Summary of change request

`npm run recibir` en modo continuo se suscribe por **Pub/Sub pull** (conexión saliente, sin endpoint público) a los avisos de Gmail del buzón `legales@`. Cada aviso (`{emailAddress, historyId}`) dispara la sincronización por historial de #14. El proceso mantiene vigente el `watch` (`users.watch` al arrancar y al menos una vez por día) y conserva la sincronización periódica de respaldo con intervalo configurable, porque los avisos pueden demorarse o perderse.

Reglas del ticket: `ack` solo después de guardar la tanda; ráfagas agrupadas en una sola sincronización y nunca más de una a la vez; configuración por variables de entorno fuera del repo; logs solo con `historyId`, cantidades y códigos, cubiertos por `test/privacidad.test.ts`; tests sin red con un suscriptor falso; README con la puesta en marcha en Google Cloud.

## Historial de revisiones

- **Revisión 2 (OAuth).** Pub/Sub se leería con el refresh token de `legales@` y no con una cuenta de servicio (reemplaza la decisión 2).
- **Revisión 3 (recorte a lo simulado).** Se saca todo lo que habla con Google (cliente REST de Pub/Sub, `users.watch` real, `--con-avisos`). Queda el ciclo con dobles, más el cableado en `recibir` (variables `GMAIL_PUBSUB_*`, `crearAvisos`, falla cerrada).
- **Revisión 4 (esta; sin ninguna conexión).** El dueño decidió: **«no dejemos nada de esa conexión»**. Se saca también el cableado: `src/recibir.ts` y `test/recibir.test.ts` vuelven a ser idénticos a `main`, no hay variables de entorno de Pub/Sub ni configuración, no hay `crearAvisos`, ni falla cerrada, ni sección de README con variables y `gcloud`. Queda **solo el ciclo** de `src/fuentes/gmail-avisos.ts` (`correrContinuo`, `Suscriptor`, `ClienteWatch`, `decodificarAviso`, `ErrorPubSub`, constantes), probado con `SuscriptorFalso` y `BuzonFalso`, y los tests que antes pasaban por `recibir` se reubican en un test de integración que llama a `correrContinuo` directo con la base real. **El issue #15 no se cierra** (`Refs #15`). Decisiones 33 a 38; las 11, 18, 19, 25, 27, 28, 30 y 32 quedan **retiradas**.

El código retirado sigue en el historial: el cliente real y OAuth en el árbol de `87e9194`; el cableado en `recibir` y su README en el árbol de `f510a67`.

## Alcance de esta PR (revisión 4)

| Pieza | En esta PR | Fuera de esta PR (pendiente) |
|---|---|---|
| `fuentes/gmail-avisos.ts`: `correrContinuo`, `Suscriptor`, `ClienteWatch`, `Continuo`, `decodificarAviso`, `topeDePull`, `ErrorPubSub`, constantes | sí | |
| Dobles de prueba: `SuscriptorFalso`, `relojFalso`, `BuzonFalso` con `cuenta()`/`watch()` | sí | |
| Test de integración del ciclo con la base real y la sincronización de #14 (`gmail-avisos.e2e.test.ts`) | sí | |
| Privacidad de la salida del ciclo (`privacidad.test.ts`) | sí | |
| README: una nota en «Pendiente» (`[#15]` parcial) | sí | |
| Modo continuo en `recibir.ts`, `--intervalo` como respaldo, `ahora`, conexión inyectable | no: `recibir.ts` idéntico a `main` | sí |
| Variables `GMAIL_PUBSUB_*`, su validación y mensajes; falla cerrada | no | sí |
| Cliente REST de Pub/Sub, `users.getProfile`/`users.watch` reales, OAuth `--con-avisos` | no | sí (y vuelve a estar abierta «OAuth o cuenta de servicio») |
| README: topic, suscripción, permisos IAM, variables, salida, errores | no | sí |

## Current State

- `npm run recibir` en bucle sincroniza cada `--intervalo` segundos (10–3600, 60 por defecto): un pedido nuevo tarda hasta ese intervalo en verse. Esto **no cambia** en esta PR.
- Una vuelta guarda mensajes y cursor en una sola tanda atómica; repetirla es seguro. Dos sincronizaciones a la vez sobre la misma base **no** son seguras (el cursor se lee fuera de la transacción).
- Las credenciales de Gmail son un refresh token de `legales@` con un único scope (`gmail.readonly`).
- El README dice que el programa solo habla con `gmail.googleapis.com` y `oauth2.googleapis.com` y lista #15 como pendiente. Sigue siendo cierto.
- Un test fija que `package.json` no suma dependencias y que `src/` no importa los SDK de Google.
- **Estado del árbol al empezar esta revisión (HEAD `f510a67`, 297 tests):** `gmail-avisos.ts` tiene además la configuración (`leerConfigAvisos`, etc.), `AvisosNoConectados` y `ConexionAvisos`; `recibir.ts` tiene el cableado; hay `test/recibir-avisos.test.ts` (11 tests); el README tiene la subsección de avisos.

## Desired End State

- El código de esta PR **no cambia ningún comportamiento observable** del programa: `recibir.ts`, el README (salvo una línea de «Pendiente»), `package.json` y todo `src/` salvo `fuentes/gmail-avisos.ts` son los de `main`. Ningún comando nuevo, ninguna variable nueva.
- `gmail-avisos.ts` exporta un ciclo listo para que una PR posterior lo conecte: `correrContinuo(c)` con `c.suscriptor`, `c.watch`, `c.sincronizar()`, reloj y salidas inyectados. Con los dobles hace lo del ticket:
  1. llama a `watch` con el topic que le pasan y registra cuándo vence;
  2. hace una sincronización inicial;
  3. queda en un ciclo: pide avisos; si llegó alguno propio, sincroniza **una vez** y recién entonces los confirma; si pasó `intervaloMs` sin sincronizar, sincroniza igual (respaldo);
  4. renueva el `watch` cada 24 h.
- Ráfaga = una sincronización; lo que llega durante una sincronización se atiende en la vuelta siguiente; un aviso no confirmado se reentrega y re-sincroniza sin duplicar nada.
- Salida del ciclo: solo `historyId`, cantidades, vencimiento del watch y códigos de error.
- Con la base real y `sincronizar` de #14, los mails de la demo se guardan una vez, el `ack` va después de guardar, y los avisos repetidos o fuera de orden no duplican pedidos (test de integración).

## What we're not doing

- Todo lo marcado «Fuera de esta PR» en el alcance.
- Endpoint HTTP público, webhook push, StreamingPull, dependencias nuevas.
- `users.stop`, persistir la expiración del watch, tocar el cursor o las tablas, más de un proceso por base, usar el `historyId` del aviso para decidir qué leer, `modifyAckDeadline`.
- Crear el topic, la suscripción o los permisos desde el programa.
- Decidir credenciales de Pub/Sub (OAuth o cuenta de servicio): sigue abierta para la PR que conecte.

## Proposed End State Architecture

### Forma de los datos primero

```ts
// gmail-avisos.ts (sin red, sin store, sin entorno: todo inyectado)
interface MensajePubSub { ackId: string; data: string }          // data = base64 de {"emailAddress","historyId"}
interface Suscriptor {
  pull(max: number, señal: AbortSignal): Promise<MensajePubSub[]>; // [] = nada; lanza ErrorPubSub; con señal abortada lanza señal.reason
  ack(ackIds: readonly string[]): Promise<void>;
}
interface ClienteWatch {
  cuenta(): Promise<string>;                                      // users.getProfile.emailAddress
  watch(topic: string): Promise<{ expiracion: number }>;          // users.watch; expiración en epoch ms
}
interface Continuo {
  topic: string;                                                  // opaco: el ciclo solo se lo pasa a watch.watch
  intervaloMs: number;                                            // respaldo y reintento de watch
  suscriptor: Suscriptor; watch: ClienteWatch;
  sincronizar(): Promise<boolean>;                                // true = tanda guardada; false = falla transitoria ya informada (o corte); lanza = fatal
  ahora(): number; esperar(ms: number, señal: AbortSignal): Promise<void>;
  salida(t: string): void; error(t: string): void; señal: AbortSignal;
}
function correrContinuo(c: Continuo): Promise<void>               // vuelve al abortar la señal; lanza ante error fatal
```

Estado de `correrContinuo` (locales, no persistido): `proximaRenovacion`, `proximoRespaldo`, `cuentaPropia`. No hay otro estado nuevo: el cursor y las tablas son de #14/#13.

### Dos formas consideradas para el límite «quien llama» ↔ ciclo (sin cambios desde la revisión 1)

| | A · el módulo de avisos es dueño del ciclo y recibe `sincronizar()` (elegida) | B · el que llama conserva el bucle y consulta «siguiente disparo» |
|---|---|---|
| Interfaz | `correrContinuo({ …, sincronizar })` | `avisos.siguiente(): Promise<{motivo, confirmar()}>` |
| Dueño de «una sync a la vez» | uno: el ciclo (secuencial por construcción) | dos: el bucle de quien llama y la cola interna |
| Dueño del ack | el módulo; la sincronización devuelve solo `boolean` | quien llama debe acordarse de `confirmar()` después de guardar |
| Qué sabe quien llama | «llamame cuando haga falta; devolveme si guardaste» | el protocolo ack/confirmación y el orden |

Se elige A: un solo dueño del ritmo y del ack, y quien llame (la PR futura en `recibir`) solo sabe cómo sincronizar e informar. El ciclo secuencial elimina la concurrencia en vez de protegerla con un candado.

### Dos formas para el `topic` (revisión 4)

Sin configuración en esta PR, hay que decidir qué recibe el ciclo.

| | A · `Continuo.topic: string` opaco (elegida) | B · `ClienteWatch.watch()` sin argumento: el cliente ya trae su topic |
|---|---|---|
| Dueño del topic | quien arma el `Continuo` (la PR futura, desde su configuración) | el cliente de watch |
| Qué sabe el ciclo | nada del formato: lo pasa a `watch.watch` | nada del topic |
| Costo ahora | cero: el código del ciclo y los tests no cambian | cambia la interfaz, `BuzonFalso.watch` (`watches: string[]`) y 3 tests (CA-P1, CA-P2, el de renovación) |
| Costo después | quien conecte arma el string `projects/<p>/topics/<t>` | nada |

Se elige A por ser la solución más chica (decisión 34): el ciclo no interpreta el topic, así que no hay estado ni formato que dos módulos compartan. Si la PR de conexión prefiere B, es un cambio de una línea en el ciclo y en el doble.

### Tests: dónde vive cada verificación

```mermaid
flowchart LR
  U["gmail-avisos.test.ts (unit: ciclo con dobles)"] --> AV["fuentes/gmail-avisos.ts"]
  E["gmail-avisos.e2e.test.ts (integración)"] -->|"correrContinuo directo"| AV
  E --> V["vuelta-de-prueba.ts: sincronizar + informe"]
  V --> S["fuentes/gmail.ts · sincronizar()"] --> ST[("store.ts real, mkdtemp")]
  E --> F["SuscriptorFalso + BuzonFalso"]
  P["privacidad.test.ts · CA-P20"] -->|"correrContinuo directo"| AV
  P --> H["crearClienteGmail sobre fetchDeBuzon"] --> V
```

`vuelta-de-prueba.ts` es la copia de prueba del pegamento que más adelante tendrá `recibir` (sincronizar, imprimir el informe, `ErrorGmail` transitorio → `false`). Vive solo en `test/`.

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

Los avisos que llegan *durante* `sincronizar()` no se ven: están en la suscripción hasta el próximo `pull`. Solo se confirman los que ya estaban en la mano al empezar. Un aviso publicado antes de empezar la sync tiene `historyId` ≤ al que ve `history.list`, así que esa tanda lo cubre.

### Módulos

- `src/fuentes/gmail-avisos.ts` (delta rev. 4): se queda con `Aviso`, `CodigoErrorPubSub`, `ErrorPubSub`, `MensajePubSub`, `Suscriptor`, `ClienteWatch`, `Continuo`, `decodificarAviso`, `topeDePull`, `correrContinuo` y las constantes de tiempo. **Se van** `VARIABLES_AVISOS`, `ConfigAvisosInvalida`, `ConfigAvisos`, `leerConfigAvisos`, `topicCompleto`, `AvisosNoConectados` y `ConexionAvisos`.
- `src/recibir.ts`: idéntico a `main`.
- `test/vuelta-de-prueba.ts` (nuevo) y `test/gmail-avisos.e2e.test.ts` (nuevo).

## Decisiones tomadas

Estado entre corchetes: **vigente**, **diferida** (se retoma en la PR que conecte con Google) o **retirada** (ya no aplica en esta PR).

1. **[diferida] REST con `fetch`, sin SDK** (se deduce). El ticket y la convención del repo piden no sumar dependencias; un test (CA-G33, y CA-P22 para `@google-cloud/*`) fija `dependencies == ['postal-mime']` y prohíbe importar los SDK. CA-P22 sigue vigente.
2. **[diferida] Credenciales de Pub/Sub: OAuth con el refresh token de `legales@` (scope `pubsub` sumado) o cuenta de servicio.** La revisión 2 eligió OAuth; la 3 la difirió y la 4 no la toca: **vuelve a estar abierta** y es una decisión de seguridad y permisos del dueño. Se resuelve al diseñar la conexión.
3. **[vigente] Modelo secuencial: pull → sincronizar → ack** (se prueba con un modelo). Prototipo con suscriptor falso: ráfaga de 3 avisos = 1 sync y un ack de los 3 después; 2 avisos publicados *durante* la sync no se confirman con ella y se atienden en una segunda; máximo de syncs simultáneas = 1; con la sync fallando el aviso queda sin ack. Resuelve a la vez la concurrencia (no hace falta candado), la agrupación de ráfagas y los avisos que llegan durante una sync.
4. **[vigente] «Ack solo después de guardar la tanda» = ack después de que `sincronizar()` resuelve** (se deduce de `gmail.ts`: mensajes y cursor se guardan en un único `procesarNuevos`; si algo lanza, el cursor no se mueve). El ciclo solo sabe si la función volvió bien.
5. **[vigente] El `historyId` del aviso no decide nada** (se deduce): solo alimenta el log (máximo del lote). Avisos repetidos o fuera de orden disparan, como mucho, una sincronización que no encuentra nada nuevo; la deduplicación por id de mensaje es de #14.
6. **[vigente] Falla de la sincronización** (se deduce): `sincronizar()` devuelve `false` (transitoria, ya informada por quien llama) → sin ack, pausa 10 s y sigue; lanza (no transitoria, incluye error al guardar) → el ciclo rechaza con ese error, sin ack; señal abortada → vuelve sin ack (si la tanda se guardó, la reentrega es inocua).
7. **[vigente] Sin `modifyAckDeadline`** (se deduce): si la sync tarda más que el plazo de la suscripción, el aviso se reentrega y causa una sincronización extra inocua.
8. **[vigente] Sin ventana de agrupación extra** (se deduce): la propia sincronización es la ventana; lo que llega durante ella se junta en el `pull` siguiente (hasta 100). Una espera fija solo sumaría latencia.
9. **[vigente] Avisos ignorables** (se deduce del límite de Pub/Sub, at-least-once y topic compartido): un aviso de otra `emailAddress` (sin distinguir mayúsculas, contra `watch.cuenta()` leída al arrancar) o ilegible no sincroniza y se confirma junto con el resto; si no se confirmaran, se reentregarían para siempre. Se informa solo cantidad y código (`otra_cuenta`, `ilegible`).
10. **[vigente] Respaldo en el mismo ciclo, con tope al `pull`** (se deduce): `proximoRespaldo = fin de la última sincronización + intervaloMs`. El `pull` se limita a `min(resto del respaldo, 30 s)` (mínimo 1 s) con `AbortSignal.timeout`; si vence, es un pull vacío. Con Pub/Sub caído el respaldo corre igual en cada intervalo. La espera real de un `pull` sin `returnImmediately` no se puede probar sin proyecto real: el diseño tolera las dos conductas.
11. **[retirada en la rev. 4] Convivencia con `--una-vez` y `--intervalo`.** `recibir` no cambia: no hay modo continuo con avisos. El ciclo tiene su `intervaloMs` (el rango 10–3600 s sigue siendo asunto de `recibir` cuando lo conecte).
12. **[vigente, llamada real diferida] Watch** (se deduce): se llama al arrancar y cuando pasaron 24 h desde la última llamada exitosa (constante). Fallo al arrancar no transitorio (topic inexistente, sin permiso) corta; transitorio no corta y reintenta en `intervaloMs`. Renovación posterior con error: se informa y se reintenta cada `intervaloMs`, sin cortar. La llamada real con `labelIds: ['INBOX']` y `labelFilterBehavior: 'include'` es de la conexión.
13. **[vigente] Expiración del watch: en memoria y en el log** (se deduce): `watch: vigente hasta 2026-12-13T10:00:00.000Z`. Se renueva siempre al arrancar y cada 24 h; persistirla no aporta nada y tocaría la base.
14. **[vigente] Reloj y esperas inyectables** (se deduce del patrón de `recibir.test.ts`): `ahora()` y `esperar()` están en `Continuo`; los tests mueven un reloj a mano y no duermen.
15. **[vigente, solo la clase] Errores de Pub/Sub:** `ErrorPubSub` con códigos `red`, `cuota_o_servidor` (transitorios), `no_autorizado`, `permiso`, `no_existe`, `http`. Mensaje `Pub/Sub: <código>` (+ ` (HTTP n)`), nunca cuerpo, URL, token ni nombres. El mapeo desde HTTP, `credencial_invalida` y `scope_faltante` son de la conexión real (diferido). Falla transitoria del `pull`: se informa `<mensaje>; se reintenta en 10 s` y sigue; del `ack`: `<mensaje>; los avisos se reentregarán`; no transitoria: el ciclo rechaza con ese error.
16. **[vigente, adaptada] Logs** (se deduce de CA-G28): líneas de `salida`: `avisos: N recibidos (historyId máx H)`, `avisos: N ignorados (código)`, `watch: vigente hasta <ISO>`; todo lo demás (direcciones, `messageId`, `ackId`, nombres de recursos, tokens, secretos) no se imprime. De un error ajeno (sin `transitorio`) solo se muestra nombre y código. El caso de `test/privacidad.test.ts` (CA-P20) corre `correrContinuo` directo (decisión 36).
17. **[vigente] Suscriptor falso** (se deduce del patrón `BuzonFalso`): `test/suscriptor-falso.ts` con cola, `publicar`, `pull` que deja en vuelo, `ack`, `reentregar`, ganchos `antesDePull` y fallas inyectables, y `relojFalso`. `BuzonFalso` suma `cuenta()` y `watch()`. Los mails salen de `fixtures/bandeja-demo/correo/`. La constante `CONFIG_PRUEBA` se va con la configuración; queda `TOPIC_PRUEBA` (string opaco, decisión 34).
18. **[retirada] Configuración por variables** (`GMAIL_PUBSUB_*`, validación con `[A-Za-z0-9._~+%-]{1,255}`, mensajes «Faltan variables…»). No hay configuración en esta PR. Cuando se conecte, la validación del nombre de recurso (y `encodeURIComponent` en la URL) es parte de quien arme el topic y la URL.
19. **[retirada] README con la puesta en marcha** (reemplazada por la decisión 37).
20. **[diferida] Riesgos a validar en el despliegue** (no bloquean el diseño): el rol de Gmail sobre el topic (`roles/pubsub.publisher`, inferido); la espera real de un `pull`; que `labelIds: INBOX` cubra los movimientos por filtros (si no, el respaldo); y los de OAuth (scope acotado en refresh, refresh token al reautorizar, scope permitido para la app interna, proyecto del cliente OAuth).
21–23. **[diferidas]** Scopes de `autorizar-gmail` con verificación por conjunto, token propio de Pub/Sub, refresh token sin scope `pubsub` (`scope_faltante`). Dependen de la decisión 2.
24. **[vigente] Sin cuenta de servicio en el repo** (hecho: `credenciales.ts` es idéntico a `main`): no hay JWT, `createSign`, `CuentaDeServicio` ni claves PEM en `src/` ni `test/` (CA-P21 lo comprueba).
25. **[retirada] Tres variables y credenciales de Gmail** y orden de errores base → credenciales → configuración.
26. **[diferida] Permisos en Google Cloud** (identidad que lee la suscripción, `roles/pubsub.subscriber` solo sobre la suscripción).
27. **[retirada] Falla cerrada con las tres variables sin conexión** (`AvisosNoConectados`). Ya no hay variables que ignorar en silencio: `recibir` no sabe nada de avisos.
28. **[retirada] `crearAvisos` y `ConexionAvisos`.** Sin cableado no hay fábrica de conexión; la PR que conecte decidirá la forma (la comparación A/B de la revisión 3, una fábrica con un solo dueño de «hay conexión» contra dos dependencias opcionales, sigue siendo un buen punto de partida).
29. **[vigente] `ErrorPubSub` vive en `gmail-avisos.ts`** (se deduce): el ciclo decide por la propiedad `transitorio`, y la clase es el contrato de lo que un `Suscriptor` lanza (la interfaz la nombra). Es contrato, no código de red.
30. **[retirada] Tests de CA-P11 y CA-P20 sobre `recibir`** (reemplazada por las decisiones 35 y 36).
31. **[vigente] `BuzonFalso` conserva `cuenta()` y `watch()`; `fetchDeBuzon` no tiene `POST …/watch`** (se deduce; minimiza el diff contra `main`): `BuzonFalso` suma `cuentaPropia`, `expiracion`, `watches`, `cuentas`, `falloWatch`, `cuenta()` y `watch()` sin tocar `llamadas`.
32. **[retirada] README honesto con variables y `gcloud`** (reemplazada por la decisión 37).
33. **`recibir.ts` y `recibir.test.ts` idénticos a `main`; ninguna variable ni configuración de Pub/Sub** (decisión del dueño, revisión 4). Evidencia: el ciclo no necesita nada de eso para existir: `correrContinuo` recibe todo por `Continuo`. Se verifica con `git diff --exit-code main -- intake/src/recibir.ts intake/test/recibir.test.ts` y con que `grep -rn GMAIL_PUBSUB intake/src intake/README.md` no dé nada.
34. **`Continuo.topic` queda como `string` opaco** (se deduce; forma A de «Dos formas para el `topic`»). Se borran `ConfigAvisos`, `leerConfigAvisos`, `topicCompleto` y `VARIABLES_AVISOS`: ningún test del ciclo los necesita (los tests de watch usan `TOPIC_PRUEBA`). No hay nada que construir hasta que haya de dónde leerlo.
35. **Los tests que pasaban por `recibir` se reubican en `test/gmail-avisos.e2e.test.ts`** (se deduce de lo que cada uno verificaba, con un prototipo). El prototipo (descartable, fuera del repo) corrió `correrContinuo` directo con `abrirStore` real, `sincronizar` de #14, `BuzonFalso` como cliente y como watch, `SuscriptorFalso` y el reloj falso, con los 12 mails de la demo y un aviso: imprime `watch: vigente hasta 2026-12-13T10:00:00.000Z`, la sincronización inicial, `avisos: 1 recibidos (historyId máx 1012)` y la incremental (12 procesados), confirma `ack-de-prueba-1` después de guardar y deja el cursor en `1012`; el mismo resultado con `crearClienteGmail` sobre `fetchDeBuzon`. Qué pasa a integración (verifica el ciclo contra la base real): CA-P1/CA-P4 (guardar 12 y ack después), CA-P5 (fallo al guardar sin ack y reentrega; fallo transitorio), CA-P6 (repetidos y fuera de orden sin duplicar), CA-P10 (el respaldo guarda un mail del que nunca hubo aviso) y CA-P5/CA-P12 (aborto durante la sincronización: sin ack, la reentrega no duplica). Se resuelve con un helper de test, `test/vuelta-de-prueba.ts`, que es la copia mínima de la «vuelta» de `recibir` (sincronizar, imprimir `lineaInforme`, `ErrorGmail` transitorio → `false`), para no repetirla en dos tests. Qué **no** se reubica: CA-P3, CA-P11 y CA-P12 en versión `recibir` (código de salida 1, cierre de base, línea `Corte`) son de `recibir`; su parte del ciclo ya está cubierta por tests unitarios.
36. **CA-P20 (privacidad) llama a `correrContinuo` directo con `crearClienteGmail` sobre `fetchDeBuzon`** (se deduce; el prototipo de la decisión 35 lo comprobó). El cliente real de Gmail de #14 sincroniza con la base real y `BuzonFalso` hace de `ClienteWatch`: no hace falta el watch real porque `crearClienteGmail` ya no tiene `cuenta()`/`watch()`. Se pierde la comprobación de que el informe y el resumen de `recibir` no filtran (la cubre CA-G28 sobre `recibir` sin avisos); se conserva la de las líneas del ciclo y la del informe de la sincronización (`lineaInforme`).
37. **README: solo la línea `[#15]` de «Pendiente»** (decisión del dueño, revisión 4): «parcial: ciclo de avisos simulado en `src/fuentes/gmail-avisos.ts`, sin conexión a Google ni integración en `recibir`; sigue abierto». El resto del README es el de `main`; se conservan las cadenas de CA-G32 y CA-S19. El test CA-P23 se adapta a eso y comprueba que el README no promete variables ni comandos de una conexión que no existe.
38. **Qué CA quedan fuera de esta PR** (se deduce de las decisiones 33 a 37): CA-P13 (variables), CA-P14 (sin variables o con `--una-vez`, que se cumple trivialmente porque `recibir` no cambia), CA-P15, CA-P17, CA-P19, el mapeo de CA-P18 y CA-P25 (falla cerrada). Quedan en la spec funcional con la marca **FUERA DE ESTA PR** y sin renumerar.

## Design Questions

Ninguna abierta para esta PR. Quedan **pendientes para la PR que conecte con Google** (no son preguntas de esta): cuenta de servicio u OAuth (decisión 2, seguridad y permisos), identidad y permisos de la suscripción (26), validación en un proyecto real (20), y dónde se arma el topic (34).

**Riesgo que el dueño ya aceptó:** al no haber integración, el ciclo es código que producción no ejecuta hasta la PR de conexión; solo lo ejercen los tests. Por eso el issue sigue abierto y el README lo dice.

## Resolved Design Questions

- Credenciales de Pub/Sub: OAuth con el refresh token de `legales@` (revisión 2), **diferida** en la 3 y **reabierta** en la 4.
- Alcance: dejar solo el ciclo probado con simulación (revisión 3) y, además, ninguna conexión: ni cableado en `recibir`, ni variables, ni README de conexión (revisión 4). Respondió el dueño.

## Patterns to follow

**Dependencias inyectables y mensajes cerrados** (el ciclo no importa `process.env`, `fetch` ni `Date.now`).

**Una sola tanda por sincronización; el ack va detrás** (`gmail.ts` ya lo garantiza; el ciclo no lo toca):

```ts
const guardada = await c.sincronizar();     // lanza o devuelve false si no se guardó
if (guardada && !c.señal.aborted) await confirmar(enLaMano);
```

**Errores con códigos y sin cuerpo** (`ErrorGmail` de `gmail-http.ts`; `ErrorPubSub` en `gmail-avisos.ts`).

**Tests:** `correrContinuo` con reloj a mano y dobles (unit); con `abrirStore` real y `sincronizar` de #14 (integración); el caso de privacidad de CA-G28 como modelo para CA-P20.
