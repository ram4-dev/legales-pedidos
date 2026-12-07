---
task: issue-32-api-permisos-servicio
type: tareas
specs: 04-spec-funcional-api-permisos-servicio.md, 05-spec-tecnica-api-permisos-servicio.md
---

# Tareas · API de permisos como servicio propio

> **Estado:** los grupos A y B y la verificación V ya están hechos (ver `07-progreso.md`). Lo pendiente es el **grupo C** (firma HMAC por pedido, Q3 del 03), al final de este archivo. Desde #35 el Intake vive en `app/src/intake`: no existe la carpeta `intake/`, y su suite corre con la de `app/`.

Todo se corre desde la raíz del worktree. Restricciones comunes (05 §2): TS con `erasableSyntaxOnly`, sin `enum`, `namespace`, `any` ni `TODO`; en `app/src/contrato/` tampoco la palabra `boolean`, ni en comentarios. Imports con `.ts`. `api-permisos/src/` importa solo `node:*`, `./<x>.ts` y `../../app/src/contrato/index.ts`. Sin `dependencies`. Datos solo ficticios (`@empresa.test`, cadenas trampa). **No se tocan** `front/`, `README.md` raíz, `docs/issue-workflow.md`, `app/package.json` ni `app/README.md`. Los nombres de los tests son los de 05 §9, literales. Node local v24.23.0: `npm ci` puede avisar `EBADENGINE`, y no es un error.

## Grupo A · contrato de servicios y servicio HTTP (acopladas: un solo implementador, en este orden)

Todas usan la interfaz que crea A1 (`servicios.ts`: rutas, header, `DestinoInterno`, `llamarInterno`, parsers). A3 cambia `Dependencias` y `http.ts`, que A4 usa en `main.ts`. A2, A3 y A4 comparten `test/app-falso.ts`; A3 y A4 comparten `test/paquete.test.ts`; A5 usa todo lo anterior. Un commit al final de cada una.

### A1 · Contrato de servicios
- **Archivos:** crear `app/src/contrato/servicios.ts` (05 §4.1) y `app/test/contrato/servicios.test.ts`; agregar `export * from './servicios.ts';` al final de `app/src/contrato/index.ts`.
- **Estado que escribe:** ninguno en runtime. Es dueño del formato del cable: rutas, header, tiempo máximo, formas de respuesta y su validación.
- **CA:** CA-H1, CA-H2, CA-H3, CA-H4, CA-H5, CA-H6, CA-H7, CA-H8 y la parte de contrato de CA-H20.
- **Tests:** los de `app/test/contrato/servicios.test.ts` de 05 §9, con los detalles de 05 §9 (servidores mínimos locales con `node:http`, `tiempoMs: 200`, tablas de casos inválidos). No importar nada de `api-permisos/`.
- **Verificación:** `cd app && npm run typecheck && npm test` (incluye `CA-C4` y `CA-C5` sin cambios) y `cd intake && npm run typecheck && npm test` (el contrato también lo typechequean los paquetes hermanos).
- **Depende de:** nada.

### A2 · Lecturas HTTP contra app y app falso
- **Archivos:** crear `api-permisos/src/app-http.ts` (05 §4.2), `api-permisos/test/app-falso.ts` (05 §5), `api-permisos/test/app-http.test.ts` y `api-permisos/test/app-http.e2e.test.ts`.
- **Estado que escribe:** ninguno. Lee ficha y detalle de app; los avisos son constantes de `AVISOS_APP`.
- **CA:** CA-H9, CA-H10, CA-H11, CA-H12 y CA-H13.
- **Tests:** los de `app-http.test.ts` y `app-http.e2e.test.ts` de 05 §9. Reusar `depsFicticias`, `levantar`, `pedir`, `sinDate`, `TRAMPAS`, `TRAMPAS_CONTENIDO`, `DETALLE_P0004` y `contenidoFicticio` de `test/ayudas.ts` sin modificarlo; copiar el helper `igualA404` de `http.e2e.test.ts` (no exportarlo desde allí).
- **Verificación:** `cd api-permisos && npm run typecheck && npm test`.
- **Depende de:** A1.

