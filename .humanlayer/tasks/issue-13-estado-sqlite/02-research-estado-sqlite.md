---
date: 2026-12-06
git_commit: 6fefc21
branch: agent/issue-13-intake-estado-persistente-en-sqlite-y-pr-qooq
repository: ram4-dev/legales-pedidos
topic: Estado del Intake, CLI/tests y node:sqlite
type: research
tags: [intake, orquestacion, sqlite, privacidad]
status: complete
---

# Research · estado del Intake

## Research Question
Preguntas en `01-research-questions-estado-sqlite.md` (A orquestación, B CLI/tests, C node:sqlite, D docs).

## Research Methodology
Tres `rstack:factory-researcher` en paralelo (A; B+D; C con prototipos fuera del repo). Síntesis del coordinador, leyendo además `intake/src/intake.ts`, `cli.ts`, `tipos.ts`. Detalle de C con evidencia: `02c-hallazgos-sqlite.md`.

## Summary
- `procesarBandeja` (`intake/src/intake.ts:159-179`) crea un `Estado` vacío (9 campos, `:12-22`), ordena la entrada por `recibidoEn` y desempata por `idOrigen` (`:28-32`), salta `idOrigen` repetidos sin evento (`:165`) y por cada mensaje llama `asociar` con una `VistaPedido` de cada pedido (mensajes completos + hashes). Muta pedidos in situ y devuelve arrays en orden de inserción.
- Todas las fechas son strings ISO UTC; todos los tipos son JSON plano (`tipos.ts`). `DetalleEvento` es una lista cerrada con `cuerpo/asunto/adjuntos: never`.
- `cli.ts:35-42` arma `Reporte = {mensajesLeidos, erroresLectura, ...resultado, evaluacion}` inline; `resumen()` lo imprime. Orden de claves del JSON está testeado (`test/cli.test.ts`).
- `node:sqlite` (`DatabaseSync`) funciona en Node 24.23.0 sin flags ni warnings; transacciones con `exec('BEGIN'|'COMMIT'|'ROLLBACK')`, sin rollback automático. `tsc` acepta el import.
- No hay persistencia en el código ni en las specs madre (`05-spec-tecnica-intake.md:540`: "No aplica: no hay persistencia").

## Detailed Findings

### El estado de una corrida vive en `Estado` y parte es derivable
| Campo | Uso | Derivable de |
|---|---|---|
| `pedidos: Pedido[]` | asociación, resultado | — |
| `mensajesPorId: Map<idOrigen, MensajeEntrante>` | dedupe por idOrigen, `mensajesDe`, `canalDe`, reclasificar | mensajes procesados |
| `siguiente: number` | `formatearId` en `crearPedido` (`:94-105`) | `pedidos.length + 1` (sin huecos) |
| `derivados: Set<string>` | no derivar dos veces (`derivar`, `:84-90`) | `derivaciones[].pedidoId` |
| `fusiones`, `posiblesDuplicados`, `derivaciones`, `avisos`, `eventos` | resultado | arrays append-only |

Los arrays de salida solo crecen (append). Lo único que se muta es cada `Pedido` (`aplicarExistente`, `:116-157`: push a `mensajes`, `adjuntos`, `solicitantes`, cambia `tipo`, `campos`, `faltantes`, `estado`).

### La asociación lee mensajes completos de pedidos anteriores
- Hilo (`asociar.ts:9-13`): `m.hiloOrigen` contra `mensajes[].idOrigen` de cada pedido.
- ID en asunto/texto (`asociar.ts:15-22`): `VistaPedido.id` y `solicitantes`; asunto y cuerpo de `m`.
- Duplicado (`asociar.ts:24-37`, `similitud.ts:38-51`): ventana `abs(t - recibidoEn) <= 72h` contra **cualquier** mensaje del pedido (simétrica: sirve para mensajes anteriores), tipo, contraparte, Jaccard de `textoDe` (asunto + cuerpo), hashes de adjuntos. `0.5J+0.3C+0.2H`; fusión ≥0.5, revisión ≥0.35. Empate: gana el primero (`v > conf`).
- `canalDe` (`intake.ts:68-75`) lee `remitente`/`canal` de mensajes del pedido; reclasificar usa `textoDe` de todos (`:134`).
- Por lo tanto el estado persistido necesita el `MensajeEntrante` completo (asunto, cuerpo, hilo, adjuntos como metadatos + sha256) de cada mensaje procesado.

### El orden importa y hoy se resuelve con un sort de la tanda
- Sort por `recibidoEn` (string ISO) y `idOrigen` (`:28-32`, `:164`). Cada mensaje solo ve los anteriores en orden ordenado. No hay tratamiento de un mensaje con fecha anterior a otros ya procesados (el diseño asume toda la bandeja junta).
- `Aviso.en`/`EventoAuditoria.en`/`Derivacion.en` = `recibidoEn` del mensaje que los dispara (`:64-66`).
- `leerBandeja` devuelve correos y luego chats, cada carpeta alfabética, **sin ordenar por fecha** (`bandeja.ts:75-95,122-129`).

