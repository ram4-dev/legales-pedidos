---
task: issue-34-permisos-unica-decide
type: tareas
specs: 04-spec-funcional-permisos-unica-decide.md, 05-spec-tecnica-permisos-unica-decide.md
---

# Tareas · API de permisos, única que decide

Todo se corre desde la raíz del worktree. Restricciones comunes (05 §2): TS sin `enum`, `namespace`, `any` ni `TODO`; en `app/src/contrato/` tampoco la palabra `boolean`, ni en comentarios (CA-C5); en `app/src/servidor/` la cadena `.campos`/`.adjuntos` solo en `ficha.ts` (CA-F33). Imports con `.ts`. `api-permisos/src/` importa solo `node:*`, `./<x>.ts` y `../../app/src/contrato/index.ts`. `front/` no importa nada de app ni de api-permisos. Datos solo ficticios (`@empresa.test`, cadenas trampa); nada de contenido de pedidos a servicios externos. No se tocan `.github/workflows/`, `front/src/`, `api-permisos/src/consulta.ts`, `app/package.json` ni `api-permisos/package.json`. Los nombres de los tests son los de 05 §10, literales. Node local v24.23.0: `npm ci` puede avisar `EBADENGINE`, y no es un error. Un commit al final de cada tarea.

## Agrupación por implementador

| Grupo | Tareas | Por qué |
|---|---|---|
| **A** (un implementador, en este orden) | A1 → A2 → A3 → A4 → A5 → A6 → A7 | Acopladas: todas escriben o usan interfaces del contrato que crea o cambia una anterior (`DecisionVisible`, `Acceso`, `ResultadoAcceso` de A1; `HechoPermisos`/`DatosHechoPermisos` de A2, que también cambia `registro.ts`; firma v2 y `llamarInterno` con cuerpo de A3; consultas y `DecisorPermisos` de A4, que usan A5 y A6; A6 cambia `OpcionesServidor`, `OpcionesCircuito` y `app/test/servidor/ayudas.ts`, que usa A7; A7 necesita los endpoints de A5 para el proceso real). |
| **B** (independiente) | B1 | Solo docs y sus tests de docs; usa nombres y textos que ya fija 05 §7 y §4. No comparte archivos con A. |
| **C** (independiente) | C1 | Un test del front sobre el proxy, que ya responde 404 a `/interno/*`; no comparte archivos ni interfaces con A ni B. |

V va al final, después de A7, B1 y C1.

## Grupo A · contrato, api-permisos y app (acopladas: un solo implementador, en orden)

### A1 · Reglas nuevas en el contrato
- **Archivos:** `app/src/contrato/permisos.ts` (05 §4.1); `app/test/contrato/permisos.test.ts`.
- **Estado que escribe:** ninguno en runtime. Crea `ACCESOS`, `Acceso`, `RESULTADOS_ACCESO`, `ResultadoAcceso`, `DecisionVisible`, `decidirVisibles`, `puedeAcceder`.
- **CA:** CA-U1, CA-U2, CA-U3.
- **Tests que escribe:** los tres `CA-U1`, `CA-U2`, `CA-U3` de `permisos.test.ts` (05 §10 y «Detalles»).
- **Verificación:** `cd app && npm run typecheck && node --test test/contrato/permisos.test.ts test/contrato/reglas.test.ts`.
- **Terminado cuando:** los tres tests pasan, `CA-C4`, `CA-C5`, `CA-C27` a `CA-C29` y `CA-F5` siguen pasando sin tocarlos.
- **Depende de:** nada.

### A2 · Hecho `listado` y sus consumidores
- **Archivos:** `app/src/contrato/hechos.ts` (05 §4.2); en `app/src/contrato/servicios.ts` solo `hechoPermisos` y `ACCIONES_ACCESO` (05 §4.3, último punto); `app/src/lectura/index.ts`, `app/src/auditoria/index.ts`, `app/src/metricas/index.ts` (05 §4.8); `api-permisos/src/registro.ts` (05 §4.7). Tests: crear `app/test/contrato/consultas.test.ts` con CA-U10; sumar a `app/test/lectura/lectura.test.ts`, `app/test/auditoria/auditoria.test.ts`, `app/test/metricas/metricas.test.ts` y `api-permisos/test/registro.test.ts`.
- **Estado que escribe:** cambia la forma de `HechoPermisos` (dueño: el contrato) y lo que guarda `RegistroAccesos` (dueño de los hechos). Auditoría y Métricas cambian cómo procesan el hecho.
- **CA:** CA-U10, CA-U26, CA-U16 (la parte de `registro.ts`).
- **Tests que escribe:** `CA-U10` (`consultas.test.ts`), los tres `CA-U26` y el `CA-U16` de `registro.test.ts` (05 §10).
- **Verificación:** `cd app && npm run typecheck && npm test` y `cd api-permisos && npm run typecheck && npm test`.
- **Terminado cuando:** las dos suites pasan; `CA-H5`, `CA-N18`, `CA-P17` y `CA-P18` (con sus `@ts-expect-error`) siguen sin cambios.
- **Depende de:** A1 (mismo implementador; no usa sus tipos, pero toca el mismo contrato).

