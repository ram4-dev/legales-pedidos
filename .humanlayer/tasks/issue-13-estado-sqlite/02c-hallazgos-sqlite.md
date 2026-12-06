# 02c · Hallazgos C (preguntas 6 y 7): node:sqlite y entorno

Prototipos descartables en el scratchpad de la sesión (`.../scratchpad/p.mjs`, `q.mjs`, `t.test.mjs`, `tmp-sqlite.mts`), fuera del repo. Node local v24.23.0.

## P7 · Configuración
- `intake/package.json`: `"type": "module"`, `"engines": { "node": ">=26" }`, test = `node --test 'test/**/*.test.ts'`, start = `node src/cli.ts ...` (TS directo, sin build), typecheck = `tsc --noEmit`. devDeps: typescript 7.0.2, @types/node 26.6.11. Dep runtime: postal-mime 4.2.1.
- `intake/tsconfig.json`: target esnext, module/moduleResolution nodenext, noEmit, strict, `erasableSyntaxOnly: true`, `allowImportingTsExtensions: true`, `verbatimModuleSyntax: true`, `noUncheckedIndexedAccess: true`, skipLibCheck, types ["node"], include src y test.
- Local corre Node 24.23.0 (engines pide >=26; npm no bloquea por defecto, sin `engine-strict` verificado).

## P6 · node:sqlite en Node 24.23.0 (verificado)
- `import { DatabaseSync } from 'node:sqlite'` funciona sin flags. `:memory:` y archivo OK. Métodos de prototipo: open, close, prepare, exec, function, createTagStore, location, aggregate, createSession, applyChangeset, loadExtension, serialize, deserialize, setAuthorizer, etc. (`isTransaction` es getter).
- `run()` devuelve `{ changes: 1, lastInsertRowid: 1 }` (numbers). Parámetros posicionales (`?`) y nombrados (`{$n:'x'}`) OK.
- `get()` devuelve `[Object: null prototype] { id: 1, n: 'a', r: 1.5, b: null, ... }`; `Object.getPrototypeOf(row) === null`. Sin filas: `get()` -> `undefined`; `all()` -> `[]`. INTEGER -> number, REAL -> number, NULL -> null.
- INTEGER fuera de rango seguro: `get()` lanza `ERR_OUT_OF_RANGE` ("Value is too large to be represented as a JavaScript number"). Con `stmt.setReadBigInts(true)` (devuelve undefined, no encadenable) devuelve `9007199254740993n`. Escribir bigint OK.
- Binding en Node 24: `undefined` y `true` lanzan `ERR_INVALID_ARG_TYPE` ("Provided value cannot be bound to SQLite parameter 1."). Aceptados: null, number, bigint, string, ArrayBufferView. (Docs v26: booleans y undefined->NULL se aceptan desde v26.8.0 / v26.10.0; ver docs.)
- Errores: SQL inválido en `prepare` -> `code ERR_SQLITE_ERROR`, `errcode 1`, mensaje "no such table: nope". UNIQUE -> `ERR_SQLITE_ERROR`, `errcode 1555`, `errstr "constraint failed"`. Usar db cerrada -> `ERR_INVALID_STATE` "database is not open".
- Transacciones: no hay API propia; se usa `db.exec('BEGIN')` / `COMMIT` / `ROLLBACK`. `db.isTransaction` (boolean): false -> true tras BEGIN. Excepción JS a mitad (entre BEGIN y COMMIT): la transacción sigue abierta (`still true`) hasta ROLLBACK explícito; tras `ROLLBACK` el insert no persiste (count 0); tras BEGIN/INSERT/COMMIT, count 1. BEGIN anidado -> `ERR_SQLITE_ERROR` "cannot start a transaction within a transaction". No hay rollback automático.
- ExperimentalWarning: en v24.23.0 NO se emitió nada en stderr (script con `:memory:` y archivo: stderr vacío; `node --test` sobre un test que importa y abre DatabaseSync: stderr vacío, 0 coincidencias de "warn"/"experimental"). Sin flag requerido (`--experimental-sqlite` ya existe en allowedNodeEnvironmentFlags pero no hace falta). No se verificó en Node 26 (no disponible localmente).
- Typecheck: `tsc --noEmit` (7.0.2) con tsconfig temporal fuera del repo que extiende el del proyecto y usa @types/node 26.6.11, archivo `.mts` con `import { DatabaseSync } from 'node:sqlite'`, prepare().get() y `db.isTransaction`: rc=0. (Con `.ts` fuera del repo falló TS1295 solo porque no hay package.json type=module allí; no es del repo.) `node --experimental-strip-types tmp-sqlite.mts` imprime `1 false`.
- `@types/node/sqlite.d.ts` (26.6.11) declara `class DatabaseSync` (línea 253); los tipos de fila son `Record<string, SQLOutputValue>` (con `noUncheckedIndexedAccess` el acceso da `| undefined`; el prototipo null no se refleja en el tipo).
- `git status` del repo no cambió por las pruebas (solo el directorio de la tarea sin trackear).

## Docs oficiales (nodejs.org/api/sqlite.html, versión actual)
- Stability 1.2 Release candidate (desde v25.7.0). Historia: v22.5.0 añadido; v22.13.0/v23.4.0 sin flag pero experimental; v25.7.0 release candidate.
- En la doc actual `Database` es la clase principal y `DatabaseSync` es alias deprecado (DEP0210); `StatementSync` -> `Statement` (DEP0211). En Node 24.23.0 solo se probó `DatabaseSync`; @types/node 26.6.11 solo declara `DatabaseSync` (no verifiqué `Database` en los tipos más allá del grep).
- Añadidos: `isTransaction` v24.0.0/v22.16.0; `isOpen` v23.11.0; `createTagStore` v24.9.0; `serialize/deserialize` v26.1.0; `limits` v25.8.0; `createModule` v26.11.0; `setAuthorizer` v24.10.0.
- Binding de tipos nuevos: booleans desde v26.8.0, undefined->NULL desde v26.10.0 (según página; difiere de lo observado en 24).
- No encontrado en lo leído de la página: sección de transacciones con BEGIN/COMMIT/ROLLBACK ni texto sobre ExperimentalWarning (la página trae ~16k caracteres finales leídos parcialmente).
- Links: https://nodejs.org/api/sqlite.html ; https://nodejs.org/api/sqlite.html#class-databasesync ; https://nodejs.org/api/sqlite.html#databaseistransaction ; https://nodejs.org/api/sqlite.html#statementsetreadbigintsenabled

## Cómo se testea hoy
- Tests en `intake/test/*.test.ts` con `node --test`; no hay tests de SQLite ni uso de `node:sqlite` en `src` (no encontrado).
