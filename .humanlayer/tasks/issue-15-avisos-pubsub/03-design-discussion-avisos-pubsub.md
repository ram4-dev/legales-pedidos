---
task: issue-15-avisos-pubsub
type: design-discussion
repo: legales-pedidos
branch: agent/issue-15-intake-avisos-de-gmail-por-pubsub-pull-y-8ghh
sha: 3fcb46c
---

# Design discussion · avisos de Gmail por Pub/Sub pull y renovación del watch (#15)

## Summary of change request

`npm run recibir` en modo continuo se suscribe por **Pub/Sub pull** (conexión saliente, sin endpoint público) a los avisos de Gmail del buzón `legales@`. Cada aviso (`{emailAddress, historyId}`) dispara la sincronización por historial de #14. El proceso mantiene vigente el `watch` (`users.watch` al arrancar y al menos una vez por día) y conserva la sincronización periódica de respaldo con intervalo configurable, porque los avisos pueden demorarse o perderse.

Reglas del ticket: `ack` solo después de guardar la tanda; ráfagas agrupadas en una sola sincronización y nunca más de una a la vez; configuración por variables de entorno fuera del repo; logs solo con `historyId`, cantidades y códigos, cubiertos por `test/privacidad.test.ts`; tests sin red con un suscriptor falso; README con la puesta en marcha en Google Cloud.

## Current State

- `npm run recibir` en bucle sincroniza cada `--intervalo` segundos (10–3600, 60 por defecto): un pedido nuevo tarda hasta ese intervalo en verse.
- Una vuelta guarda mensajes y cursor en una sola tanda atómica; repetirla es seguro (lo ya guardado da «ya procesado»). Dos sincronizaciones a la vez sobre la misma base **no** son seguras: el cursor se lee fuera de la transacción y gana la última escritura.
- Las credenciales de Gmail son un refresh token de `legales@` con un único scope (`gmail.readonly`); el comando de autorización rechaza cualquier otro scope.
- El README dice que el programa solo habla con `gmail.googleapis.com` y `oauth2.googleapis.com`, y lista #15 como pendiente.
- Un test fija que `package.json` no suma dependencias (solo `postal-mime`) y que `src/` no importa los SDK de Google.
- No hay código de Pub/Sub ni de `users.watch`, ni un reloj inyectable en `recibir`.

## Desired End State

- Con las variables `GMAIL_PUBSUB_*` definidas, `npm run recibir -- [--intervalo N]` (sin `--una-vez`):
  1. llama a `users.watch` sobre `legales@` con el topic configurado y registra cuándo vence;
  2. hace una sincronización inicial (recupera lo que llegó mientras el proceso estaba caído);
  3. queda en un ciclo: pide avisos a la suscripción; si llegó alguno, sincroniza **una vez** y recién entonces los confirma (`ack`); si pasó `--intervalo` s sin ninguna sincronización, sincroniza igual (respaldo);
  4. renueva el `watch` cada 24 h.
- Ráfaga de avisos = una sincronización. Avisos que llegan mientras se sincroniza esperan en la suscripción y se atienden en la vuelta siguiente (otra sincronización, una sola para todos).
- Un aviso no confirmado (fallo al guardar, error transitorio, corte del proceso) vuelve a entregarse y vuelve a sincronizar: no se pierde ni duplica nada.
- Sin variables `GMAIL_PUBSUB_*` o con `--una-vez`, `recibir` se comporta exactamente como hoy.
- Salida del modo continuo: solo `historyId`, cantidades, vencimiento del watch y códigos de error. Nunca direcciones, ids de mensaje, `ackId`, tokens, claves ni nombres de proyecto/topic/suscripción.

## What we're not doing

- Endpoint HTTP público, webhook push o cualquier listener.
- StreamingPull (gRPC) y dependencias nuevas (`@google-cloud/pubsub`, `google-auth-library`, `googleapis`).
- `users.stop` al cortar el proceso (el watch vence solo; los avisos quedan retenidos en la suscripción).
- Persistir la expiración del watch o tocar el cursor y las tablas del Intake (estado propio: ninguno).
- Más de un proceso `recibir` por base (sigue sin lock).
- Usar el `historyId` del aviso para decidir nada: el cursor guardado manda.
- `modifyAckDeadline` (extender el plazo mientras se sincroniza).
- Crear el topic, la suscripción o la cuenta de servicio desde el programa: lo hace IT con el README.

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