### A3 · Firma v2 y `llamarInterno` con cuerpo
- **Archivos:** `app/src/contrato/servicios.ts` (05 §4.4: `textoFirmado` con hash, `hashDe`, `firmarConCuerpo`, `verificarFirmaConCuerpo`, `llamarInterno(d, ruta, cuerpo?)`); `app/test/contrato/consultas.test.ts`.
- **Estado que escribe:** ninguno. Es dueño del formato de la firma v2.
- **CA:** CA-U7, CA-U8.
- **Tests que escribe:** los tres `CA-U7` y el `CA-U8` (05 §10 y «Detalles»: tabla tipo CA-H26, referencia con `createHmac`/`createHash`, servidor `node:http` real con cuerpo con «ñ» y «é»).
- **Verificación:** `cd app && npm run typecheck && node --test test/contrato/consultas.test.ts test/contrato/servicios.test.ts test/contrato/reglas.test.ts` y `cd api-permisos && npm run typecheck && npm test`.
- **Terminado cuando:** pasan; `CA-H6`, `CA-H7`, `CA-H19`, `CA-H25`, `CA-H26`, `CA-H27` siguen sin cambios.
- **Depende de:** A2.

### A4 · Consultas, validadores y `decisorHttp`
- **Archivos:** `app/src/contrato/servicios.ts` (05 §4.3: `RUTA_VISIBLES`, `RUTA_ACCESO`, `TOPE_CONSULTA`, `AVISO_DECISOR`, `ConsultaVisibles`, `ConsultaAcceso`, `RespuestaVisibles`, `RespuestaAcceso`, `consultaVisibles`, `consultaAcceso`, `respuestaVisibles`, `respuestaAcceso`, `DecisorPermisos`, `decisorHttp`); `app/test/contrato/consultas.test.ts`.
- **Estado que escribe:** ninguno en runtime. Crea la interfaz `DecisorPermisos`, único dueño de «falla o fuera de contrato = negar».
- **CA:** CA-U4, CA-U5, CA-U6, CA-U9.
- **Tests que escribe:** los dos `CA-U4`, `CA-U5`, los dos `CA-U6` y `CA-U9` (05 §10).
- **Verificación:** `cd app && npm run typecheck && node --test test/contrato/*.test.ts`.
- **Terminado cuando:** pasan, `CA-C4`/`CA-C5` siguen y `grep -nw boolean app/src/contrato/*.ts` no encuentra nada.
- **Depende de:** A1 (tipos de reglas) y A3 (`llamarInterno` con cuerpo).

### A5 · Endpoints internos de api-permisos
- **Archivos:** crear `api-permisos/src/cuerpo.ts` (05 §4.5) y `api-permisos/src/decision.ts` (05 §4.6); modificar `api-permisos/src/http.ts` (05 §4.11, en ese orden de pasos) y `api-permisos/test/ayudas.ts` (`Pedido.cuerpo`, 05 §3). Tests: crear `api-permisos/test/consultas.e2e.test.ts` (ayudas locales de 05 §5.3) y `api-permisos/test/decision.test.ts`; sumar a `api-permisos/test/privacidad.test.ts` y `api-permisos/test/paquete.test.ts`.
- **Estado que escribe:** hechos nuevos en `RegistroAccesos` (un `listado` por lote, un hecho de acceso por consulta puntual); los bytes de la respuesta 200. Toda denegación pasa por `noEncontrado`.
- **CA:** CA-U11, CA-U12, CA-U13, CA-U14, CA-U15, CA-U16 (HTTP y unidad), CA-U17, CA-U18.
- **Tests que escribe:** los de `consultas.e2e.test.ts`, `decision.test.ts`, el `CA-U14` de `privacidad.test.ts` y el `CA-U12` de `paquete.test.ts` (05 §10).
- **Verificación:** `cd api-permisos && npm run typecheck && npm test`.
- **Terminado cuando:** la suite pasa entera, incluidos `CA-P21`, `CA-H17` a `CA-H21` y los GET públicos sin cambios.
- **Depende de:** A2 (`registrar` con `listado`) y A4 (validadores, rutas, tope, firma).