### Tipos (`intake/src/tipos.ts`)
`MensajeEntrante {canal, idOrigen, hiloOrigen: string[], remitente, recibidoEn, asunto?, cuerpo, adjuntos: Adjunto[]}` (`:12-21`); `Adjunto {nombre, tipoMime, sha256, bytes}`; `Pedido {id, tipo, solicitantes[], estado, campos: Partial<Record<CampoExtraible,string>>, faltantes[], mensajes: idOrigen[], adjuntos[]}` (`:23-32`); `Fusion`, `PosibleDuplicado`, `Derivacion`, `Aviso` (`:34-37`); `EventoAuditoria {en, actor:'intake', pedidoId, accion, detalle}` (`:50`); `ErrorLectura {archivo, motivo}` con 6 motivos (`:52-55`); `ResultadoIntake` 6 arrays (`:59-66`); `Reporte extends ResultadoIntake {mensajesLeidos, erroresLectura, evaluacion}` (`:98-102`). Único opcional relevante: `asunto?` y claves de `Campos`/`DetalleEvento`.

### CLI y resumen
- `cli.ts:35-42` arma el `Reporte` inline; `console.log(resumen(reporte))` (`:50`); `--salida` escribe `JSON.stringify(reporte, null, 2)+'\n'` (`:52-60`); `BandejaInvalida` → stderr, exit 1.
- `resumen()` (`resumen.ts:21-64`) usa `mensajesLeidos`, `erroresLectura`, `pedidos`, `fusiones.motivo`, `posiblesDuplicados`, `avisos.pedidoId`, `derivaciones.length`, `evaluacion`; no usa `eventos`.
- `idOrigen`: correo = Message-ID sin `<>` o `eml:<archivo>` (`lectores/correo.ts:44,53`); chat = `chat:<id>` (`lectores/chat.ts:109`).

### Testing patterns
- `node:test` + `node:assert/strict`; ayudas `mensaje(parcial)` y `eml()` en `test/ayudas.ts`.
- `test/escenario.test.ts`: `leerBandeja(DEMO)` → `procesarBandeja` → `evaluar`; 19 mensajes, 1 error (`c08`), 12 pedidos, 7 fusiones, 1 posible duplicado, 10 derivaciones, 6 avisos; CA-23 compara `JSON.stringify` de dos corridas (`:177-192`).
- `test/cli.test.ts`: `spawnSync(process.execPath, ['src/cli.ts', ...])`, carpetas `mkdtemp`, orden de claves del JSON, líneas exactas del resumen.
- `test/privacidad.test.ts` (CA-22): junta asuntos, líneas de cuerpo >12 chars, nombres de adjuntos, base64 y valores de campos; exige que `JSON.stringify` de eventos, avisos, erroresLectura, evaluacion y `resumen()` no contengan ninguno (`:20-97`).
- CA-22 definido en `.humanlayer/tasks/intake-recepcion/04-spec-funcional-intake.md:165-167`.

### node:sqlite (detalle y evidencia en `02c-hallazgos-sqlite.md`)
- Node local v24.23.0; `engines` pide `>=26`. `DatabaseSync` sin flags; filas con prototipo `null`; INTEGER/REAL → number, NULL → null; `get()` sin filas → `undefined`.
- En Node 24 bindear `undefined` o boolean lanza `ERR_INVALID_ARG_TYPE` (v26 los acepta).
- Transacción: excepción a mitad deja `isTransaction === true` hasta `ROLLBACK`; BEGIN anidado falla. Errores: `code ERR_SQLITE_ERROR` + `errcode`.
- Sin ExperimentalWarning en v24 (script y `node --test`). Docs actuales: release candidate desde v25.7; `Database` principal y `DatabaseSync` alias deprecado (DEP0210); @types/node 26.6.11 declara `DatabaseSync`.
- `tsconfig`: `erasableSyntaxOnly`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `strict`.

### Docs
- `docs/decisiones.md:15`: notificaciones, logs y auditoría nunca llevan contenido; `:35`: documentos solo en infraestructura aprobada; `:57`: base de datos fuera de la v1.
- `intake/README.md:31`: "todo el estado vive en memoria"; `:117-124` "Pendiente" enlaza #13, #14, #15.
- `03-design-discussion-intake.md:23,36,139-140`: estado local a `procesarBandeja`, sin base, IDs secuenciales en memoria, avisos/eventos sin contenido.

## Code References
- `intake/src/intake.ts:12-22,28-32,94-105,116-157,159-179`
- `intake/src/asociar.ts:7-37`, `intake/src/similitud.ts:9-11,38-51`
- `intake/src/cli.ts:35-60`, `intake/src/resumen.ts:21-64`, `intake/src/bandeja.ts:97-132`
- `intake/src/tipos.ts:12-102`
- `intake/test/escenario.test.ts`, `intake/test/privacidad.test.ts`, `intake/test/cli.test.ts`, `intake/test/ayudas.ts`

## Architecture Documentation
`cli.ts` → `leerBandeja` → `procesarBandeja` (único dueño del estado, en memoria) → `asociar`/`clasificar`/`extraerCampos`/`camposFaltantes` → `ResultadoIntake` → `evaluar` → `Reporte` → `resumen`.

## Open Questions
- Comportamiento de `DatabaseSync` en Node 26 (warnings DEP0210) no verificado: no hay Node 26 local.
