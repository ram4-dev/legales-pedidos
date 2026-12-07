# Research A: intake/ y rutas (síntesis del coordinador)

## A1. Contenido
- `intake/`: .gitignore, README.md, package.json, package-lock.json, tsconfig.json, `fixtures/bandeja-demo/` (chat/c01..c08.json, correo/m01..m12.eml, directorio.json, esperado.json), `src/` (26 .ts: asociar, autorizar-gmail, bandeja, base, clasificar, cli, errores, evaluar, extraer, hechos, intake, normalizar, recibir, reporte, resumen, rutas, similitud, store, tipos, validar; `fuentes/` credenciales, gmail-avisos, gmail-http, gmail, oauth; `lectores/` adjunto, chat, correo), `test/` (40 .ts: helpers ayudas, buzon-falso, suscriptor-falso, vuelta-de-prueba; un test por módulo, e2e varios, docs.test, privacidad.test, escenario.test; `test/lectores/` 3).
- Scripts: test `node --test 'test/**/*.test.ts'`; start `node src/cli.ts fixtures/bandeja-demo`; recibir `node src/recibir.ts`; autorizar-gmail `node src/autorizar-gmail.ts`; typecheck `tsc --noEmit`. deps: postal-mime 4.2.1; dev: typescript 7.0.2, @types/node 26.6.11. tsconfig include ["src","test"].

## A2. rutas.ts
- 9 líneas, exporta `dentroDelRepo(rutaReal)`. `rutas.ts:7`: `realpathSync(fileURLToPath(new URL('../../', import.meta.url)))` = padre de intake/ (raíz del repo). `:8`: `rutaReal === raiz || rutaReal.startsWith(raiz + sep)`.
- Usos: `store.ts:66` (abrirStore; lanza RutaBaseInvalida antes del openSync `:69`), `fuentes/credenciales.ts:42`, `:50` (leerArchivo; CredencialesInvalidas), `:126` (comprobarDestino).
- Tests con rutas relativas a la raíz: `test/rutas.test.ts:10` (misma expresión `'../../'`), `:12` `join(raiz,'intake','x.json')`, `:14` `raiz + '-otro'`, `:19-23` lee `../src/store.ts` y `../src/fuentes/credenciales.ts`, exige `dentroDelRepo` e import de `rutas.ts` y que NO contengan `new URL('../../'` ni `raiz + sep`. `test/store.test.ts:54` symlink a `../test`; `:56` `../estado.sqlite` (intake/); `:57` `new URL('../../', ...)`+`estado-raiz.sqlite` (raíz); `:68` `../colgante-${pid}.sqlite`; `:82` único `process.cwd()`. `test/credenciales.test.ts:16` `DENTRO = ../credenciales-prueba.json` (usado :77, :119); `:81` symlink a `../package.json`. `test/autorizar-gmail.test.ts:99` `../gmail-prueba.json`. `test/privacidad.test.ts:203` rutas.ts sin console.; `:240-241` rutas.test.ts solo @empresa.test.

## A3. Paths relativos a intake/
- `INTAKE = new URL('..', import.meta.url)` en cli.test:12, reporte.test:12, recibir.test:18, autorizar-gmail.test:12, privacidad.test:187,272,370,396 (var `intake`), tipos.test:37 (`aqui`).
- Demo `new URL('../fixtures/bandeja-demo', import.meta.url)`: base.test:11, escenario.test:11, gmail-avisos.e2e:19, gmail.e2e:16, hechos.e2e:7, privacidad.test:26, store.e2e:14; `test/buzon-falso.ts:157` `../fixtures/bandeja-demo/correo/`.
- Desde INTAKE: cli.test:130,174 (`join(INTAKE,'src/cli.ts')`, fixtures); reporte.test:26,35; autorizar-gmail.test:122,131 (INTAKE/package.json, INTAKE/src). `spawnSync` con `cwd: INTAKE`: cli.test:20, reporte.test:38, recibir.test:75, autorizar-gmail.test:48 (ejecutan `src/*.ts` relativo al cwd). cli.test:116-118 `reporte-prueba-${pid}.json` en INTAKE; :174 cwd tmp.
- `src/cli.ts:49` `resolve(args.salida)` contra cwd. bandeja.ts:42,57,62 lee directorio.json y esperado.json dentro de la ruta recibida. cli/recibir/autorizar-gmail sin rutas por defecto (README:166). No hay `.env`; base y credenciales por `INTAKE_BASE`, `GMAIL_CREDENCIALES`, `--base`, `--credenciales`.
- `test/docs.test.ts:5` lee `../README.md` y `../../.gitignore` (raíz). `tipos.test.ts:40,46,51,97` lee src/tipos.ts, .gitignore, package-lock.json desde `aqui`. `privacidad.test.ts:402-410` fija deps, devDeps, engines y `:404` deepEqual de scripts (start `node src/cli.ts fixtures/bandeja-demo`). `regex-seguras.test.ts:16`, `hechos.test.ts:298` leen ../src/.

## A4. Imports
- A `app/src/contrato/` (12 líneas, 5 archivos), todos `../../app/src/contrato/`: `src/store.ts:6-7`, `src/tipos.ts:1-2` (import type y export type from), `src/hechos.ts:1-3`, `test/tipos.test.ts:85`, `test/hechos.test.ts:7-9`. `test/tipos.test.ts:97` exige con regex `from '../../app/src/contrato/vocabulario.ts'` en src/tipos.ts.
- Externo: solo `postal-mime` en `src/lectores/correo.ts:1-2`. node:*: test, assert/strict, fs, fs/promises, path, url, os, crypto, sqlite, child_process, util, timers/promises, http, net.

## A5. .gitignore
- intake: `node_modules/`, `reporte.json`, `reporte-prueba-*.json`. app: `node_modules/`. Raíz: .DS_Store, __pycache__/, docs/diagrama/legales-circuito.html, .codegraph/, `*.sqlite`, `*.sqlite-*`, `*.db`, `*.db-*` (exigidos por intake/test/docs.test.ts:7-12). tipos.test.ts:45-48 cubre .gitignore de intake.
