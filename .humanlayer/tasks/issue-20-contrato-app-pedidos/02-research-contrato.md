---
date: 2026-12-06
git_commit: fa374b5
branch: agent/issue-20-app-de-pedidos-contrato-estructura-tipos-q4cp
repository: ram4-dev/legales-pedidos
topic: Estado del Intake, dominio documentado y herramientas del repo
type: research
tags: [intake, sqlite, dominio, tooling]
status: complete
---

# Research

## Research Question
Ver `01-research-questions-contrato.md` (A: estado y eventos del Intake; B: dominio documentado; C: herramientas).

## Research Methodology
3 `rstack:factory-researcher` en paralelo (A, B, C). CodeGraph no disponible en la sesión (sin `codegraph` ni `gentle-ai`): Read/Grep. C probó imports entre carpetas en un scratchpad.

## Summary
- El Intake tiene un solo paquete (`intake/`, ESM, Node type stripping, TS 7 `strict` + `erasableSyntaxOnly` + `verbatimModuleSyntax` + `noUncheckedIndexedAccess`). No hay workspaces ni imports entre carpetas.
- El estado del Intake vive en SQLite (`node:sqlite`), con tablas por lista; cada una tiene `orden INTEGER PRIMARY KEY` (rowid por tabla, sin secuencia común). `eventos`, `derivaciones` y `avisos` guardan el objeto como `json`.
- Los únicos estados reales son `recibido` e `incompleto`. Los estados del Gestor, rutas, roles y la tabla «Qué ve cada uno» existen solo en docs y en el diagrama.
- Resultados como uniones discriminadas por `clase` (`procesado|ya_procesado|error`); errores de infraestructura como clases `Error`. Idempotencia por `id_origen UNIQUE`.

## Detailed Findings

### A1 · Tipos del Intake (`intake/src/tipos.ts`)
- `Canal = 'correo'|'chat'` (1); `TipoPedido = 'nda'|'proveedor'|'revision_documento'|'desconocido'` (2); `TipoConocido` sin `'desconocido'`; `EstadoIntake = 'recibido'|'incompleto'` (4).
- `NombreCampo` = `CampoExtraible` + `'documento_adjunto'|'tipo'` (6-8); `Campos = Partial<Record<CampoExtraible,string>>`.
- `Pedido` (23-32): `{id ('P-0001'); tipo; solicitantes: string[]; estado; campos; faltantes: NombreCampo[]; mensajes: string[]; adjuntos: Adjunto[]}`.
- `Derivacion` (36): `{pedidoId; tipo: TipoConocido; en}`. `Aviso` (37): `{pedidoId; para; canal; faltantes; texto; en}` — `texto` es generado: `Pedido ${id}: faltan datos (...)` (`intake.ts:60`).
- `EventoAuditoria` (50): `{en; actor: 'intake'; pedidoId; accion: AccionAuditoria; detalle: DetalleEvento}`. `AccionAuditoria` (39-41): `pedido_creado|mensaje_asociado|solicitante_agregado|pedido_incompleto|datos_completados|derivado_a_triage|posible_duplicado`.
- `DetalleEvento` (44-49): claves cerradas `idOrigen, canal, motivo, confianza, campos, solicitante, candidato, tipo`; `cuerpo`, `asunto`, `adjuntos` tipadas `never`. `campos` en el detalle son nombres de campo, no valores.
- Texto de mensajes: `MensajeEntrante` (12-21) `asunto?`, `cuerpo`; `Pedido.campos` guarda **valores** extraídos (contraparte, propósito, objeto, plazo).
- `ResultadoIntake` (59-66): `{pedidos, fusiones, posiblesDuplicados, derivaciones, avisos, eventos}`.

