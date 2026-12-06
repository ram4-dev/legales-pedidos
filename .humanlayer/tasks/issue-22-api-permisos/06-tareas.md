---
task: issue-22-api-permisos
type: tareas
specs: 04-spec-funcional-api-permisos.md, 05-spec-tecnica-api-permisos.md
---

# Tareas · API de permisos

Todo se corre desde la raíz del worktree. Restricciones comunes (05 §2): TS con `erasableSyntaxOnly` y campos `#privados`, sin `enum`, `namespace`, `any` ni `TODO`, imports con `.ts`, sin dependencias de runtime y datos solo ficticios (`@empresa.test`). No se tocan `app/` (en particular `app/src/contrato/`), `intake/` ni `.github/workflows/`. Los nombres de los tests son los de la tabla 05 §8, literales. Node local v24.23.0: `npm ci` puede avisar `EBADENGINE`, y no es un error.

## Grupo A · paquete y servidor (acopladas: un solo implementador, en este orden)

A2 usa `RegistroAccesos` y `DatosAcceso`, que crea A1. A3 usa `Dependencias`, `Respuesta` y los avisos que crea A2, y además crea `test/ayudas.ts`, que A2 también usa. Comparten `test/paquete.test.ts`. Las hace el mismo implementador, con un commit al final de cada una.

### A1 · Paquete y registro de accesos
- **Archivos:** crear `api-permisos/package.json` (05 §4.1), `api-permisos/tsconfig.json` (copia de `app/tsconfig.json`), `api-permisos/.gitignore`, `api-permisos/package-lock.json` (con `cd api-permisos && npm install`, o la alternativa sin red de 05 §3), `api-permisos/src/registro.ts` (05 §4.2), `api-permisos/test/registro.test.ts` y `api-permisos/test/paquete.test.ts` (por ahora, solo los dos tests de CA-P1).
- **Estado que escribe:** los hechos `permisos:<n>` y su contador (dueño: `RegistroAccesos`).
- **CA:** CA-P1 y CA-P18.
- **Tests:** `CA-P1` (2) y `CA-P18` (6). En el de typecheck: `const f: FuenteHechos<HechoPermisos> = new RegistroAccesos();` y un `// @ts-expect-error` por cada `registrar({ pedidoId: 'P-0003', usuario: 'ana', accion: 'acceso_permitido', <extra> })` con `id`, `origen`, `en` y `cuerpo`. Para el de concurrencia: `Promise.all` de 20 `registrar` y después comparar los ids con `permisos:1`…`permisos:20`.
- **Verificación:** `cd api-permisos && npm ci && npm run typecheck && npm test`.
- **Depende de:** nada.

### A2 · Consulta: reglas, auditoría y privacidad
- **Archivos:** crear `api-permisos/src/consulta.ts` (05 §4.3), `api-permisos/src/lectura-memoria.ts` (05 §4.5), `api-permisos/test/ayudas.ts` (solo la parte sin HTTP de 05 §4.7: `RELOJ_FIJO`, `registroFijo`, `depsFicticias`, `TRAMPAS` y `lecturaTrampa`), `api-permisos/test/consulta.test.ts` y `api-permisos/test/privacidad.test.ts`.
- **Estado que escribe:** ninguno propio. Escribe en el registro de A1 a través de `registrar`, y lee las fichas con `LecturaEstado`.
- **CA:** CA-P5, CA-P7, CA-P8, CA-P9 (respuesta), CA-P12, CA-P13, CA-P15, CA-P16 y CA-P17, en la parte de la función `consultarEstado`.
- **Tests:** los de `consulta.test.ts` y `privacidad.test.ts` de 05 §8. Para CA-P8, una tabla literal `[usuario, pedido, rol, clase, claves]` con las cuatro filas de 04 CA-P8, comparada con `assert.deepEqual(Object.keys(cuerpo).sort(), claves)` y `assert.equal(rolSobre(usuarioPorId(u)!, ficha), rol)` (si `!` no está permitido por estilo, usar `assert.ok`). Para CA-P12, una lectura que rechaza con `new Error(TRAMPAS.error)`, y verificar que `avisos` es exactamente `[AVISO_LECTURA]`. Para CA-P13, `registro: { registrar: async () => { throw new Error('x'); } }` con `ana`/`P-0003`. Para CA-P15, una lectura espía que cuenta las llamadas por ID. Para CA-P16, la tabla de 04 CA-P16 contra `registroFijo()` con `leerDesde(null)`. Para CA-P17, `X-User: usuario-trampa-xyz` y `JSON.stringify(hechos)` sin ninguna `TRAMPAS` ni `@`.
- **Verificación:** `cd api-permisos && npm run typecheck && npm test`.
- **Depende de:** A1.