- `src/fuentes/gmail-avisos.ts` (nuevo): tipos de arriba, `leerConfigAvisos(env)`, `decodificarAviso(data)`, `correrContinuo`.
- `src/fuentes/pubsub-http.ts` (nuevo): `crearSuscriptor(config, cuentaServicio, deps)` por REST (`:pull`, `:acknowledge`) con `fetch`; token por JWT RS256 de cuenta de servicio con `node:crypto`; `ErrorPubSub` con códigos y mensajes cerrados.
- `src/fuentes/gmail-http.ts`: el cliente suma `cuenta()` y `watch()` (POST), reusando token, reintentos y timeouts. `ClienteGmail` y `sincronizar` no cambian.
- `src/fuentes/credenciales.ts`: `leerCuentaDeServicio(env)`, reusando las comprobaciones de archivo (fuera del repo, regular, 0600).
- `src/recibir.ts`: la lógica «sincronizar + informe + transitorio» pasa a una función local usada por el bucle de siempre y por el modo avisos; nuevas dependencias inyectables `crearSuscriptor` y `ahora`.

### Variables de entorno (todas o ninguna)

| Variable | Qué es |
|---|---|
| `GMAIL_PUBSUB_PROYECTO` | id del proyecto de Google Cloud |
| `GMAIL_PUBSUB_TOPIC` | nombre corto del topic (no `projects/…`) |
| `GMAIL_PUBSUB_SUSCRIPCION` | nombre corto de la suscripción pull |
| `GMAIL_PUBSUB_CREDENCIALES` | ruta al JSON de clave de la cuenta de servicio (fuera del repo, `0600`) |

Si hay alguna y faltan otras, `recibir` sale con 1 nombrando las variables que faltan (nunca valores), antes de abrir la base. Con `--una-vez` no se leen.

## Decisiones tomadas