### A2 · Persistencia (`intake/src/base.ts`, `intake/src/store.ts`)
- Esquema `base.ts:24-40`: `mensajes(orden INTEGER PRIMARY KEY, id_origen TEXT NOT NULL UNIQUE, pedido_id, cantidad_palabras, json)`, `pedidos(orden PK, id UNIQUE, json)`, `derivaciones(orden PK, pedido_id UNIQUE, json)`, `fusiones|posibles_duplicados|avisos|eventos(orden INTEGER PRIMARY KEY, json TEXT NOT NULL)`, `errores_lectura(orden, archivo, motivo, UNIQUE(archivo,motivo))`, `cursores(fuente PK, valor)`.
- Orden: `orden` por tabla, lectura `ORDER BY orden` (`base.ts:68`). `en` vive dentro del JSON. Id de pedido `P-%04d` desde `orden` (`base.ts:42-44,127-130`).
- `VERSION = 2` en `PRAGMA user_version`; distinta → `BaseIncompatible` (`store.ts:86-97`).
- `procesarNuevos` usa `BEGIN IMMEDIATE … COMMIT/ROLLBACK` (`store.ts:130-140`).
- API pública `store.ts`: `VARIABLE_BASE`, `resolverRutaBase(arg, env)`, `abrirStore(ruta): Store` con `leerResultado()`, `leerErroresLectura()`, `leerCursor(fuente)`, `procesarNuevos(tanda): ResultadoEntrada[]`, `cerrar()`. `base.ts`: `ESQUEMA`, `VERSION`, `LISTAS`, `abrirBaseEnMemoria()`, `leerResultado(db, ruta)`, `class RepoSqlite implements Repo` (`agregar(lista, x)`, `fueDerivado`, …). Interfaz `Repo` en `intake.ts:17-25`.
- No existe lectura incremental ni por pedido: `leerResultado` devuelve todo.

### A3 · Errores e idempotencia
- `errores.ts:2` `errorInesperado(e)` (solo `name`/`code`). Clases `BaseIncompatible` (`base.ts:7`), `RutaBaseInvalida` (`store.ts:11`).
- Uniones por `clase`: `ResultadoEntrada` (`store.ts:18-21`), `PasoMensaje` (`intake.ts:139-141`), `Asociacion` (`tipos.ts:81-83`).
- Idempotencia: `existeMensaje(idOrigen)` → `ya_procesado` sin escribir (`intake.ts:147-149`); derivación única por pedido; `INSERT OR IGNORE` en errores; upsert de cursores.

### A4 · Testing patterns
- `node --test 'test/**/*.test.ts'`, `node:test` + `node:assert/strict`; nombres `CA-xx`.
- `test/ayudas.ts`: `mensaje(parcial)` (remitente por defecto `laura.gomez@empresa.test`), `eml()`, `enMemoria()`. Bases en memoria (`abrirBaseEnMemoria()` + `RepoSqlite`) o archivos en `mkdtempSync(tmpdir())` con `after(rmSync)` (`store.test.ts:21-24`).
- `privacidad.test.ts`: busca cadenas sensibles en salidas. `CA-S7` (`store.test.ts:161`): idempotencia sin filas nuevas.
- `fixtures/bandeja-demo`: 12 `.eml`, 8 chats, `directorio.json`, `esperado.json` (11 pedidos).

### B5 · Dominio documentado
- **Estados** (solo en el diagrama, `docs/diagrama/generar_diagrama.py:216-250`): Recibido, Incompleto, Fusionado, En triage, En plantilla, En revisión especializada, En redacción, Listo para entrega, Completado. Flechas: Recibido→En triage («datos OK»), Recibido→Fusionado, Recibido⇄Incompleto, En triage→{En plantilla «hay plantilla», En revisión especializada «complejo», En redacción «sin modelo»}, En plantilla→En revisión especializada («escala», roja), las tres rutas→Listo para entrega, Listo para entrega→Completado («entregado»). Nota: «Cada transición = evento en auditoría (quién, cuándo, de → a). «Qué falta» y «quién lo tomó» viven en el pedido».
- «Tomar», «pedir datos», «completar» no son transiciones nombradas; «pide los datos (mismo ID)» aparece en la zona del Intake (`:173`). «Escala» sí (`README.md:19`).
- **Rutas**: plantilla, redacción, revisión especializada; las decide el Triage (`docs/decisiones.md:11-12`). Una cola por ruta, sin asignación central: «cada persona toma pedidos de la cola de su tarea» (`decisiones.md:13,29`).
- **Personas de Legales** (`generar_diagrama.py:152-154`): operador/a de plantillas, redactor/a, revisor/a especializado/a (tres cajas). «Las cuatro personas se reparten entre plantillas, redacción y revisión; la proporción hay que validarla» (`decisiones.md:28`). Solicitantes: Compras y Comercial (`README.md:3`).
- **«Qué ve cada uno»** (`docs/decisiones.md:19-24`, literal):

