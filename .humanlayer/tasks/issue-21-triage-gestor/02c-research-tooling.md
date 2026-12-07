---
type: research
task: issue-21-triage-gestor
questions: 5, 6
---

# Research: tooling (Q5) y persistencia (Q6)

## Summary
- Ambos paquetes: Node >=26 declarado, `node --test 'test/**/*.test.ts'` (type stripping nativo, sin flag), tsc 7.0.2. Aquí corre Node v24.23.0 y igual pasan app (84 tests) e intake (315).
- `tsconfig.json` de app e intake son idénticos (lo exige `paquete.test.ts`).
- `intake/src` ya importa `../../app/src/contrato/*` (store.ts, hechos.ts). Lo inverso (app -> intake/src) no está prohibido por ningún test ni tsconfig; lo probé en scratchpad: corre y tipa.
- Persistencia del Intake: SQLite (`node:sqlite`), tablas con JSON, una transacción `BEGIN IMMEDIATE` por tanda, idempotencia por `id_origen UNIQUE`, cursores en tabla `cursores`.

## Detailed Findings

### Q5 Runner y config
- `app/package.json` y `intake/package.json`: `"type":"module"`, `engines.node ">=26"`, scripts `test` = `node --test 'test/**/*.test.ts'`, `typecheck` = `tsc --noEmit`; devDeps typescript 7.0.2, @types/node 26.6.11 (app/package.json:1-10; intake/package.json). Intake suma `start` = `node src/cli.ts fixtures/bandeja-demo` y dependency `postal-mime 4.2.1`; app no tiene `dependencies`.
- tsconfig (ambos, líneas 1-15): target esnext, module/moduleResolution nodenext, noEmit, strict, `erasableSyntaxOnly`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, skipLibCheck, `types:["node"]`, `include:["src","test"]`. Sin `rootDir`. Los imports llevan extensión `.ts`.
- `node:sqlite` lo usa solo intake (`intake/src/base.ts:1`, `store.ts:1`; tests `hechos.test.ts:6`). app no lo usa.
- `app/test/contrato/paquete.test.ts:9-24`: package.json de app es ESM, engines >=26, sin dependencies, devDependencies iguales a las de intake; existen package-lock y `.gitignore` con `node_modules/`; `tsconfig.json` byte a byte igual al de intake. `:26-35`: README de app contiene cadenas concretas (leerDesde, cursor, decidir, `../../app/src/contrato/index.ts`, etc.).
- `app/test/contrato/reglas.test.ts:9-15` (CA-C4): cada `.ts` de `app/src/contrato/` solo importa `./[a-z]+.ts` (regex sobre `from '...'` e `import('...')`), sin `require(`. `:20-24`: index.ts re-exporta todos los archivos. `:27-33` (CA-C5): sin `any`, TODO, enum, namespace, boolean. Estas reglas solo miran `app/src/contrato/`, no `app/test/` ni otras carpetas de `app/src`.
- Tests de docs que leen markdown: `app/test/contrato/docs.test.ts:5-25` (filas de `docs/issue-workflow.md` con comandos `cd intake && ... && cd ../app && ...`); `permisos.test.ts:16` lee `docs/decisiones.md`; `intake/test/docs.test.ts:5-30` (`.gitignore` raíz con `*.sqlite`, `*.db`; README de intake con cadenas como INTAKE_BASE, abrirStore, procesarNuevos, leerCursor). Patrón: `readFileSync(new URL(rel, import.meta.url))` + `assert.ok(md.includes(...))`.
- `app/` tests: `import { test } from 'node:test'` + `assert/strict`; importan de `../../src/contrato/index.ts`; sin helpers compartidos ni fixtures en disco (los datos ficticios están en `src/contrato/ficticios.ts`). Typecheck-como-test con `@ts-expect-error` (`intake/test/tipos.test.ts:85-88`; `app/test/.../tipos.test.ts`).
- intake helpers: `intake/test/ayudas.ts:7-20` `mensaje(parcial)` (MensajeEntrante con contador, remitente laura.gomez@empresa.test), `:23` `eml()`, `:50` `enMemoria()`. También `buzon-falso.ts`, `suscriptor-falso.ts`, `vuelta-de-prueba.ts`. Fixtures: solo `intake/fixtures/bandeja-demo`.
- E2E sobre la bandeja de demo (`intake/test/hechos.e2e.test.ts:1-51`): `DEMO = fileURLToPath(new URL('../fixtures/bandeja-demo', import.meta.url))`; `const { mensajes, errores } = await leerBandeja(DEMO)` (top-level await); `const s = abrirStore(':memory:'); s.procesarNuevos({ mensajes, errores }); await s.leerDesde(null); s.cerrar()`. Verifica `h.id === 'intake:'+(i+1)`, acción/pedidoId/en igual a `leerResultado().eventos`, derivados == derivaciones, y que leer en dos tandas (mensajes ordenados por recibidoEn, idOrigen) == leer todo.
- Privacidad de claves: `intake/test/hechos.test.ts:173` ninguna clave de `CLAVES_CONTENIDO` (asunto, cuerpo, campos, adjuntos, texto, idOrigen; `app/src/contrato/hechos.ts:32`) está en el hecho; `:185` `Object.keys(h).sort()` deepEqual `CLAVES_HECHO_INTAKE[h.accion]` (hechos.ts:50). Igual en `app/test/contrato/ficticios.test.ts:60-61` para los ejemplos. `intake/test/privacidad.test.ts` (417 líneas) busca cadenas sensibles del disco en eventos, avisos, filas de la base y salida de CLI/recibir (CA-22, CA-S18, CA-G28...).
- Cruce app<->intake: `intake/src/store.ts:6-7`, `hechos.ts:1-4` e `intake/test/hechos.test.ts:7-9`, `tipos.test.ts:85` importan `../../app/src/contrato/...`. `paquete.test.ts` lee `../../../intake/package.json` (solo como archivo).
- Prueba descartable (scratchpad `.../scratchpad/x/prueba.ts`, tsconfig que extiende `app/tsconfig.json`, `package.json` `{"type":"module"}`; nada versionado tocado, `git status` limpio salvo el archivo de preguntas): importa por ruta absoluta `intake/src/bandeja.ts` y `intake/src/store.ts`, procesa la bandeja de demo en `:memory:`. `node prueba.ts` imprimió `ok 40` (40 hechos). `tsc -p` con `app/node_modules/.bin/tsc` terminó sin errores. Resuelve `postal-mime` desde `intake/node_modules` (existe localmente; `npm ci` de intake es necesario en un checkout limpio, y lo hace el perfil `preparar` en docs/issue-workflow.md).
- Qué impediría: `include:["src","test"]` no impide imports fuera de la carpeta con `tsc` (los archivos importados se tipan igual); no hay test que prohíba a `app/src` o `app/test` importar `intake`. La regla CA-C4 aplica solo a `app/src/contrato/`. Un import app->intake crearía ciclo de paquetes (intake ya depende de app/contrato), sin que haya test que lo detecte.