### A3 · Adaptador HTTP, `npm start` y reglas de fuente
- **Archivos:** crear `api-permisos/src/http.ts` (05 §4.4), `api-permisos/src/main.ts` (05 §4.6) y `api-permisos/test/http.e2e.test.ts`. Sumar a `test/ayudas.ts` la parte HTTP (`levantar`, `pedir` y `sinDate`), y a `test/paquete.test.ts` los tests de fuente `CA-P9`, `CA-P20` y `CA-P21` (05 §8, con los detalles que hay debajo de la tabla).
- **Estado que escribe:** los bytes de la respuesta (la constante del 404 es de `http.ts`).
- **CA:** CA-P4, CA-P6, CA-P10, CA-P11, CA-P14, CA-P19, CA-P20 y CA-P21, además de la parte HTTP de CA-P5, CA-P7, CA-P8, CA-P12 y CA-P16, y la parte de fuente de CA-P9.
- **Tests:** todos los de `http.e2e.test.ts` y los de fuente de `paquete.test.ts` de 05 §8. Para las comparaciones contra el 404, la referencia es `beto` en `P-9999`: hay que comparar `status`, `cuerpo` y `sinDate(crudos)` con `deepEqual`, y comprobar que hay un `date` en las dos respuestas (en `HEAD` solo `status === 404` y cuerpo vacío, porque cambia `connection`). Para CA-P10 y CA-P16, leer `registro.leerDesde` antes y después de cada request. Para CA-P4, `spawn(process.execPath, [<ruta absoluta de src/main.ts>], { env: { ...process.env, PUERTO: '0' } })`: leer la primera línea de stdout, tomar el puerto con `/http:\/\/127\.0\.0\.1:(\d+)/`, hacer la Prueba A con `pedir`, y después `kill()` y esperar `exit`. El caso inválido usa `spawnSync` con `PUERTO: 'abc'` y comprueba `status === 1` y que `stderr.trim()` sea `api-permisos: PUERTO inválido`. Para CA-P14, una lectura que devuelve `{ ...FICHAS.en_triage, falta: [1n] } as unknown as FichaEstado` y después se cambia a la normal (o un servidor distinto para la request siguiente, con la misma idea de proceso vivo). Para CA-P20, `(server.address() as AddressInfo).address === '127.0.0.1'`.
- **Verificación:** `cd api-permisos && npm run typecheck && npm test`. A mano, en otra terminal: `cd api-permisos && npm start`, y después `curl -i -H 'X-User: ana' http://127.0.0.1:8022/pedidos/P-0003/estado` (200) y `curl -i -H 'X-User: beto' http://127.0.0.1:8022/pedidos/P-0003/estado` (404).
- **Depende de:** A2.

## Grupo B · documentación y perfil (independiente)

No escribe código, estado ni interfaces del grupo A, y puede hacerse en paralelo. Usa solo nombres que ya fija la spec (`PUERTO`, 8022, `RegistroAccesos`, `FuenteHechos<HechoPermisos>`). Para correr su test necesita `api-permisos/package.json` (A1).