| Rol (sobre el pedido P) | Estado | Quién lo tomó | Qué falta | Contenido | Adjuntos |
|---|---|---|---|---|---|
| Solicitante de P | ✔ | ✔ | ✔ | ✘ | ✘ |
| Otro empleado | ✘ | ✘ | ✘ | ✘ | ✘ (404) |
| Persona de Legales que tomó P | ✔ | ✔ | ✔ | ✔ | ✔ |
| Otra persona de Legales (supuesto) | ✔ | ✔ | ✔ | ✘ | ✘ |

- **API de permisos** (`api-permisos/README.md`): `GET /pedidos/{id}/estado`, identidad simulada por `X-User` (7-9); sin permiso 404 indistinguible de inexistente, niega por defecto (15-16); 200 `{id, estado, responsable, falta}` (23); cada acceso y denegación genera evento de auditoría sin contenido (17).
- **Repositorio**: existente, «una sola versión vigente por pedido y sin enlaces públicos» (`decisiones.md:9`); historial de versiones, acceso por pedido (`generar_diagrama.py:157`); el Gestor guarda el link al documento vigente (`README.md:28`).
- **Notificaciones/auditoría**: «Solo ID, estado, quién, qué acción y cuándo» (`decisiones.md:15`); notificación «ID + estado + link interno» (`generar_diagrama.py:163`); auditoría «solo agregar; quién · qué · cuándo · pedido» (`:165`).
- **Métricas** (`metricas/README.md:3-24`): completados por persona/semana, ciclo por ruta (mediana, p90), tiempo en cola, % plantilla, % incompleto, duplicados, escalamientos, accesos denegados. Pendiente: «calcular cada indicador a partir de los eventos del Gestor y de la API».
- v1 (`decisiones.md:38-58`): adentro Intake, Triage por reglas, Gestor con estados y quién tomó, repositorio, API de lectura, auditoría, notificaciones; afuera SSO, base de datos, escritura en la API, despliegue. «Una aplicación de pedidos con módulos» (`:7`).

### B6 · Datos ficticios existentes
- `legales@empresa.test`; `directorio.json`: U01 laura.gomez, U02 martin.ruiz, U03 sofia.paz, U04 diego.alvarez, U05 ana.torres (`@empresa.test`).
- `api-permisos/README.md:23-24` usa `ana` (solicitante) y `beto` (otra área) con `P-001`.

### C7/C8 · Herramientas
- `intake/tsconfig.json:1-16`: `target esnext`, `module/moduleResolution nodenext`, `noEmit`, `strict`, `erasableSyntaxOnly`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `skipLibCheck`, `types: ["node"]`, `include: ["src","test"]`.
- Node local v24.23.0, `engines >=26`; TypeScript 7.0.2. Type stripping sin flags; `enum` falla (`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`). Prohibidos `enum`, `namespace` con runtime, parameter properties, decorators; extensión `.ts` obligatoria.
- Node rechaza `.ts` bajo `node_modules`. Prueba en scratchpad: un test importa `../../otra/x.ts` y pasa; `tsc --noEmit` sigue el import y chequea el archivo hermano, pero da TS1287 si la carpeta hermana no tiene `package.json` con `"type":"module"` (lo trata como CJS con `verbatimModuleSyntax`).
- Perfil actual (`docs/issue-workflow.md:18-20`): preparar `cd intake && npm ci`; verificar `cd intake && npm run typecheck && npm test`; probar la PR con `gh pr checkout`, `npm ci`, `npm test`, `npm start`.
- `README.md:33-46` lista `docs/`, `intake/`, `api-permisos/`, `metricas/`; `api-permisos/` y `metricas/` solo tienen README.

## Code References
`intake/src/tipos.ts`, `intake/src/base.ts:24-44`, `intake/src/store.ts:11-149`, `intake/src/intake.ts:17-31,139-168`, `intake/test/ayudas.ts`, `intake/test/store.test.ts`, `docs/decisiones.md:7-67`, `docs/diagrama/generar_diagrama.py:152-261`, `api-permisos/README.md`, `metricas/README.md`, `intake/tsconfig.json`.

## Open Questions
- La cuarta persona de Legales no tiene tarea definida en docs.
- Los estados del Gestor y sus transiciones nombradas solo existen en el diagrama.