1. **REST con `fetch`, sin SDK** (se deduce). El ticket y la convención del repo piden no sumar dependencias; un test (CA-G33) fija `dependencies == ['postal-mime']` y prohíbe importar `googleapis`/`google-auth-library`. `@google-cloud/pubsub` trae 18 dependencias directas. El pull unario, `acknowledge` y el token por JWT son pocos pedidos documentados. El test de CA-G33 se amplía para prohibir también `@google-cloud/*`.
2. **Credenciales de Pub/Sub: cuenta de servicio con JWT, no refresh token de `legales@`** (se deduce, y se prueba la parte mecánica). Motivos: (a) mínimo privilegio: la cuenta de servicio solo recibe `roles/pubsub.subscriber` sobre la suscripción; con un refresh token, `legales@` (un buzón compartido) pasaría a tener permisos en Cloud; (b) `oauth.ts` exige un único scope y rechaza `scope_distinto`: usar el mismo refresh token con scope `pubsub` obligaría a reescribir autorización, archivo y tests de #14; (c) el ticket dice «credenciales de la cuenta que lee Pub/Sub», distinta de la del buzón; (d) el `watch` sí usa el refresh token existente, porque `users.watch` acepta `gmail.readonly` (documentado). **Prototipo** (descartable, fuera del repo): firmar con `createSign('RSA-SHA256')` un JWT `{iss, scope, aud, iat, exp}` con una clave PKCS#8 PEM, en base64url sin relleno, y verificarlo con la clave pública: verifica. `AbortSignal.any` + `AbortSignal.timeout` aborta con `TimeoutError`. No se usa `token_uri` del archivo: el endpoint es constante.
3. **Modelo secuencial: pull → sincronizar → ack** (se prueba con un modelo). Prototipo del ciclo con suscriptor falso: ráfaga de 3 avisos = 1 sync y `ack a1,a2,a3` después de ella; 2 avisos publicados *durante* la sync no se confirman con ella: se atienden en una segunda sync y `ack a4,a5`; máximo de syncs simultáneas = 1; con la sync fallando el aviso queda sin ack. Resuelve a la vez: una sync a la vez (no se necesita candado, porque `sincronizar` no es seguro en concurrencia), agrupación de ráfagas, y avisos que llegan durante una sync.
4. **«Ack solo después de guardar la tanda» = ack después de que `sincronizar()` resuelve** (se deduce de `gmail.ts`: mensajes y cursor se guardan en un único `procesarNuevos` dentro de `sincronizar`; si algo lanza, el cursor no se mueve). `sincronizar` no cambia su contrato con el store; el ciclo solo sabe si la función volvió bien.
5. **El `historyId` del aviso no decide nada** (se deduce): sirve solo para el log (el máximo del lote). Avisos repetidos, reentregados o fuera de orden disparan, como mucho, una sincronización que no encuentra nada nuevo; la deduplicación por id de mensaje ya existe en #14.
6. **Falla de la sincronización**: transitoria (`ErrorGmail.transitorio`, ya informada por `recibir`) → devuelve `false`, sin ack, pausa 10 s y sigue; Pub/Sub reentrega al vencer el plazo y el respaldo también reintenta. No transitoria (incluye error al guardar) → lanza, sale con 1, sin ack (igual que hoy). Corte por señal → vuelve sin ack (si la tanda se guardó, la reentrega es inocua).
7. **Sin `modifyAckDeadline`** (se deduce): si la sync tarda más que el plazo de la suscripción, el aviso se reentrega y causa una sincronización extra inocua. El README recomienda `--ack-deadline=60`.
8. **Sin ventana de agrupación extra** (se deduce): la propia sincronización es la ventana. Cada ráfaga se agrupa porque lo que llega durante una sync se junta en el `pull` siguiente (hasta 100 mensajes por pull). Agregar una espera fija solo sumaría latencia.
9. **Avisos ignorables** (se deduce del límite de Pub/Sub, at-least-once y topic compartido): un aviso de otra `emailAddress` (comparación sin distinguir mayúsculas contra `users.getProfile` leído al arrancar) o ilegible (no es base64/JSON, falta `historyId` numérico) no sincroniza y se confirma junto con el resto (si solo hay ignorables y no toca respaldo, se confirman de inmediato). Si no se confirmaran, se reentregarían para siempre. Se informa solo la cantidad y el código (`otra_cuenta`, `ilegible`).
10. **Respaldo en el mismo ciclo, con tope al `pull`** (se deduce): `proximoRespaldo = fin de la última sincronización + --intervalo`, sea cual sea su origen. El `pull` se limita a `min(resto del respaldo, 30 s)` (mínimo 1 s) con `AbortSignal.timeout`; si el tope vence, es un pull vacío. Se evita así un segundo temporizador concurrente. Si Pub/Sub anda mal, el respaldo igual corre en cada vuelta. La documentación de Pub/Sub no precisa cuánto espera un `pull` sin `returnImmediately` (deprecado) y no hay forma de probarlo sin proyecto real: el diseño tolera las dos conductas (espera larga → tope del cliente; devuelve vacío al instante → pausa de 1 s).
11. **Convivencia con `--una-vez` y `--intervalo`** (se deduce del ticket): `--una-vez` ignora los avisos y el watch (y las variables no se exigen). En modo continuo `--intervalo` pasa a ser el intervalo del respaldo (mismo rango 10–3600 y mismo valor por defecto, 60; no se cambia el contrato). Sin variables `GMAIL_PUBSUB_*`, el bucle de siempre queda intacto.
12. **Watch**: `labelIds: ['INBOX']` con `labelFilterBehavior: 'include'` (se deduce: `sincronizar` solo lee Recibidos, así que los demás avisos serían sincronizaciones inútiles; si Gmail no avisara algún caso, el respaldo lo cubre). Se llama al arrancar y cuando pasaron 24 h desde la última llamada exitosa (constante, no configurable: el ticket pide «al menos una vez por día»). Si falla una renovación, se reintenta en `--intervalo`. Un fallo no transitorio **al arrancar** (topic inexistente, sin permiso de publicación) corta con 1: es un error de configuración. Un fallo transitorio al arrancar no corta: reintenta en `--intervalo`. Una renovación posterior con error no transitorio se informa y se reintenta cada `--intervalo`, sin cortar (el respaldo sigue vigente).
13. **Expiración del watch: en memoria y en el log** (se deduce): «Guarda la expiración y la informa» sin estado propio del Intake. Como se renueva siempre al arrancar y cada 24 h, persistirla no aporta nada y tocaría la base. Línea: `watch: vigente hasta 2026-12-13T10:00:00.000Z`.
14. **Reloj y esperas inyectables** (se deduce del patrón de `recibir.test.ts`): `ahora()` y `esperar()` en las dependencias; los tests mueven un reloj a mano y no duermen.
15. **Errores de Pub/Sub** (se deduce de `ErrorGmail`): `ErrorPubSub` con códigos `red`, `cuota_o_servidor` (transitorios: red, tiempo, 429, 500, 502, 503, 504), `no_autorizado`, `credencial_invalida`, `permiso` (403), `no_existe` (404), `http`. Mensaje `Pub/Sub: <codigo>` (+ ` (HTTP n)`), nunca cuerpo, URL, token ni clave. Transitorios: se informa `<mensaje>; se reintenta en 10 s` y sigue (el `pull` no reintenta adentro: el ciclo es el reintento). Los demás cortan con 1. Falla del `ack`: se informa y se sigue (la reentrega es inocua), salvo error no transitorio.
16. **Logs** (se deduce de CA-G28 y del perfil de riesgo): líneas de `salida`: `avisos: N recibidos (historyId máx H)`, `avisos: N ignorados (código)`, `watch: vigente hasta <ISO>`, más las líneas de informe de #14 con su regla actual (solo si hubo entradas). Todo lo demás (direcciones, `messageId`, `ackId`, nombres de recursos, tokens, claves) no se imprime. El caso nuevo de `test/privacidad.test.ts` corre `recibir` continuo con el cliente Pub/Sub real sobre un `fetch` falso, con una dirección y un cuerpo de error sensibles, y comprueba la salida y los errores; la lista fija de CA-G31 suma `gmail-avisos.test.ts`, `pubsub-http.test.ts` y `suscriptor-falso.ts`. CA-G30 ya revisa `src/fuentes/*.ts` (sin `console.`) y los prefijos de secretos; la clave privada de los tests se genera en el momento, no se escribe en el repo.
17. **Suscriptor falso** (se deduce del patrón `BuzonFalso`): `test/suscriptor-falso.ts` con una cola, `publicar(aviso)`, `pull` que entrega hasta `max` y los deja «en vuelo», `ack` que los borra, y un gancho `durantePull`/`durantePausa` para publicar a mitad. `BuzonFalso` suma `cuenta()` y `watch()` (registran llamadas y devuelven una expiración fija). Los mensajes que devuelve el buzón falso salen de `fixtures/bandeja-demo/correo/` (`demo()`), con direcciones `@empresa.test`.
18. **Config**: nombres validados con una expresión cerrada (`[A-Za-z0-9._~+%-]{1,255}`) y con `encodeURIComponent` al armar la URL; los mensajes de configuración nombran la variable, nunca el valor.
19. **README**: sección nueva dentro de «Recepción desde Gmail» (crear topic y suscripción, permiso de publicación a `gmail-api-push@system.gserviceaccount.com` con `roles/pubsub.publisher`, cuenta de servicio con `roles/pubsub.subscriber` sobre la suscripción, variables, cómo correrlo, retención y `--expiration-period never`, errores nuevos). Se corrige la línea que dice que solo habla con Gmail/OAuth (con avisos también con `pubsub.googleapis.com`, sin enviar contenido), se marca #15 como hecho y se amplía el test de docs.
20. **Riesgos a validar en el despliegue** (no bloquean el diseño ni se pueden cerrar sin proyecto real): el rol exacto de Gmail sobre el topic (`roles/pubsub.publisher`, inferido); que la política de la organización permita crear claves de cuenta de servicio; la espera real de un `pull` sin `returnImmediately`; que `labelIds: INBOX` cubra los movimientos por filtros (si no, lo cubre el respaldo).