### A6 · app usa el decisor
- **Archivos:** `app/src/servidor/circuito.ts` (05 §4.9), `app/src/servidor/http.ts` y `app/src/servidor/main.ts` (05 §4.10), `app/src/contrato/documentos.ts` (solo el comentario de la línea 21); `app/test/servidor/ayudas.ts` (05 §5.1); en `app/test/servidor/cola.test.ts`, pasar `decisor: decisorHttp({ url: urlPermisos, secreto })` al `iniciar` del test existente (sin cambiar lo que espera); en `app/test/servidor/privacidad.test.ts`, sumar `'cantidad'` a la lista de claves de las líneas 118-122; en `app/test/servidor/reglas.test.ts`, sumar `/\bdecisor\b/` al test de tramos y agregar `CA-U28` y el `CA-U29` de fuente de `main.ts`.
- **Estado que escribe:** ninguno nuevo; cambia **cuándo** se lee el estado del circuito (una foto por uso en un tramo `enSerie`) y quién decide (el decisor). Cambia las interfaces `OpcionesCircuito`, `OpcionesServidor` y las ayudas de test.
- **CA:** CA-U27 (fuente), CA-U28, CA-U29 (fuente), y deja verdes las suites de CA-U30.
- **Tests que escribe:** `CA-U28`, `CA-U29: main.ts arma el decisor…` y el cambio del test de tramos (05 §10).
- **Verificación:** `cd app && npm run typecheck && npm test` y `cd front && npm run typecheck && npm test` (el E2E levanta los tres servicios y ahora el tablero pasa por permisos).
- **Terminado cuando:** las dos suites pasan sin cambiar ninguna expectativa salvo `cantidad` en `privacidad.test.ts`; `grep -rnwE 'camposVisibles|rolSobre|QUE_VE|decidirVisibles|puedeAcceder' app/src --include=*.ts | grep -v '^app/src/contrato/'` no encuentra nada; `grep -n '\.campos' app/src/servidor/circuito.ts` no encuentra nada.
- **Depende de:** A4 (`DecisorPermisos`, `decisorHttp`) y A5 (los tests con `levantarConPermisos` ya pasan por las rutas nuevas).

### A7 · Tests de integración de los cuatro usos (D24)
- **Archivos:** crear `app/test/servidor/permisos-falso.ts` (05 §5.2) y `app/test/servidor/permisos-decide.test.ts`; sumar a `app/test/servidor/cola.test.ts` (test nuevo `CA-U27`) y a `app/test/servidor/interno.test.ts` (`CA-U31`, lado app).
- **Estado que escribe:** ninguno (solo tests).
- **CA:** CA-U19, CA-U20, CA-U21, CA-U22, CA-U23, CA-U24, CA-U25, CA-U27 (comportamiento), CA-U29 (typecheck), CA-U30 (equivalencia), CA-U31 (app), CA-U33.
- **Tests que escribe:** todos los de `permisos-decide.test.ts`, el `CA-U27` de `cola.test.ts` y el `CA-U31` de `interno.test.ts` (05 §10 y «Detalles»). Los *(real)* usan `levantarConPermisos()`; CA-U24 y CA-U33 usan `decisorCambiable` + `levantarPermisosFalso`.
- **Verificación:** `cd app && npm run typecheck && node --test test/servidor/permisos-decide.test.ts test/servidor/cola.test.ts test/servidor/interno.test.ts && npm test`.
- **Terminado cuando:** pasan y cada uno de los cuatro usos tiene al menos un test *(real)* con sus denegaciones, uno con permisos caído y uno fuera de contrato, y CA-U25 comprueba el `listado` en `/api/auditoria` sin IDs de pedido.
- **Depende de:** A6.

## Grupo B · Docs (independiente)