### B1 · Perfil, README de la API y README raíz
- **Archivos:** modificar `docs/issue-workflow.md` (05 §6.1: solo las filas `preparar`, `verificar` y `probar la PR`, conservando el bloque actual y sumando el de `api-permisos`), reemplazar `api-permisos/README.md` (05 §6.2) y modificar la fila «API de permisos» del `README.md` raíz (05 §6.3). Crear `api-permisos/test/docs.test.ts`.
- **Estado que escribe:** el perfil rstack que leen los workers (compartido con #24, que va a sumar `front/`).
- **CA:** CA-P2 y CA-P3.
- **Tests:** `CA-P2`: en cada fila (con el helper `fila` de `app/test/contrato/docs.test.ts`, copiado acá, no importado), busca el bloque actual literal con sus backticks (las tres cadenas de `CA-C2`) y el bloque nuevo literal: `` '`cd api-permisos && npm ci`' ``, `` '`cd api-permisos && npm run typecheck && npm test`' `` y `` '`(cd api-permisos && npm ci && npm test)`' ``. `CA-P3`, README de la API: incluye `npm start`, `PUERTO`, `8022`, `P-0003`, `P-9999`, `` `ana` ``, `` `beto` ``, `X-User`, `FuenteHechos<HechoPermisos>`, `leerDesde`, `cursor_invalido` y `127.0.0.1`, y no cumple `/P-001\b/` ni incluye `## Pendiente`. `CA-P3`, README raíz: la línea que empieza con `| API de permisos |` incluye `cd api-permisos && npm start` y no incluye `pendiente`.
- **Verificación:** `cd api-permisos && npm test` (con A1 hecho) y `cd app && npm test`, porque `CA-C2` y `CA-C3` de `app/` tienen que seguir pasando sin tocarlos. Revisar a ojo que la tabla del perfil sigue teniendo dos columnas por fila.
- **Depende de:** A1, solo para correr el test.

## V · Verificación final (después de A3 y B1)

- **CA:** CA-P22, y todo lo anterior junto.
- **Comandos** (desde la raíz, en este orden; todos tienen que terminar con código 0 salvo donde se indica):
  ```bash
  # preparar
  (cd intake && npm ci && cd ../app && npm ci) && (cd api-permisos && npm ci)
  # verificar
  (cd intake && npm run typecheck && npm test && cd ../app && npm run typecheck && npm test) && (cd api-permisos && npm run typecheck && npm test)
  (cd intake && npm start)                                   # de punta a punta, mismo reporte que en main
  # probar la PR (sin gh pr checkout)
  (cd intake && npm ci && npm test && npm start) && (cd app && npm ci && npm test) && (cd api-permisos && npm ci && npm test)
  # límites
  git diff --name-only main -- app/ intake/ .github/         # sin salida
  git status --porcelain -- app/ intake/ .github/            # sin salida
  grep -rnwE 'any|TODO|enum|namespace' api-permisos/src      # sin salida (exit 1)
  grep -rnE '@[a-z0-9.-]+\.[a-z]+' api-permisos/src api-permisos/test | grep -v '@empresa\.test'   # sin salida (exit 1)
  grep -rhoE "CA-P[0-9]+" api-permisos/test | sort -uV        # CA-P1 … CA-P21 (CA-P22 no tiene test propio)
  ```
- **De punta a punta, a mano:** `cd api-permisos && npm start` en una terminal. En otra, la Prueba A y la Prueba B con `curl -i` (05 §6.2) y `curl -i -H 'X-User: beto' http://127.0.0.1:8022/pedidos/P-9999/estado`: la B y esta última son idénticas salvo `Date`. Después, Ctrl-C.
- **Además:** confirmar en `git diff main --stat` que solo cambian `api-permisos/**`, `docs/issue-workflow.md` y `README.md`, aparte de `.humanlayer/`.
- **Depende de:** A1, A2, A3 y B1.

## Cobertura

| CA | Tarea |
|---|---|
| CA-P1 | A1 |
| CA-P2, CA-P3 | B1 |
| CA-P4 | A3 |
| CA-P5, CA-P7, CA-P8 | A2 (consulta) y A3 (HTTP) |
| CA-P6 | A3 |
| CA-P9 | A2 (respuesta) y A3 (fuente) |
| CA-P10, CA-P11 | A3 |
| CA-P12 | A2 (consulta) y A3 (HTTP) |
| CA-P13 | A2 |
| CA-P14 | A3 |
| CA-P15 | A2 |
| CA-P16 | A2 (consulta) y A3 (HTTP) |
| CA-P17 | A2 |
| CA-P18 | A1 |
| CA-P19, CA-P20, CA-P21 | A3 |
| CA-P22 | V |

Ningún CA queda sin tarea.