### A3 · Endpoint interno de hechos y secreto
- **Archivos:** modificar `api-permisos/src/consulta.ts` (solo `Dependencias.interno`, 05 §4.3) y `api-permisos/src/http.ts` (05 §4.4); crear `api-permisos/test/interno.e2e.test.ts`; sumar a `api-permisos/test/paquete.test.ts` el test de fuente de CA-H19.
- **Estado que escribe:** ninguno nuevo. Expone los hechos que ya guarda `RegistroAccesos` (dueño) y escribe los bytes de la respuesta 200 del endpoint; toda denegación sigue pasando por `noEncontrado`.
- **CA:** CA-H17, CA-H18, CA-H19 y CA-H21.
- **Tests:** los de `interno.e2e.test.ts` y el `CA-H19` de `paquete.test.ts` de 05 §9 (`SECRETO_TEST` de `test/app-falso.ts`).
- **Verificación:** `cd api-permisos && npm run typecheck && npm test` y `cd front && npm run typecheck && npm test` (el front usa `crearManejador`, `Dependencias` y `RegistroAccesos`: tiene que pasar sin cambios en `front/`).
- **Depende de:** A1 (`CABECERA_SECRETO`, `RUTA_HECHOS`) y A2 (`test/app-falso.ts`).

### A4 · Entorno y `npm start` contra app
- **Archivos:** crear `api-permisos/src/entorno.ts` (05 §4.5) y `api-permisos/test/entorno.test.ts`; reescribir `api-permisos/src/main.ts` (05 §4.6); en `api-permisos/test/http.e2e.test.ts`, borrar el test `CA-P4: npm start levanta el servidor con datos ficticios, imprime la URL y responde la Prueba A` y agregar el de CA-H16 (el de `PUERTO inválido` queda igual y tiene que seguir pasando); sumar a `api-permisos/test/paquete.test.ts` el test de CA-H24.
- **Estado que escribe:** ninguno persistente. `main.ts` crea el único `RegistroAccesos` del proceso y lo pasa como `registro` y como `interno.hechos`.
- **CA:** CA-H14, CA-H15, CA-H16 y CA-H24.
- **Tests:** los de `entorno.test.ts`, el `CA-H16` de `http.e2e.test.ts` y el `CA-H24` de `paquete.test.ts` de 05 §9. `CA-P1`, `CA-P20` y `CA-P21` siguen pasando sin cambios.
- **Verificación:** `cd api-permisos && npm run typecheck && npm test`. A mano: `cd api-permisos && npm start` termina con `api-permisos: falta URL_APP` y código 1.
- **Depende de:** A2 (`lecturasHttp`, app falso) y A3 (`Dependencias.interno`).

### A5 · E2E del servicio real y privacidad del secreto
- **Archivos:** crear `api-permisos/test/servicio.e2e.test.ts`.
- **Estado que escribe:** ninguno.
- **CA:** CA-H22 y CA-H20 (parte E2E).
- **Tests:** `CA-H22` y `CA-H20` de `servicio.e2e.test.ts` (05 §9): `spawn` de `src/main.ts` contra `levantarAppFalso(SECRETO_TEST)`, las requests de 04 CA-H22 en orden, cierre del app falso y la request final; búsqueda de `SECRETO_TEST` en todas las salidas capturadas.
- **Verificación:** `cd api-permisos && npm run typecheck && npm test`.
- **Depende de:** A1, A2, A3 y A4.

## Grupo B · README de api-permisos (independiente)

No escribe código, estado ni interfaces del grupo A, y no comparte archivos con él (`docs.test.ts` y `README.md` solo los toca B1). Usa solo nombres y textos que ya fija la spec (05 §4.1, §4.2, §4.5 y §7), así que puede hacerse en paralelo.

### B1 · Levantarla con app
- **Archivos:** modificar `api-permisos/README.md` (05 §7) y sumar a `api-permisos/test/docs.test.ts` el test de CA-H23.
- **Estado que escribe:** ninguno.
- **CA:** CA-H23.
- **Tests:** `CA-H23` de `docs.test.ts` (05 §9). `CA-P2` y `CA-P3` tienen que seguir pasando sin modificarlos: conservar todas las cadenas que fija `CA-P3` (incluidas `solo en memoria` y el `curl` de `carla`).
- **Verificación:** `cd api-permisos && npm test`.
- **Depende de:** nada.