### B1 · `decisiones.md`, README de api-permisos y README de app
- **Archivos:** `docs/decisiones.md`, `api-permisos/README.md`, `app/README.md` (textos de 05 §7); tests nuevos en `app/test/servidor/docs.test.ts` (dos `CA-U32`) y `api-permisos/test/docs.test.ts` (un `CA-U32`).
- **Estado que escribe:** ninguno.
- **CA:** CA-U32.
- **Tests que escribe:** los tres `CA-U32` de 05 §10. Cadenas que exigen:
  - `decisiones.md`: `**La API de permisos decide qué ve cada uno de cada pedido.**`, `consulta por lote`, `/interno/permisos/visibles`, `/interno/permisos/acceso`, `B3`, `B2`, `B1`, `puedeAcceder`, y las tres filas exactas de 05 §7; que ninguna de esas tres filas termine en `| A construir |`.
  - `app/README.md`: `DecisorPermisos`, `decisorHttp`, `/interno/permisos/visibles`, `/interno/permisos/acceso`, `app: permisos no decidió, se niega`; y que no contenga `Hasta la autorización por lote` ni `el resto de \`/api/*\` no depende de ella`.
  - `api-permisos/README.md`: `## Consultas internas de app`, `POST /interno/permisos/visibles`, `POST /interno/permisos/acceso`, `{"clase":"ok","visibles":[`, `{"clase":"permitido"}`, `{"clase":"denegado"}`, `1 MiB`, `v2\n<MÉTODO>\n<ruta>\n<t>\n<sha256 del cuerpo>`, `listado`, `api-permisos: consulta interna fuera de contrato`; y que «Fuera de la v1» ya no diga `consultas por lote`.
- **Verificación:** `cd app && node --test test/servidor/docs.test.ts test/contrato/permisos.test.ts` y `cd api-permisos && node --test test/docs.test.ts`; además `cd front && node --test test/docs.test.ts`.
- **Terminado cuando:** pasan, y siguen pasando sin tocarlos `#33` de `app/test/servidor/docs.test.ts`, `CA-C27` (tabla «Qué ve cada uno»), `CA-F38`, `CA-P2`, `CA-P3` y `CA-H23`.
- **Depende de:** nada.

## Grupo C · Front (independiente)

### C1 · El proxy no alcanza las consultas nuevas
- **Archivos:** `front/test/http.test.ts` (test nuevo; el `#33` existente no cambia).
- **Estado que escribe:** ninguno.
- **CA:** CA-U31 (lado front).
- **Tests que escribe:** `CA-U31: POST a /interno/permisos/visibles y /interno/permisos/acceso da el 404 del front sin llamar a ningún servicio` (con `levantar(SIN_SERVICIO, SIN_SERVICIO)`, con y sin cuerpo; `s.avisos` vacío).
- **Verificación:** `cd front && npm run typecheck && node --test test/http.test.ts`.
- **Terminado cuando:** pasa sin cambiar `front/src/`.
- **Depende de:** nada.

## V · Verificación final (después de A7, B1 y C1)

```bash
(cd app && npm run typecheck && npm test)
(cd api-permisos && npm run typecheck && npm test)
(cd front && npm run typecheck && npm test)            # incluye el E2E de Playwright con los tres servicios
(cd app && npm run demo-intake)
git diff --name-only main -- front/src .github/workflows api-permisos/src/consulta.ts app/package.json api-permisos/package.json   # sin salida
grep -rnwE 'camposVisibles|rolSobre|QUE_VE|decidirVisibles|puedeAcceder' app/src --include=*.ts | grep -v '^app/src/contrato/'    # sin salida
grep -rnw 'boolean' app/src/contrato                                                    # sin salida
grep -rn 'node:crypto' api-permisos/src app/src/contrato                                # sin salida
grep -rnE '@[a-z0-9.-]+\.[a-z]+' app/test api-permisos/test front/test --include=*.ts | grep -v '@empresa\.test' | grep -v "@ts-expect-error\|@types"   # sin salida
grep -rhoE "CA-U[0-9]+" app/test api-permisos/test front/test | sort -uV | tr '\n' ' '  # CA-U1 … CA-U33 (CA-U30 también por suites existentes)
```

## Cobertura

| CA | Tarea |
|---|---|
| CA-U1, CA-U2, CA-U3 | A1 |
| CA-U4, CA-U5, CA-U6, CA-U9 | A4 |
| CA-U7, CA-U8 | A3 |
| CA-U10, CA-U26 | A2 |
| CA-U11, CA-U12, CA-U13, CA-U14, CA-U15, CA-U17, CA-U18 | A5 |
| CA-U16 | A2 (registro) y A5 (HTTP y unidad) |
| CA-U19, CA-U20, CA-U21, CA-U22, CA-U23, CA-U24, CA-U25, CA-U33 | A7 |
| CA-U27 | A6 (fuente) y A7 (comportamiento) |
| CA-U28 | A6 |
| CA-U29 | A6 (fuente de `main.ts`) y A7 (typecheck) |
| CA-U30 | A6 (suites existentes y E2E verdes) y A7 (equivalencia); V |
| CA-U31 | A7 (app) y C1 (front) |
| CA-U32 | B1 |

Ningún CA queda sin tarea ni sin test.
