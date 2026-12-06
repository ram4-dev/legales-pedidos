---
type: research-questions
task: issue-14-recepcion-gmail
---

# Research questions

## A · Intake persistente y su API (repo)

1. ¿Cómo funciona hoy el store SQLite (`intake/src/store.ts`)? Qué expone `Store` (tandas, `ResultadoEntrada`, cursores, transacciones), cómo se abre la base (`resolverRutaBase`, `INTAKE_BASE`), cómo se registra un `ErrorLectura` en una tanda, cómo se garantiza la idempotencia por `idOrigen`, y qué pasa si la escritura de una tanda falla a mitad.
2. ¿Cómo se arma un `Reporte` con `armarReporte` (`intake/src/reporte.ts`) a partir de una tanda del store y cómo lo imprime `resumen()` (`intake/src/resumen.ts`)? Qué datos muestra (y cuáles nunca).
3. ¿Cómo está armado el CLI actual (`intake/src/cli.ts`) y los scripts de `intake/package.json`? Manejo de argumentos, códigos de salida, salida a stdout/stderr, cómo se testea (`test/cli.test.ts`), y qué convenciones de módulos/TS usa el paquete (Node con `.ts` directo, `tsconfig`, dependencias permitidas).

## B · Lectura de correo y tests de escenario/privacidad (repo)

4. ¿Cómo convierte `leerCorreo(archivo, contenido)` (`intake/src/lectores/correo.ts`) un `.eml` en `MensajeEntrante`? Qué hace con `archivo` (¿forma parte de `idOrigen` o de hashes?), cuándo lanza `ErrorDeLectura`, y cómo lo usa `leerBandeja` (`intake/src/bandeja.ts`).
5. ¿Qué verifican `test/escenario.test.ts`, `test/privacidad.test.ts`, `test/store.e2e.test.ts` y `test/docs.test.ts`, y con qué ayudas (`test/ayudas.ts`) y fixtures (`fixtures/bandeja-demo/`)? Qué patrones de test (node:test, bases temporales, captura de stdout) se repiten.

## C · Gmail API y OAuth (documentación externa)

6. ¿Cómo funciona la sincronización incremental de Gmail: `users.getProfile` (`historyId`), `users.history.list` (parámetros `startHistoryId`, `historyTypes`, `labelId`, paginación, qué devuelve, error 404 por `historyId` vencido) y `users.messages.get` con `format=raw` (codificación base64url, tamaño)? ¿Cómo se recomienda hacer la resincronización completa (`messages.list` con `q`/`maxResults`)? Códigos de error de cuota/limitación (429, 403 `rateLimitExceeded`/`userRateLimitExceeded`, 5xx) y la recomendación oficial de backoff.
7. ¿Cómo es el flujo OAuth 2.0 para apps instaladas/de escritorio (loopback redirect `http://127.0.0.1:<puerto>`, PKCE, `access_type=offline`, `prompt=consent`) y el intercambio/refresh de tokens contra `https://oauth2.googleapis.com/token`, sin librerías de Google (solo `fetch` de Node)? ¿Qué implica una app **interna** de Workspace (pantalla de consentimiento "Internal", sin verificación para scopes restringidos como `gmail.readonly`), y qué pasos de Google Cloud Console/administración (habilitar Gmail API, crear cliente OAuth tipo "Desktop app", políticas de acceso de apps de terceros del Workspace) se necesitan? ¿Vencen los refresh tokens de apps internas?
8. ¿Hay paquetes de npm habituales para esto (`googleapis`, `@googleapis/gmail`, `google-auth-library`) y qué tamaño/dependencias traen, frente a llamar a la REST API con `fetch`?

## Key Context Pointers

- `intake/src/store.ts`, `intake/src/intake.ts`, `intake/src/reporte.ts`, `intake/src/resumen.ts`, `intake/src/cli.ts`, `intake/src/bandeja.ts`, `intake/src/lectores/correo.ts`
- `intake/test/escenario.test.ts`, `intake/test/privacidad.test.ts`, `intake/test/store.e2e.test.ts`, `intake/test/cli.test.ts`, `intake/test/ayudas.ts`, `intake/fixtures/bandeja-demo/correo/`
- `intake/README.md`, `docs/decisiones.md`, `.humanlayer/tasks/issue-13-estado-sqlite/05-spec-tecnica-estado-sqlite.md`
- https://developers.google.com/workspace/gmail/api/guides/sync
- https://developers.google.com/workspace/gmail/api/guides/push
- https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.history/list
- https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get
- https://developers.google.com/workspace/gmail/api/auth/scopes
- https://developers.google.com/identity/protocols/oauth2/native-app
- https://developers.google.com/workspace/gmail/api/guides/handle-errors
