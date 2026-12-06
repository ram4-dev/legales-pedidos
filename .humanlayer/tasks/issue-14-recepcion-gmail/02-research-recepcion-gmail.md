---
date: 2026-12-06
git_commit: c543f6eda200d9f180f7fd052796fa02c20780dc
branch: agent/issue-14-intake-recepcion-real-desde-gmail-legale-u9zm
repository: ram4-dev/legales-pedidos
topic: Store persistente, lector de correo, CLI y Gmail API / OAuth de escritorio
type: research
tags: [intake, store, gmail, oauth, privacidad]
status: complete
---

# Research · recepción

## Research Question

Preguntas 1–8 de `01-research-questions-recepcion-gmail.md`.

## Research Methodology

Tres `rstack:factory-researcher` en paralelo: (A) store, reporte y CLI; (B) lector de correo y tests; (C) documentación oficial de Gmail API, OAuth de Google y `npm view`. El coordinador sintetizó. Rutas relativas a `intake/` salvo aclaración. Node local v24.23.0 (`engines` pide >=26; los 213 tests pasan igual).

## Summary

- El store (`src/store.ts`) ya tiene todo lo que necesita un conector: `leerCursor(fuente)`, y `procesarNuevos({mensajes, errores?, cursores?})` que guarda mensajes, errores de lectura y cursores en **una** transacción `BEGIN IMMEDIATE` (todo o nada), con idempotencia por `idOrigen`.
- Nadie arma hoy un `Reporte` desde el store; `armarReporte` solo lo llama `cli.ts`, y CA-S16 (`test/cli.test.ts:184-190`) prohíbe que `cli.ts`, `reporte.ts` y `resumen.ts` importen `store.ts`.
- `leerCorreo(archivo, contenido)` usa `archivo` en un solo lugar: el `idOrigen` de reserva `eml:<archivo>` cuando no hay Message-ID. Hashes, adjuntos y orden no dependen de él.
- `test/escenario.test.ts` procesa correo **y** chat juntos (19 mensajes) contra `esperado.json`; los 12 `.eml` tienen Message-ID.
- `test/privacidad.test.ts` arma listas de cadenas sensibles desde la demo y verifica con `includes` que no aparezcan en resultados, `resumen()` ni filas SQLite.
- Gmail: `getProfile` → `historyId`; `history.list(startHistoryId)` paginado, 404 si el id venció; `messages.get?format=raw` → RFC 2822 en base64url. OAuth de escritorio: PKCE S256 + loopback `127.0.0.1`, token en `oauth2.googleapis.com/token`. Las libs de Google traen 23–45 paquetes; todo se puede hacer con `fetch`.

## Detailed Findings

### 1. El store ofrece cursores y tandas atómicas

- API pública (`src/store.ts`):
  ```ts
  export interface Tanda { mensajes: readonly MensajeEntrante[]; errores?: readonly ErrorLectura[]; cursores?: Readonly<Record<string,string>> } // 12-16
  export type ResultadoEntrada =                                                   // 17-20
    | { clase: 'procesado'; idOrigen: string; pedidoId: string }
    | { clase: 'ya_procesado'; idOrigen: string }
    | { clase: 'error'; archivo: string; motivo: MotivoErrorLectura };
  export const VARIABLE_BASE = 'INTAKE_BASE'; export class RutaBaseInvalida; export class BaseIncompatible; // 8-10
  export function resolverRutaBase(argumento: string | undefined, env = process.env): string; // 55-62
  export function abrirStore(ruta: string): Store;                                  // 73-100
  // Store (solo tipo, 133/252): leerResultado(): ResultadoIntake; leerErroresLectura(): ErrorLectura[];
  //   leerCursor(fuente: string): string | null; procesarNuevos(t: Tanda): ResultadoEntrada[]; cerrar(): void  (154-250)
  ```
- `resolverRutaBase`: argumento o `INTAKE_BASE`; sin valor, `''` o `:memory:` → `RutaBaseInvalida`. `abrirStore` rechaza rutas dentro del repo, symlinks colgantes, carpetas inexistentes; crea con 0600; versión/tablas ajenas → `BaseIncompatible`.
- Cursores: tabla `cursores(fuente PK, valor)` (42), upsert en la misma tanda (237-238). Guardar solo cursor: `procesarNuevos({mensajes: [], cursores})`.
- `ErrorLectura` = `{archivo, motivo}` (`src/tipos.ts:52-55`); `INSERT OR IGNORE` sobre `UNIQUE(archivo, motivo)` (41, 233-235); el resultado de la tanda lo devuelve como `clase:'error'` después de los mensajes (244).
- Idempotencia: `mensajes.id_origen UNIQUE` (34); `avanzar` (`src/intake.ts:181-187`) ordena por `(recibidoEn, idOrigen)` y marca `ya_procesado` lo ya guardado o repetido en la tanda.
- Atomicidad: `BEGIN IMMEDIATE` fuera del try (si SQLITE_BUSY, no queda transacción), COMMIT o ROLLBACK + relanzar (175-185).
- Testing patterns: `test/store.test.ts` (CA-S1..S15; cursores en 276; atomicidad/bloqueo 295-330), `test/store.e2e.test.ts` (trigger que aborta a mitad y volcado de 9 tablas, 113-132). Bases en `mkdtempSync(tmpdir())`, `try/finally s.cerrar()`, inspección con `DatabaseSync`.

