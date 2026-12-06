---
type: research-questions
task: issue-15-avisos-pubsub
---

# Research questions

## A · Recepción continua actual (repo)

1. ¿Cómo funciona hoy `intake/src/recibir.ts` (`recibir`, `DependenciasRecibir`, `leerArgumentos`, el bucle, `esperar`, la señal de aborto, manejo de errores transitorios, salida y códigos de salida)? ¿Cómo lo testea `test/recibir.test.ts` (dependencias inyectadas, relojes/esperas falsas)?
2. ¿Qué expone `intake/src/fuentes/gmail.ts` (`sincronizar`, `ClienteGmail`, `InformeTanda`, `ImportacionConCursor`) y `intake/src/fuentes/gmail-http.ts` (`crearClienteGmail`, `ErrorGmail`, `transitorio`, timeouts, cómo pide el token de acceso, scopes)? ¿Cómo se guarda y avanza el cursor de historial en el store (`intake/src/store.ts`) y cuándo se considera guardada una tanda? ¿Es seguro llamar `sincronizar` repetidamente o concurrentemente?
3. ¿Cómo se leen y validan las credenciales y la configuración por variables de entorno (`intake/src/fuentes/credenciales.ts`, `oauth.ts`, `autorizar-gmail.ts`): nombres de variables `GMAIL_*`, archivo de credenciales, scopes OAuth pedidos hoy, validaciones y mensajes de error?
4. ¿Qué verifican `test/privacidad.test.ts`, `test/docs.test.ts`, `test/gmail.test.ts`, `test/gmail.e2e.test.ts` y `test/buzon-falso.ts` / `test/ayudas.ts`? ¿Cómo está armado el Gmail falso y de dónde salen sus mensajes (`fixtures/bandeja-demo/correo/`)? ¿Cómo se capturan los logs para comprobar que no filtran contenido?
5. ¿Cómo está documentado `recibir` en `intake/README.md` (secciones, estilo, qué verifica `docs.test.ts` del README) y qué convenciones de módulos/TS y dependencias usa `intake/package.json`/`tsconfig.json` (Node con `.ts` directo, dependencias permitidas)?

## B · Gmail push y Cloud Pub/Sub (documentación externa)

6. ¿Cómo funciona `users.watch` de Gmail (request: `topicName`, `labelIds`, `labelFilterBehavior`; response: `historyId`, `expiration`), la recomendación de renovación (frecuencia), `users.stop`, el formato exacto del mensaje de Pub/Sub (`data` base64 con `{emailAddress, historyId}`), límites (1 aviso por segundo por buzón), garantías (avisos demorados, perdidos, duplicados, fuera de orden) y el permiso que necesita `gmail-api-push@system.gserviceaccount.com` sobre el topic? ¿Qué scopes acepta `users.watch`?
7. ¿Cómo se consume una suscripción **pull** de Cloud Pub/Sub por REST (`projects.subscriptions.pull`, `acknowledge`, `modifyAckDeadline`, `returnImmediately`/long polling, `maxMessages`, ack deadline por defecto, redelivery, orden, ids de mensaje), y por **StreamingPull** (gRPC)? ¿Qué endpoint, scope OAuth (`https://www.googleapis.com/auth/pubsub`) y roles IAM (`roles/pubsub.subscriber`) hacen falta, y cómo se obtiene un token de acceso para una cuenta de servicio o un refresh token usando solo `fetch` de Node (sin SDK)? Códigos y semántica de errores (429, 5xx, 404 suscripción inexistente, 403 permisos, `DEADLINE_EXCEEDED`) y cómo se comporta un pull sin mensajes.
8. ¿Qué paquetes npm existen (`@google-cloud/pubsub`, `googleapis`, `google-auth-library`) y qué tamaño/dependencias traen, frente a llamar la REST API de Pub/Sub con `fetch`? ¿Cómo se crean topic y suscripción pull en Google Cloud (consola y `gcloud pubsub topics create`, `gcloud pubsub subscriptions create`, `gcloud pubsub topics add-iam-policy-binding`), con qué parámetros (ack deadline, retención, expiración de suscripción inactiva)?

## Key Context Pointers

- `intake/src/recibir.ts`, `intake/src/fuentes/gmail.ts`, `intake/src/fuentes/gmail-http.ts`, `intake/src/fuentes/credenciales.ts`, `intake/src/fuentes/oauth.ts`, `intake/src/autorizar-gmail.ts`, `intake/src/store.ts`, `intake/src/errores.ts`
- `intake/test/recibir.test.ts`, `intake/test/privacidad.test.ts`, `intake/test/docs.test.ts`, `intake/test/gmail.test.ts`, `intake/test/gmail.e2e.test.ts`, `intake/test/buzon-falso.ts`, `intake/test/ayudas.ts`, `intake/fixtures/bandeja-demo/correo/`
- `intake/README.md`, `docs/decisiones.md`, `.humanlayer/tasks/issue-14-recepcion-gmail/05-spec-tecnica-recepcion-gmail.md` (diseño vigente de la recepción)
- https://developers.google.com/workspace/gmail/api/guides/push
- https://developers.google.com/workspace/gmail/api/reference/rest/v1/users/watch
- https://cloud.google.com/pubsub/docs/reference/rest/v1/projects.subscriptions/pull
- https://cloud.google.com/pubsub/docs/reference/rest/v1/projects.subscriptions/acknowledge
- https://cloud.google.com/pubsub/docs/pull
- https://cloud.google.com/pubsub/docs/access-control