### Q6 Persistencia del Intake
- Esquema (`intake/src/base.ts:25-40`, `VERSION = 2` en `:12`): `mensajes(orden PK, id_origen UNIQUE, pedido_id, cantidad_palabras, json)`, `mensaje_palabras`, `pedidos(orden, id UNIQUE, json)`, `pedido_adjuntos`, `fusiones`, `posibles_duplicados`, `derivaciones(pedido_id UNIQUE)`, `avisos`, `eventos(orden, json)`, `errores_lectura(UNIQUE archivo,motivo)`, `cursores(fuente PK, valor)`. Contenido en columnas `json`; `user_version` marca versión.
- Apertura (`store.ts:49-106`): `abrirStore(ruta)`; `:memory:` permitido; archivo creado con modo 0600 (`openSync(abs,'a',0o600)`, :70); rechaza rutas dentro del repo (`dentroDelRepo`, :66) y symlinks colgantes; `resolverRutaBase` usa argumento o `INTAKE_BASE` y rechaza `:memory:` (:31-38). Base nueva: `BEGIN IMMEDIATE; ESQUEMA; PRAGMA user_version=2; COMMIT` (:93); versión distinta o tablas ajenas -> `BaseIncompatible` (:89-99).
- Transacciones: `procesarNuevos` (`store.ts:133-143`) hace `BEGIN IMMEDIATE` fuera del try (si hay otro escritor lanza SQLITE_BUSY, errcode 5, sin transacción), `COMMIT`, o `ROLLBACK` y relanza. Dentro (`#aplicar` :155-170): verifica IDs contiguos `P-%04d` (:146-152), `avanzar` (mensajes ordenados), inserta `errores_lectura` con `INSERT OR IGNORE`, upsert de cursores `ON CONFLICT(fuente) DO UPDATE`. Todo en la misma transacción, así que cursor y datos son atómicos.
- Idempotencia: `avanzar` (`intake/src/intake.ts:144-165`) devuelve `ya_procesado` si `existeMensaje(idOrigen)` (id_origen UNIQUE); `guardarPedido` es upsert por id (`base.ts` RepoSqlite); `derivaciones.pedido_id UNIQUE` + `fueDerivado` evita re-derivar; IDs de pedido por `max(orden)+1` (`siguienteId`).
- Cursores guardados: `leerCursor(fuente)` (`store.ts:128-131`) devuelve `null` si no existe; los escribe la tanda (`Tanda.cursores`). Son de las fuentes de entrada (p. ej. Gmail), distintos del cursor `intake:N` de hechos, que es el `orden` de la tabla `eventos` (`leerDesde`, :173-178; `base.ts` `eventosDesde`/`ultimoOrdenEventos`). `leerDesde` solo lee; cursor inválido o mayor al último orden -> `{clase:'cursor_invalido'}`.
- Concurrencia: un solo escritor a la vez (BEGIN IMMEDIATE); el lector no abre transacción de escritura. Sin pool ni reintentos en el store. Mensajes fuera de orden: se procesan contra lo guardado (CA-S11, store.test.ts:223-255).
- Memoria para tests: `abrirStore(':memory:')` (store.ts:50), `abrirBaseEnMemoria()` (base.ts:46-50) y `procesarBandeja(mensajes)` (intake.ts:168-178, usa `BEGIN`/`COMMIT` simple y base en memoria que se descarta). `enMemoria()` en `intake/test/ayudas.ts:50` es un doble de las consultas de asociación, sin SQL. En `app/`: LecturaEstado en memoria sobre FICHAS en tests (nombre de test CA-C31); no hay persistencia en app.
- Tests de persistencia: `intake/test/store.test.ts` (CA-S1..S15: contigüidad de IDs, reabrir, ya_procesado, cursores, rollback por excepción CA-S14 :295, escritor concurrente CA-S15 :313) y `store.e2e.test.ts:118` (TRIGGER que falla para probar rollback). `hechos.test.ts:~80` verifica que `leerDesde` no escribe (volcado de tablas y user_version=2).

## Testing patterns
node:test + assert/strict; fixtures como código (`mensaje()`, `eml()`); bases `:memory:` o archivo en `mkdtempSync(tmpdir())` con limpieza `after`; E2E sobre `intake/fixtures/bandeja-demo`; tests de docs/reglas por regex y `includes` sobre fuentes y markdown.

## Code References
- intake/src/store.ts:49-183; intake/src/base.ts:25-50,130-201; intake/src/intake.ts:144-178; intake/src/hechos.ts:28-67
- intake/test/hechos.e2e.test.ts:1-51; intake/test/hechos.test.ts:173,185; intake/test/ayudas.ts
- app/test/contrato/paquete.test.ts, reglas.test.ts, docs.test.ts; app/tsconfig.json; intake/tsconfig.json

## Open Questions
- No encontrado: test o regla que prohíba imports de `intake/src` desde `app/` fuera de `app/src/contrato/`.
- Verificado solo en Node v24.23.0 (engines pide >=26); no probé Node 26.
