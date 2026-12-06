---
date: 2026-12-06
git_commit: 490467c
branch: agent/issue-15-intake-avisos-de-gmail-por-pubsub-pull-y-8ghh
repository: legales-pedidos
topic: avisos de Gmail por Pub/Sub pull
type: research
tags: [intake, gmail, pubsub]
status: complete
---

# Research: estado actual y documentación (Gmail push / Pub/Sub)

Rutas relativas a `intake/`. Solo hechos; lo inferido va marcado **[Inf]**.

## A · Recepción actual (repo)

### `src/recibir.ts`
- `leerArgumentos` (34-61): `parseArgs` estricto; `--intervalo` 10–3600 (def. 60), `--importar` 1–500, `--una-vez` incompatible con `--intervalo`.
- `DependenciasRecibir` (18-26): `env, salida, error, crearCliente(cred, señal), esperar(ms, señal), señal, abrirStore`. `porDefecto` (88-98) usa `setTimeout` de `node:timers/promises`; en `import.meta.main` (148-153) SIGINT/SIGTERM abortan.
- Bucle (100-146): resuelve ruta, lee credenciales **antes** de abrir la base, abre store y cliente una vez; `sincronizar` → espera intervalo → repite (sin solapar). Imprime informe + resumen si `--una-vez`, modo no incremental o hubo entradas. `ErrorGmail` transitorio en bucle → `error("<msg>; se reintenta en N s")` y sigue; otro error → exit 1. Señal abortada → `CORTE`, exit 0. `finally` cierra el store.
- `lineaInforme` (64-68) solo modo, historyIds y cantidades. `mensajeDeError` (82-86): mensajes cerrados; desconocidos con `errorInesperado` (`src/errores.ts:1-5`: `Error inesperado: <name> (<code>)`).
- Testing: `test/recibir.test.ts:31-63` (`conPrueba`) llama `recibir` en proceso con `BuzonFalso`, `esperar` espía sin dormir, `alEsperar(n)` muta el buzón y aborta con `ac.abort()`; sin reloj falso. Uso/base/credenciales con `spawnSync` real (74-75). Casos: transitorio/no transitorio (182-228), señal (230-264), store (266-314), `--una-vez` (316-351), `--importar` (353-371).

### `src/fuentes/gmail.ts`, `gmail-http.ts`, store
- `ClienteGmail`: `historyIdActual, historial, recientes, mensajeRaw` (gmail.ts:14-19). `InformeTanda` (21-28). `sincronizar` (55-92): modos inicial (sin cursor: guarda solo historyId), incremental, resincronización (`HistorialVencido`), importación (`--importar`). Solo INBOX, dedup por id, en serie; mensajes y cursor se guardan en un único `procesarNuevos` (82, 90).
- `crearClienteGmail(cred, {fetch, esperar, azar, señal, intentos=5, tiempoMaximo=30s})` (gmail-http.ts:54-60). `ErrorGmail` (13-26) transitorio si `red`, `cuota_o_servidor`, `cuota_diaria`. Reintenta 429/500/502/503/504 y 403 por tasa, backoff `2^(n-1)*1000 + azar*1000` (92-105). Token: POST `oauth2.googleapis.com/token` con `grant_type=refresh_token`, sin `scope` (107-120), en memoria (61), renovado ante 401 (133-138). Timeout con `AbortSignal.any([señal, timeout])` (74). Base `https://gmail.googleapis.com/gmail/v1/users/me` (37).
- Scope OAuth único: `gmail.readonly` (`src/fuentes/oauth.ts:5`); `autorizar` rechaza cualquier otro (`scope_distinto`, 96-97).
- Cursor: tabla `cursores(fuente, valor)` (`src/store.ts:42`); `leerCursor` (169-172) fuera de transacción; `procesarNuevos` (174-184) `BEGIN IMMEDIATE` … `COMMIT`/`ROLLBACK`, cursor upsert en la misma transacción (236-237). Tanda guardada = commit; si algo lanza, el cursor no se mueve.
- **[Inf]** Repetir `sincronizar` es seguro (lo ya guardado da `ya_procesado`, `test/gmail.test.ts:194`). Concurrentemente sobre el mismo store no hay exclusión: cursor leído fuera de transacción, gana la última escritura. Sin `busy_timeout`. README:198: "Un solo proceso `recibir` por base: no hay lock propio".
- `sincronizar` no maneja la señal de aborto; solo el cliente HTTP y el bucle.