### 2. Reporte y resumen

- `armarReporte(e: { mensajesLeidos: number; erroresLectura: ErrorLectura[]; resultado: ResultadoIntake; esperado: Esperado | null }): Reporte` (`src/reporte.ts:4-17`); `evaluacion` es `null` sin `esperado`.
- `resumen(reporte: Reporte): string` (`src/resumen.ts:21-64`): "N mensajes, M pedidos", errores `archivo: motivo`, conteos por estado/tipo/motivo de fusión, posibles duplicados `P-x con P-y`, avisos, derivaciones, incompletos con faltantes, y evaluación o `Sin esperado.json: no se evalúa`. Solo cantidades, IDs, tipos, estados, motivos, nombres de campos y de archivos (comentario `:20`).
- Única llamada: `src/cli.ts:37`. Combinar `store.leerResultado()` + `store.leerErroresLectura()` con `armarReporte` no existe aún.
- Testing patterns: `test/reporte.test.ts:18,34`, `test/resumen.test.ts:26,34`, `test/privacidad.test.ts:56-94`.

### 3. CLI y paquete

- `node src/cli.ts <bandeja> [--salida <archivo>]` (`src/cli.ts:10`); `parseArgs` strict. Uso inválido o `BandejaInvalida` → stderr + `process.exitCode = 1`; otros errores se relanzan (34-43). Resumen a stdout; `--salida` escribe JSON (45-55). `await main(...)` top-level (58).
- `package.json`: `"type":"module"`, scripts `test`, `start`, `typecheck`; dependencia única `postal-mime 4.2.1`; dev `typescript 7.0.2`, `@types/node 26.6.11`.
- `tsconfig.json`: `nodenext`, `noEmit`, `strict`, `erasableSyntaxOnly` (sin enums ni parameter properties), `allowImportingTsExtensions`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`. Imports con `.ts`.
- Testing patterns: `test/cli.test.ts` con `spawnSync(process.execPath, ['src/cli.ts', ...], {cwd: intake})`, verifica código/stdout/stderr; el CLI no crea base aunque haya `INTAKE_BASE` (169-182).

### 4. `leerCorreo` y `leerBandeja`

- `src/lectores/correo.ts:30-61`: `PostalMime.parse`; `remitente` = `from.address` en minúsculas (38); `recibidoEn` = `date.toISOString()` (41-42, 56); `hiloOrigen` de In-Reply-To + References (17-23, 45); `asunto` si no vacío; `cuerpo = email.text ?? ''`.
- `archivo` solo en `idOrigen: idPropio === '' ? \`eml:${archivo}\` : idPropio` (53). sha256 de adjuntos sobre bytes (`src/lectores/adjunto.ts:16-23`).
- `ErrorDeLectura` con `motivo` ∈ `eml_invalido` (32-36), `sin_remitente` (39), `sin_fecha` (41-42); el mensaje del error es solo el motivo (6-15).
- `leerBandeja` (`src/bandeja.ts:97-132`): `correo/*.eml` y luego `chat/*.json`, alfabético, sin symlinks (75-95); pasa a `leerCorreo` el nombre (`m01.eml`) (123); `intentar` captura solo `ErrorDeLectura` → `{archivo: 'correo/<nombre>', motivo}` (113-120).
- Testing patterns: `test/lectores/correo.test.ts` (`eml:m07.eml` 89-92, motivos 99-136).

### 5. Tests de escenario, privacidad, store y docs

- `test/escenario.test.ts`: `leerBandeja(DEMO)` → `procesarBandeja` → `evaluar(resultado, errores, esperado)` (13-18); 19 mensajes, error `chat/c08.json autor_desconocido`; 12 pedidos, 7 fusiones, 1 posible duplicado, 10 derivaciones (42-78); contra `esperado.json` sin diferencias (80-95). `evaluar` cruza por `idOrigen` (`src/evaluar.ts:11-17`).
- `test/privacidad.test.ts`: `cadenasSensibles` (23-54) = asuntos, líneas de cuerpo >12 caracteres, nombres de adjuntos, valores de `campos`, crudo de c08, base64 de chats y líneas base64 de los `.eml`; CA-22 (56-82) sobre resultado y `resumen()`; CA-S18 (84-114) sobre filas SQLite.
- `test/store.e2e.test.ts`: referencia `JSON.stringify(procesarBandeja(mensajes))` (19); tandas únicas, reprocesadas, partidas.
- `test/docs.test.ts`: `.gitignore` (4-9) y README menciona `INTAKE_BASE` y la API (11-17).
- `test/ayudas.ts`: `mensaje(parcial)` (3-18), `eml(cabeceras, cuerpo)` con CRLF (20-23).