## V · Verificación final (después de A5 y B1)

- **CA:** todos juntos; en particular, los límites de CA-H24 y que el front siga sin cambios (CA-H21).
- **Comandos** (desde la raíz; todos con código 0 salvo donde se indica):
  ```bash
  (cd intake && npm run typecheck && npm test && cd ../app && npm run typecheck && npm test)
  (cd api-permisos && npm run typecheck && npm test)
  (cd front && npm run typecheck && npm test)
  git diff --name-only main -- front/ README.md docs/issue-workflow.md app/package.json app/README.md   # sin salida
  git diff --name-only main -- app/                                        # solo app/src/contrato/index.ts, app/src/contrato/servicios.ts, app/test/contrato/servicios.test.ts
  grep -rnwE 'any|TODO|enum|namespace' api-permisos/src app/src/contrato/servicios.ts   # sin salida (exit 1)
  grep -rnw 'boolean' app/src/contrato/servicios.ts                        # sin salida (exit 1)
  grep -rnE '@[a-z0-9.-]+\.[a-z]+' api-permisos/src api-permisos/test app/test/contrato/servicios.test.ts | grep -v '@empresa\.test'   # sin salida (exit 1)
  grep -rhoE "CA-H[0-9]+" api-permisos/test app/test/contrato | sort -uV   # CA-H1 … CA-H24
  ```
- **A mano** (opcional; no hay app real todavía y el app falso vive solo en los tests): `cd api-permisos && npm start` (debe terminar con `api-permisos: falta URL_APP`) y con `URL_APP=http://app.empresa.test SECRETO_SERVICIOS=s npm start` (debe terminar con `api-permisos: URL_APP inválida`).
- **Depende de:** A1–A5 y B1.

## Grupo C · Firma HMAC por pedido (Q3)

Decisión del dueño del 2026-12-07: los pedidos internos se firman con HMAC en vez de mandar el secreto. Diseño en 03 (Q3, §1b, D9 a D11, D15 y D17 a D23); comportamiento en 04 (CA marcados **(Q3)** y CA-H25 a CA-H28); firmas, archivos y tests en 05 («Cambiados por Q3», §4.1, §4.1b, §4.4, §4.5, §5, §7, §8 y §9). Mismas restricciones que arriba; además, en `app/src/contrato/` no se importa `node:crypto` (se usa el global `crypto.subtle`), y `api-permisos/src/` deja de importar `node:crypto`.

**C1, C2 y C3 están acopladas: las hace un solo implementador, en este orden.** C1 cambia la interfaz del contrato (borra `CABECERA_SECRETO`, agrega `firmarPedido`/`verificarFirma` y hace que `llamarInterno` firme), que C2 usa en `http.ts` y en el app falso, y C3 usa el app falso que deja C2. Entre C1 y C2 la suite de `api-permisos/` queda en rojo (sigue importando `CABECERA_SECRETO`): se commitea cada una, pero no se pushea hasta terminar C3. C4 es independiente.