### Credenciales y configuración
- Variables `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GMAIL_CREDENCIALES` (`src/fuentes/credenciales.ts:9-12`); `INTAKE_BASE` (`store.ts:8`). Variable gana sobre archivo; archivo solo si falta alguna (83-98). Archivo fuera del repo (también por symlink, 42/50), regular (55), sin permisos abiertos (57-60), JSON con strings (66-80). Errores sin contenido (99-103). Faltantes nombran las variables.
- Archivo se guarda atómico 0600 (`credenciales.ts:137-154`); `autorizar-gmail` PKCE loopback con `login_hint` (`oauth.ts:37-72`), exige `scope === SCOPE` y cuenta coincidente (96-110).

### Tests de privacidad, Gmail falso, README
- `test/privacidad.test.ts`: CA-G28 (122-181) corre `recibir` en proceso con `crearClienteGmail` real sobre `fetchDeBuzon`, 500 con cuerpo sensible, mail ilegible y snippet; junta `salida`+`error` y comprueba que no hay cadenas sensibles ni credenciales. CA-G30 (183-207): prohíbe prefijos de secretos reales en `src`/`test`, `console.` en `src/fuentes/*.ts` y `src/rutas.ts`, y `node:sqlite` en `gmail.ts`. CA-G31 (235-266): lista fija de archivos de test (`rutas, credenciales, gmail, gmail-http, gmail.e2e, recibir, oauth, autorizar-gmail`) que exige direcciones `@empresa.test`; no cubre archivos nuevos.
- `test/buzon-falso.ts`: `BuzonFalso implements ClienteGmail` (12-80; historyId desde 1000, `porPagina`, `minimoValido`, `fallarEn`/`error`, `llamadas`); `fetchDeBuzon` (98-138) traduce a rutas HTTP de Gmail y al endpoint de token, acepta `fallas` y `snippet`; `envSinGmail` (83-89); `demo()` (143-144) lee los 12 `.eml` de `fixtures/bandeja-demo/correo/`; `correo()` y `roto`. `test/ayudas.ts`: `eml()`, `mensaje()`. `test/gmail.e2e.test.ts`: 12 mails por Gmail falso = `procesarBandeja`.
- `test/docs.test.ts`: CA-G32 (240-255) `includes` de cadenas del README ('delegación de dominio', 'revocar'; línea `[#14]` con "hecho"; no debe aparecer `la lectura de Gmail (#14)`); CA-S19 (232-238) exige 'INTAKE_BASE', 'infraestructura aprobada', etc.
- `README.md`: sección "Recepción desde Gmail (`legales@`)" (122-220): Qué hace, Qué pedirle a IT, Credenciales (tabla de variables), Autorizar, Correr, Códigos de salida y errores, Privacidad. "Pendiente" (248-255) lista #15 "avisos por Pub/Sub pull". El README afirma (126) que solo habla con `gmail.googleapis.com` y `oauth2.googleapis.com`.
- Convenciones: ESM, Node >=26, `.ts` directo, `strict`, `erasableSyntaxOnly`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`; imports con `.ts` y `import type`; dependencias inyectadas `Partial<Dependencias…>`; mensajes cerrados; identificadores y mensajes en español. Única dependencia runtime: `postal-mime@4.2.1`.
- No existe en el repo código de Pub/Sub ni `users.watch`, ni tests de concurrencia de `sincronizar`.

## B · Gmail push y Pub/Sub (documentación)

### `users.watch`
- `POST https://gmail.googleapis.com/gmail/v1/users/{userId}/watch`; body `topicName` (`projects/<id>/topics/<t>`, ya con permiso de publicación para Gmail), `labelIds` opcional, `labelFilterBehavior` `include|exclude`. Respuesta `historyId`, `expiration` (epoch ms). Scopes aceptados: `https://mail.google.com/`, `gmail.modify`, `gmail.readonly`, `gmail.metadata`.
- Renovar al menos cada 7 días; la guía recomienda una vez por día. Un `watch` exitoso envía un aviso inmediato. `stop` deja de avisar en pocos minutos.
- Mensaje: `message.data` Base64URL → `{"emailAddress":"...","historyId":"..."}`; con eso se llama `history.list` desde el último historyId conocido. Máx. 1 evento por segundo por usuario (el exceso se descarta). Avisos "might be delayed or dropped"; se recomienda `history.list` periódico de respaldo. La guía de Gmail no habla de duplicados/orden; Pub/Sub declara at-least-once sin orden.
- Permiso: `publish` a `gmail-api-push@system.gserviceaccount.com` sobre el topic. **[Inf]** el rol es `roles/pubsub.publisher`.