### 6. Gmail: sincronización incremental

- `GET https://gmail.googleapis.com/gmail/v1/users/me/profile` → `{emailAddress, messagesTotal, threadsTotal, historyId: string}` (1 unidad).
- `GET …/users/me/history?startHistoryId=&maxResults=(100 def, 500 máx)&pageToken=&labelId=&historyTypes=messageAdded` → `{history: [{id, messages, messagesAdded: [{message: {id, threadId, labelIds?}}], …}], nextPageToken?, historyId}` (2 unidades). `labelIds` no garantizado.
- `historyId` inválido/vencido → HTTP 404, hay que resincronizar completo. Disponibilidad "al menos una semana", a veces horas. Sin ejemplo publicado del cuerpo.
- `GET …/users/me/messages/{id}?format=raw` → `{id, threadId, labelIds, snippet, historyId, internalDate, sizeEstimate, raw}`; `raw` = RFC 2822 en base64url (60 unidades).
- Resincronización recomendada: `messages.list` (`q`, `labelIds`, `includeSpamTrash`, `maxResults` ≤500, `pageToken` → `{messages: [{id, threadId}], nextPageToken, resultSizeEstimate}`, 5 unidades) + `messages.get` + guardar el `historyId` más nuevo.
- Cuota: 6.000 unidades/min por usuario. Errores `{"error": {"code", "message", "errors": [{"domain", "reason"}]}}`: reintentar 429, 403 `rateLimitExceeded`/`userRateLimitExceeded`, 500/502/503/504 con backoff exponencial (1, 2, 4… s); 401 → refrescar token; 403 `dailyLimitExceeded` y `domainPolicy` no se reintentan.

### 7. OAuth 2.0 para apps de escritorio

- Auth: `https://accounts.google.com/o/oauth2/v2/auth?client_id&redirect_uri&response_type=code&scope&code_challenge&code_challenge_method=S256&state[&login_hint]`. `code_challenge = BASE64URL(SHA256(verifier))` sin padding, verifier 43–128 caracteres. Loopback `http://127.0.0.1:<puerto libre>`; OOB y esquemas propios ya no se admiten.
- Token: POST `https://oauth2.googleapis.com/token` (`client_id`, `client_secret`, `code`, `code_verifier`, `grant_type=authorization_code`, `redirect_uri`) → `{access_token, expires_in, refresh_token, scope, token_type}`. Refresh: `grant_type=refresh_token` → nuevo `access_token` sin `refresh_token`. Revocación: `https://oauth2.googleapis.com/revoke`. Errores RFC 6749 `{error, error_description}`; `invalid_grant` = refresh vencido/revocado.
- `access_type=offline` / `prompt=consent` están en la guía de servidor web; la de apps nativas dice que el refresh token vuelve siempre.
- Vencimiento del refresh token: 7 días solo para apps External en Testing; además 6 meses sin uso, cambio de contraseña (scopes de Gmail), revocación, >100 tokens por cuenta y cliente. Sin vencimiento especial documentado para Internal.
- Cloud Console: habilitar Gmail API; Google Auth platform > Branding/Audience **Internal**; Clients > **Desktop app**. Admin: Security > Access and data control > API controls ("Trust internal apps"). `gmail.readonly` es Restricted; apps internas no requieren verificación.

### 8. Paquetes npm

| Paquete | Versión | Tamaño aprox. | Paquetes que agrega |
|---|---|---|---|
| `googleapis` | 191.0.0 | ~246 MB | 45 |
| `@googleapis/gmail` | 22.1.0 | ~1,2 MB | 45 |
| `google-auth-library` | 11.3.4 | ~0,8 MB | 23 |

Node 26 trae `fetch`, `crypto` (SHA-256, randomBytes) y `http` para el loopback.

## Code References

- `intake/src/store.ts:12-20,55-62,73-100,154-250` · `intake/src/reporte.ts:4-17` · `intake/src/resumen.ts:20-64` · `intake/src/cli.ts:10-58`
- `intake/src/lectores/correo.ts:6-61` · `intake/src/bandeja.ts:75-132` · `intake/src/intake.ts:28-32,181-187`
- `intake/test/escenario.test.ts`, `intake/test/privacidad.test.ts:23-114`, `intake/test/cli.test.ts:169-190`, `intake/test/store.e2e.test.ts`, `intake/test/docs.test.ts`, `intake/test/ayudas.ts`
- `intake/README.md` § "Estado persistente (para conectores)"

## Architecture Documentation

```mermaid
flowchart LR
  B[leerBandeja .eml/.json] --> P[procesarBandeja] --> R[armarReporte] --> S[resumen → stdout]
  C[conector] -->|leerCursor / procesarNuevos| ST[(store SQLite)]
  ST -->|leerResultado / leerErroresLectura| C
```

## Open Questions

- Cuerpo exacto del 404 de `history.list` (no publicado).
- Tamaño máximo de `raw` (no documentado en la referencia).