### C1 · Firma en el contrato
- **Archivos:** `app/src/contrato/servicios.ts` (05 §4.1 y §4.1b) y `app/test/contrato/servicios.test.ts`.
- **Estado que escribe:** ninguno en runtime. Pasa a ser dueño de la regla de la firma: formato del header, texto firmado y ventana.
- **Qué hace:** agrega `CABECERA_FIRMA`, `VENTANA_FIRMA_S`, `VerificacionFirma`, `firmarPedido` y `verificarFirma`, con los privados `FORMATO_FIRMA`, `textoFirmado`, `segundosAhora`, `claveHmac`, `hex` y `bytesDeHex`. Borra `CABECERA_SECRETO`. En `llamarInterno` (05 §4.1, paso 0): firma `u.pathname + u.search` y manda solo `x-firma-servicio`; si no puede firmar, devuelve `rechazado` sin hacer el pedido. No usa la palabra `boolean`, ni en comentarios.
- **CA:** CA-H1, CA-H6, CA-H7, CA-H8, CA-H19 (contrato y versión de Node), CA-H20 (contrato), CA-H25, CA-H26, CA-H27 y CA-H28 (contrato). CA-H2 a CA-H5 siguen pasando.
- **Tests:** los de `app/test/contrato/servicios.test.ts` de 05 §9 marcados Q3, con los detalles de 05 §9 (CA-H6/H7/H8/H20/H27/H28, CA-H19 contrato, CA-H25, CA-H26). El helper `servidor` registra `firma`, `verificacion` y `crudos` en vez de `secreto`. El test puede importar `node:crypto` (`createHmac`) para CA-H25; el contrato no.
- **Verificación:** `cd app && npm run typecheck && npm test` (incluye `CA-C4` y `CA-C5`) y `cd front && npm run typecheck` (`lib: dom` con `crypto.subtle`).
- **Depende de:** nada.

### C2 · Verificación en `api-permisos` y app falso
- **Archivos:** `api-permisos/src/http.ts` (05 §4.4), `api-permisos/src/entorno.ts` (solo el comentario, 05 §4.5), `api-permisos/test/app-falso.ts` (05 §5), `api-permisos/test/interno.e2e.test.ts`, `api-permisos/test/app-http.test.ts` y `api-permisos/test/paquete.test.ts`.
- **Estado que escribe:** ninguno nuevo. Toda denegación del endpoint de hechos sigue pasando por `noEncontrado`, y no se guardan firmas vistas (D21).
- **Qué hace:** en `http.ts`, borra `secretoValido` y el import de `node:crypto`, y cambia la condición del endpoint a `req.method !== 'GET' || interno === undefined || (await verificarFirma(req.headers[CABECERA_FIRMA], interno.secreto, 'GET', url)) !== 'valida'`, con `url` = `req.url` crudo. En el app falso, verifica con `verificarFirma` y registra `Recibida { metodo, ruta, firma, verificacion, crudos }`. En `interno.e2e.test.ts`: helper `firmado`, reescribe CA-H17, CA-H18 y CA-H21, agrega «firma reusada» (CA-H17) y «55 s» (CA-H18), y borra el test de `secretoValido`. En `app-http.test.ts` (CA-H9): `r.verificacion === 'valida'` y ningún `r.crudos` contiene `SECRETO_TEST`. En `paquete.test.ts`: reescribe CA-H19 (fuente) y agrega CA-H28 (fuente).
- **CA:** CA-H9, CA-H17, CA-H18, CA-H19 (fuente), CA-H21 y CA-H28 (fuente). CA-H10, CA-H11, CA-H13 y CA-H16 siguen pasando sin cambiar sus tests (el caso «secreto incorrecto» firma con otro secreto y el app falso responde 404).
- **Verificación:** `cd api-permisos && npm run typecheck && node --test $(ls test/*.test.ts | grep -v servicio.e2e)` (`servicio.e2e` se arregla en C3) y `cd front && npm run typecheck && npm test` (sin cambios en `front/`).
- **Depende de:** C1.

### C3 · E2E del proceso real y privacidad de secreto y firmas
- **Archivos:** `api-permisos/test/servicio.e2e.test.ts`.
- **Estado que escribe:** ninguno.
- **Qué hace:** en la corrida única, las requests al endpoint de hechos van firmadas (`firmado(RUTA_HECHOS)`); «sin firma», «firma con otro secreto» y «header viejo `x-secreto-servicio`» dan el 404. Junta todas las firmas que viajaron. CA-H22: cada request del app falso con `verificacion === 'valida'`. CA-H20: ni el secreto ni ninguna firma (ni su `f`) aparecen en stdout, stderr, cuerpos, headers ni hechos. CA-H28 (nuevo test): ningún `crudos` ni `ruta` del app falso contiene el secreto ni `x-secreto-servicio`.
- **CA:** CA-H20 (E2E), CA-H22 y CA-H28 (E2E).
- **Verificación:** `cd api-permisos && npm run typecheck && npm test` (toda la suite en verde).
- **Depende de:** C1 y C2.