### Pull de Pub/Sub por REST
- `POST https://pubsub.googleapis.com/v1/projects/{p}/subscriptions/{s}:pull|:acknowledge|:modifyAckDeadline`. Scope `https://www.googleapis.com/auth/pubsub` o `cloud-platform`.
- `pull`: `maxMessages` obligatorio (puede devolver menos); `returnImmediately` deprecado; respuesta `receivedMessages[]` con `ackId`, `message{data,messageId,publishTime}`, `deliveryAttempt`; vacío = `{}`; vacío no implica que no haya mensajes. Sin `return_immediately` el servidor puede esperar "un tiempo acotado".
- `acknowledge`: `{"ackIds":[...]}` no vacío; ack vencido "may succeed" pero puede reentregarse; ackear dos veces no da error. `modifyAckDeadline`: `{ackIds, ackDeadlineSeconds}` 0–600. `ackDeadlineSeconds` por defecto 10 s (10–600).
- Entrega at-least-once, sin orden, puede reentregarse aun tras ack: consumidor idempotente.
- Roles: `roles/pubsub.subscriber` (`pubsub.subscriptions.consume`, asignable a la suscripción); `roles/pubsub.viewer` (`get`).
- Errores: 404 (reintentar solo si es recién creado), 403 (no reintentar), 429/503/500 (backoff), 504 `DEADLINE_EXCEEDED` (reintentar, tolerar duplicados).
- StreamingPull es gRPC bidireccional; no documentado por REST. **[Inf]** con solo `fetch` sería pull unario.
- Token con `fetch`: cuenta de servicio → JWT RS256 (`iss, scope, aud=https://oauth2.googleapis.com/token, iat, exp ≤ 1 h`) → POST form `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer`, `assertion`; respuesta `access_token`, `expires_in`. **[Inf]** firma RS256 con `node:crypto`. Con refresh token de usuario: **[Inf]** mismo POST que hoy, pero habría que re-autorizar con scope pubsub y `oauth.ts` hoy rechaza scopes distintos de uno.

### npm y gcloud
| Paquete | Versión | Tamaño | Dependencias directas |
|---|---|---|---|
| `@google-cloud/pubsub` | 6.4.1 | ~1,0 MB | 18 (`google-gax`, `google-auth-library`, `@opentelemetry/*`…) |
| `googleapis` | 191.0.0 | ~246 MB | 2 |
| `google-auth-library` | 11.3.4 | ~785 KB | 6 |
- gcloud: `gcloud pubsub topics create T`; `gcloud pubsub subscriptions create S --topic=T` (pull por defecto; `--ack-deadline`; retención por defecto 7 días, 10 min–31 días; `--expiration-period` acepta `never`, por defecto expira a los 31 días sin actividad); `gcloud pubsub topics add-iam-policy-binding T --member=serviceAccount:gmail-api-push@system.gserviceaccount.com --role=roles/pubsub.publisher` (sintaxis [Doc], member y rol [Inf]).

## Open Questions
- Rol IAM exacto de Gmail sobre el topic (no nombrado por la guía de Gmail).
- Si un refresh token de usuario puede pedir el scope `pubsub` (no confirmado).
- Espera de un pull sin `returnImmediately`, StreamingPull por REST y ackIds inválidos: no documentados en lo leído.

## Links
- https://developers.google.com/workspace/gmail/api/guides/push
- https://developers.google.com/workspace/gmail/api/reference/rest/v1/users/watch
- https://docs.cloud.google.com/pubsub/docs/reference/rest/v1/projects.subscriptions/pull
- https://docs.cloud.google.com/pubsub/docs/reference/rest/v1/projects.subscriptions/acknowledge
- https://docs.cloud.google.com/pubsub/docs/reference/rest/v1/projects.subscriptions/modifyAckDeadline
- https://docs.cloud.google.com/pubsub/docs/reference/error-codes
- https://docs.cloud.google.com/pubsub/docs/pull
- https://docs.cloud.google.com/pubsub/docs/access-control
- https://developers.google.com/identity/protocols/oauth2/service-account
- https://docs.cloud.google.com/sdk/gcloud/reference/pubsub/subscriptions/create