## Design Questions

Ninguna abierta. Las decisiones de seguridad (cuenta de servicio con mínimo privilegio, sin contenido en logs) se deducen del repo y del perfil de riesgo; las dudas que dependen del proyecto real de Google Cloud quedan como riesgos de despliegue (decisión 20).

## Resolved Design Questions

(vacío: no hubo preguntas abiertas)

## Patterns to follow

**Dependencias inyectables con `Partial` y mensajes cerrados** (`recibir.ts`):

```ts
// actual
crearCliente: (cred: Credenciales, señal: AbortSignal) => ClienteGmail;
// propuesto
crearCliente: (cred: Credenciales, señal: AbortSignal) => ClienteGmail & ClienteWatch;
crearSuscriptor: (config: ConfigAvisos, cuenta: CuentaDeServicio, señal: AbortSignal) => Suscriptor;
ahora: () => number;
```

**Una sola tanda por sincronización; el ack va detrás** (`gmail.ts` ya lo garantiza; el ciclo no lo toca):

```ts
const guardada = await c.sincronizar();     // lanza o devuelve false si no se guardó
if (guardada && !c.señal.aborted) await confirmar(enLaMano);
```

**Errores de HTTP con códigos y sin cuerpo** (`gmail-http.ts`, replicado en `pubsub-http.ts`):

```ts
class ErrorPubSub extends Error {
  constructor(codigo: CodigoErrorPubSub, estado: number | null) {
    super(`Pub/Sub: ${codigo}` + (estado === null ? '' : ` (HTTP ${estado})`));
  }
}
```

**Token de cuenta de servicio en memoria** (prototipado): `createSign('RSA-SHA256')` sobre `base64url(cabecera).base64url(claims)`, POST form `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer`, `assertion`; se guarda el `access_token` hasta `expires_in − 60 s`.

**Tests**: `recibir` en proceso con `esperar` espía y reloj a mano (`recibir.test.ts`), `fetchDeBuzon` como modelo para un `fetchDePubSub` en `pubsub-http.test.ts`, y el caso de privacidad sobre cliente HTTP real con `fetch` falso (CA-G28).