### C4 · README y test de docs (independiente)
- **Archivos:** `api-permisos/README.md` (05 §7) y `api-permisos/test/docs.test.ts` (CA-H23 de 05 §9).
- **Estado que escribe:** ninguno. No comparte archivos ni interfaces con C1 a C3: usa solo textos que fija 05 §7, así que puede ir en paralelo.
- **Qué hace:** cambia el párrafo de `SECRETO_SERVICIOS` y el de lo que app pide a la API por el texto de 05 §7 (la firma `x-firma-servicio: t=<unix s>,f=<hex>`, `HMAC-SHA-256`, `v1\n<MÉTODO>\n<ruta con query>\n<t>`, `60 s`, que el secreto nunca viaja, relojes y Node 26). Quita toda mención de `x-secreto-servicio`. En `docs.test.ts`, CA-H23 cambia `'x-secreto-servicio'` por las cadenas de 05 §9 y suma `!md.includes('x-secreto-servicio')`.
- **CA:** CA-H23. `CA-P2` y `CA-P3` siguen pasando sin cambios.
- **Verificación:** `cd api-permisos && node --test test/docs.test.ts`.
- **Depende de:** nada.

### VC · Verificación final del grupo C (después de C3 y C4)
```bash
(cd app && npm run typecheck && npm test)
(cd api-permisos && npm run typecheck && npm test)
(cd front && npm run typecheck && npm test)
git diff --name-only main -- front/ README.md docs/issue-workflow.md app/package.json app/README.md   # sin salida
git diff --name-only main -- app/                                         # solo app/src/contrato/index.ts, app/src/contrato/servicios.ts, app/test/contrato/servicios.test.ts
grep -rn "x-secreto-servicio\|CABECERA_SECRETO\|secretoValido" app/src api-permisos/src api-permisos/README.md   # sin salida (exit 1)
grep -rn "node:crypto" api-permisos/src app/src/contrato              # sin salida (exit 1)
grep -rnwE 'any|TODO|enum|namespace' api-permisos/src app/src/contrato/servicios.ts   # sin salida (exit 1)
grep -rnw 'boolean' app/src/contrato/servicios.ts                         # sin salida (exit 1)
grep -rnE '@[a-z0-9.-]+\.[a-z]+' api-permisos/src api-permisos/test app/test/contrato/servicios.test.ts | grep -v '@empresa\.test'   # sin salida (exit 1)
grep -rhoE "CA-H[0-9]+" api-permisos/test app/test/contrato | sort -uV | tr '\n' ' '   # CA-H1 … CA-H28
```
A mano, opcional: `cd api-permisos && npm start` sigue terminando con `api-permisos: falta URL_APP`.

## Cobertura

| CA | Tarea |
|---|---|
| CA-H1, CA-H2, CA-H3, CA-H4, CA-H5, CA-H6, CA-H7, CA-H8 | A1 |
| CA-H9, CA-H10, CA-H11, CA-H12, CA-H13 | A2 |
| CA-H14, CA-H15, CA-H16 | A4 |
| CA-H17, CA-H18, CA-H19, CA-H21 | A3 (CA-H21 también en V con la suite del front) |
| CA-H20 | A1 (contrato) y A5 (E2E) |
| CA-H22 | A5 |
| CA-H23 | B1 |
| CA-H24 | A4 (y límites en V) |
| **Q3:** CA-H1, CA-H6, CA-H7, CA-H8, CA-H19 (contrato), CA-H20 (contrato), CA-H25, CA-H26, CA-H27, CA-H28 (contrato) | C1 |
| **Q3:** CA-H9, CA-H17, CA-H18, CA-H19 (fuente), CA-H21, CA-H28 (fuente) | C2 |
| **Q3:** CA-H20 (E2E), CA-H22, CA-H28 (E2E) | C3 |
| **Q3:** CA-H23 | C4 |
| **Q3:** CA-H2, CA-H10, CA-H11, CA-H13, CA-H14, CA-H16 (texto o motivo cambiado, tests sin cambios) | C1/C2 (siguen pasando) y VC |

Ningún CA queda sin tarea.
