---
date: 2026-12-06
git_commit: d323349
branch: agent/issue-22-api-de-permisos-get-pedidosidestado-con-7cvg
repository: ram4-dev/legales-pedidos
topic: Estado actual del contrato, el canal de hechos y el tooling para una API HTTP de lectura
type: research
tags: [contrato, permisos, hechos, node-http, tooling]
status: complete
---

# Research: contrato, hechos y tooling

## Research Question
Las 7 preguntas de `01-research-questions-api-permisos.md`.

## Research Methodology
Dos `rstack:factory-researcher` en paralelo: contrato/hechos/gestor (P1–P3) y paquetes/HTTP/estilo (P4–P7), con un script descartable en el scratchpad para medir headers de `node:http`. CodeGraph no está instalado en la máquina: herramientas normales. El coordinador verificó `app/src/contrato/hechos.ts:60-79` y `ficticios.ts:44-72`.

## Summary
- El contrato ya trae la política: `QUE_VE`, `rolSobre` y `camposVisibles` (niega por defecto con `[]`), `FichaEstado`, `LecturaEstado` (una sola función `ficha`) y el tipo `HechoPermisos` (`acceso_permitido` / `acceso_denegado`, `usuario: UsuarioId | null`, sin contenido por tipo). No hay productor ni `FuenteHechos<HechoPermisos>` ni implementación de `LecturaEstado` en `src/`.
- `FichaEstado` no tiene campos de contenido ni adjuntos; el contenido vive en `RepositorioDocumentos.contenido`, que no autoriza.
- Los ids de pedido ficticios son `P-0001`…`P-0008` (el README de `api-permisos/` usa `P-001`). `ana` es solicitante de `P-0003` y `P-0008`; `beto` no es solicitante de ninguno.
- No hay servidor HTTP salvo el callback OAuth del Intake (`node:http` puro, puerto 0, `closeAllConnections` + `close`). `node:http` agrega `Date` y `Connection`/`Keep-Alive` o `Transfer-Encoding`; con el mismo cuerpo solo difiere `date`.
- Node local es v24.23.0 aunque `engines` pide `>=26`; los tests corren igual.

## Detailed Findings

### P1. El contrato ya define quién ve qué
- `permisos.ts:4-8`: `FichaEstado {id, estado, responsable: UsuarioId|null, falta: readonly Faltante[], solicitantes: readonly string[]}` (emails). `LecturaEstado { ficha(pedidoId): Promise<FichaEstado|undefined> }` (la implementa #21, la consume #22).
- `permisos.ts:10-20`: `CAMPOS_VISIBLES = estado, responsable, falta, contenido, adjuntos`; `ROLES_SOBRE_PEDIDO`; `QUE_VE`:

| Rol sobre el pedido | Campos visibles |
|---|---|
| solicitante | estado, responsable, falta |
| otro_empleado | (vacío) |
| legales_responsable | estado, responsable, falta, contenido, adjuntos |
| legales_otro | estado, responsable, falta |

- `permisos.ts:22-31` `rolSobre(u, f)`: Legales → `legales_responsable` si `f.responsable === u.id`, si no `legales_otro`; resto → `solicitante` si su email (minúsculas) está en `f.solicitantes`, si no `otro_empleado`. Un usuario de Legales que además figure como solicitante es Legales.
- `permisos.ts:33-37` `camposVisibles(u|undefined, f|undefined)`: `[]` si falta alguno.
- `usuarios.ts:3-18`: `UsuarioId = string` ("el valor de X-User"); `Usuario = Solicitante | PersonaLegales | Empleado`; `esDeLegales`.
- `vocabulario.ts`: `Faltante = NombreCampo` (`contraparte, proposito, objeto_servicio, plazo, documento_adjunto, tipo`), `normalizarFaltantes`.
- `documentos.ts`: `RepositorioDocumentos {subirVersion, vigente, historial, contenido}`; comenta que `contenido` no autoriza: autoriza quien llama con `camposVisibles`.

Usuarios ficticios (`ficticios.ts:9-18`, emails `<nombre.apellido>@empresa.test`):

| id | rol | área / tarea |
|---|---|---|
| laura, ana, sofia | solicitante | compras |
| martin, diego | solicitante | comercial |
| carla, pablo | legales | plantilla |
| julia | legales | redaccion |
| tomas | legales | revision_especializada |
| beto | empleado | otra |

Fichas ficticias (`FICHAS`, `ficticios.ts:30-43`), sin contenido ni adjuntos:

| id | estado | solicitantes | responsable | falta |
|---|---|---|---|---|
| P-0001 | recibido | laura | null | [] |
| P-0002 | incompleto | martin | null | [contraparte] |
| P-0003 | en_triage | ana | null | [] |
| P-0004 | en_plantilla | laura, sofia | carla | [] |
| P-0005 | en_redaccion | diego | julia | [] |
| P-0006 | en_revision_especializada | sofia | null | [] |
| P-0007 | listo_para_entrega | martin | tomas | [] |
| P-0008 | completado | ana | pablo | [] |

Extras: `usuarioPorId(id): Usuario|undefined`, `contextoFicticio(ahora)`.

Testing patterns: `app/test/contrato/permisos.test.ts` compara `QUE_VE` celda por celda con la tabla de `docs/decisiones.md`; `ficticios.test.ts:8-23` valida ids y emails únicos.

### P2. El canal de hechos tiene un tipo para permisos, pero nadie lo produce
- `hechos.ts:4-22`: `ORIGENES = intake, gestor, permisos`; `Cursor = \`${origen}:${n}\``; `cursor(origen, n)` (lanza `RangeError` si n no es entero seguro ≥ 1) y `numeroDeCursor(origen, c): number|undefined`.
- `hechos.ts:24-27`: `FuenteHechos<H> { leerDesde(desde: Cursor|null): Promise<LecturaHechos<H>> }`; `LecturaHechos<H> = {clase:'ok', hechos, cursor: Cursor|null} | {clase:'cursor_invalido'}` (mal formado, de otro origen o posterior al último).
- `hechos.ts:29-32`: `SinContenido` prohíbe por tipo `asunto, cuerpo, campos, adjuntos, texto, idOrigen`; `CLAVES_CONTENIDO` las lista.
- `hechos.ts:75-78`: `HechoPermisos = SinContenido & {id: Cursor, origen:'permisos', en: string, pedidoId: string, usuario: UsuarioId|null, accion:'acceso_permitido'|'acceso_denegado'}`. A diferencia de `HechoGestor`, no hay un `DatosHechoPermisos` sin `id` (el de gestor dice "el id lo pone quien persiste", `hechos.ts:73`).
- Ejemplos: `ficticios.ts:70-71` (`permisos:1` laura permitido en P-0004, `permisos:2` beto denegado).
- Append-only: no hay mecanismo en el contrato; solo lectura por cursor, sin API de borrado ni edición.
- Intake: `intake/src/store.ts:108,173-178` implementa `FuenteHechos<HechoIntake>` (cursor inválido si `numeroDeCursor` da undefined o supera el último; si no hay novedades devuelve el `desde`). `intake/src/hechos.ts:172` `aHecho` arma campo por campo, valida pedidoId `/^P-\d{4,}$/`, instante ISO, email; forma inesperada → `BaseIncompatible` sin copiar la fila.

Testing patterns: `app/test/contrato/hechos.test.ts` (cursor), `intake/test/hechos.test.ts:173,226`, `app/test/contrato/tipos.test.ts:98` (claves de contenido rechazadas por typecheck).

### P3. `LecturaEstado` solo tiene una implementación en memoria dentro de un test
- `gestor.ts:211-214`: `Gestor extends FuenteHechos<HechoGestor>` + `ejecutar`, `cola`; lo implementa #21. `decidir` es pura.
- No hay implementación de `LecturaEstado`, `Gestor` ni `RepositorioDocumentos` en `src/`.
- `app/test/contrato/tipos.test.ts:164-177` (CA-C31): `ficha: async (id) => Object.values(FICHAS).find(f => f.id === id)`.

### P4. Los paquetes `app/` e `intake/` son ESM, corren `.ts` directo con Node y comparten tsconfig

- Ambos: `"type": "module"`, `engines.node ">=26"`, devDependencies `typescript 7.0.2` y `@types/node 26.6.11` (`app/package.json:1-9`, `intake/package.json:1-17`). `app` no tiene `dependencies`; `intake` tiene `postal-mime 4.2.1`.
- Scripts de `app`: `test` = `node --test 'test/**/*.test.ts'`, `typecheck` = `tsc --noEmit` (`app/package.json:5-8`). `intake` agrega `start`, `recibir`, `autorizar-gmail`, todos `node src/x.ts` (`intake/package.json:5-11`).
- Sin build: `noEmit`, `allowImportingTsExtensions`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `module/moduleResolution nodenext`, `strict`, `noUncheckedIndexedAccess`, `types: ["node"]`, `include: ["src","test"]` (`app/tsconfig.json:1-14`). El de `intake` es idéntico; `app/test/contrato/paquete.test.ts:20-22` lo exige.
- Imports entre paquetes: ruta relativa con extensión `.ts`, p. ej. `intake/src/store.ts:6-7` importa `../../app/src/contrato/hechos.ts`. `app/README.md:23-33` documenta `../../app/src/contrato/index.ts` para paquetes hermanos y dice que `cd intake && npm ci` alcanza. `docs/issue-workflow.md:21` (fila paquetes): un paquete nuevo (`api-permisos/`) lleva `package.json` ESM, `package-lock.json`, `npm ci`, `typecheck`, `test`, y su PR lo suma a `preparar`, `verificar` y `probar la PR`.
- El contrato no importa nada fuera de su carpeta, ni `node:*` (`app/README.md:37`).
- Estado actual de `api-permisos/`: solo `README.md`, sin `package.json` ni código. El README lo deja con "Elegir el stack" pendiente (`api-permisos/README.md`, sección Pendiente).
- Node local: `v24.23.0` (`/usr/bin/node`; no hay otro Node ni nvm). `engines` pide `>=26`; no hay `.npmrc` ni `engine-strict`. Con Node 24, `cd intake && npm test` corrió: 315 tests, 315 pass, 0 fail (~25 s). Con 24 se ejecutan los `.ts` igual (type stripping).

### P5. Hay un solo servidor HTTP en el repo: el callback OAuth del Intake, con `node:http` sin librería

| Dónde | Qué | Evidencia |
|---|---|---|
| `intake/src/fuentes/oauth.ts` | `createServer()` sin handler, `server.listen(0, '127.0.0.1')` (puerto efímero), `once('error')`, handler vía `server.on('request')`; `finally` hace `closeAllConnections()` y `close()` | `oauth.ts:2`, `47-54`, `113-115` |
| `intake/src/fuentes/gmail-avisos.ts` | No abre listeners (Pub/Sub por cliente HTTP, no servidor) | `intake/test/privacidad.test.ts:272-279` (CA-P16) lo exige: sin `node:http/https/net...`, sin `.listen(`, sin importar `oauth.ts` |

- Cómo se testea (`intake/test/oauth.test.ts`): la función real levanta el servidor; el test obtiene el puerto desde `redirect_uri` en la URL que recibe `mostrarUrl` y le pega con el `fetch` global (`oauth.test.ts:19-26`, `67-70`). Usa `connect` de `node:net` para comprobar el bind solo a 127.0.0.1 (`:55-70`). `navegador()` de `intake/test/buzon-falso.ts:174` hace la vuelta. Google se simula con `fetchGoogle()` inyectado. Los tests no cierran el servidor: lo cierra el `finally` del código.
- Los demás clientes HTTP se testean con `fetch` falso inyectado (`intake/test/gmail-http.test.ts:23-46`), sin puertos.
- No hay ningún otro `createServer`/`listen` en `src` ni `test` (grep sobre el repo, excluyendo `node_modules`).

### P6. `node:http` agrega `Date` y `Connection`/`Keep-Alive` o `Transfer-Encoding`; solo `Date` varía con el cuerpo igual

Verificado con Node v24.23.0 (no hay Node 26 en la máquina). Script descartable: `/tmp/claude-1001/-home-agents--t3-worktrees-legales-pedidos-agent-issue-22-api-de-p-a539cf7208fbf169/7d82a1e6-6755-4308-b004-40b370fb97d4/scratchpad/h.mjs`. Servidor en `127.0.0.1:0`, handler `res.writeHead(404, {...}); res.end(body)` con `body={"error":"no encontrado"}` (25 bytes); dos `fetch` seguidos, 1,1 s entre ambos.

| Variante (headers que pone el handler además de `Content-Type: application/json`) | Headers recibidos por `fetch` (1.ª respuesta) | Difieren entre 1.ª y 2.ª |
|---|---|---|
| sin `Content-Length` | `connection: keep-alive`, `content-type`, `date`, `keep-alive: timeout=5`, `transfer-encoding: chunked` | solo `date` |
| con `Content-Length: 25` | `connection: keep-alive`, `content-length: 25`, `content-type`, `date`, `keep-alive: timeout=5` | solo `date` |
| `Connection: close`, sin CL | `connection: close`, `content-type`, `date`, `transfer-encoding: chunked` (sin `keep-alive`) | solo `date` |
| `Connection: close` + CL | `connection: close`, `content-length: 25`, `content-type`, `date` | solo `date` |

- Ejemplo de `date`: `Sun, 06 Dec 2026 23:01:52 GMT` contra `...23:01:53 GMT` (resolución de segundos; dos respuestas dentro del mismo segundo pueden coincidir).
- Aun con `writeHead` + `end(body)`, sin `Content-Length` explícito sale `transfer-encoding: chunked`.
- Cierre en tests: `server.closeAllConnections()` y luego `server.close(cb)` (el script lo hace así sin colgarse). El repo usa `closeAllConnections(); close()` (`oauth.ts:114-115`). Puerto efímero: `listen(0, '127.0.0.1')` y `server.address().port`.
- Doc oficial (la página se truncó al leerla; `sendDate` y `keepAliveTimeout` no se leyeron, solo lo observado arriba):
  - https://nodejs.org/api/http.html (`server.close` cierra las conexiones inactivas desde v19; `closeAllConnections` cierra también las activas y se recomienda llamarlo después de `close`; con `Content-Length` ausente se codifica en chunked).
  - https://nodejs.org/docs/latest-v26.x/api/http.html (versión 26).

### P7. Convenciones de tests y estilo: español, nombres con ID de criterio, fixtures `empresa.test`

| Convención | Evidencia |
|---|---|
| `node:test` + `node:assert/strict`, `test(...)` planos, sin suites | `app/test/contrato/permisos.test.ts:1-3`, `intake/test/oauth.test.ts:1-3` |
| Nombres de test en español, prefijados con ID de criterio de aceptación (`CA-C27`, `CA-G1`, `CA-P16`) y descripción del comportamiento | `permisos.test.ts:19`, `oauth.test.ts:13`, `privacidad.test.ts:272` |
| Identificadores y comentarios en español (`guion`, `pedidos`, `señal`, `cuerpoJson`); comentarios breves de intención (`// fetch falso: devuelve el paso n...`) | `gmail-http.test.ts:23,190`; cabecera de reglas en `app/src/contrato/permisos.ts:22-33` |
| Tests que leen `docs/*.md`/READMEs y comprueban que coinciden con el código (tabla `QUE_VE` celda por celda; perfil de `issue-workflow.md`) | `permisos.test.ts:19-30`, `app/test/contrato/docs.test.ts:12-30` |
| Helpers locales de test (`const u = (id) => ...` con `assert.ok`) y datos del contrato (`usuarioPorId`, `FICHAS`) | `permisos.test.ts:7-13` |
| Datos ficticios con dominio `empresa.test` (`legales@empresa.test`) y secretos obvios (`secreto-de-prueba-no-real`) | `oauth.test.ts:11`; `app/src/contrato/ficticios.ts`; `app/README.md` |
| Dobles inyectados por parámetro (`fetch`, `esperar`, `espera`) en vez de mocks globales; helpers compartidos en `intake/test/*.ts` sin sufijo `.test` (`ayudas.ts`, `buzon-falso.ts`, `suscriptor-falso.ts`) | `gmail-http.test.ts:44-46`, `oauth.test.ts:19` |
| Tests e2e separados por sufijo `.e2e.test.ts` en `intake/test/` | listado de `intake/test/` |
| Tests de privacidad que inspeccionan el código fuente con regex | `privacidad.test.ts:272-279` |
| Imports con extensión `.ts`; `import type` separado | `permisos.test.ts:4-5` |

## Code References
- `app/src/contrato/permisos.ts:4-37`, `usuarios.ts:3-18`, `ficticios.ts:9-72`, `hechos.ts:4-79`, `gestor.ts:211-214`, `documentos.ts`
- `app/test/contrato/{permisos,ficticios,hechos,tipos,docs,paquete}.test.ts`
- `intake/src/store.ts:108,173-178`, `intake/src/hechos.ts:172`, `intake/src/fuentes/oauth.ts:47-54,113-115`, `intake/test/oauth.test.ts`, `intake/test/privacidad.test.ts:272-279`
- `app/README.md:23-37`, `docs/issue-workflow.md:21`, `api-permisos/README.md`, `docs/decisiones.md:14-24`

## Architecture Documentation
```
LecturaEstado.ficha(id) ──> FichaEstado ──┐
usuarioPorId(X-User) ─────> Usuario ──────┼─> camposVisibles(u, f) ─> CampoVisible[]
                                          │       (rolSobre + QUE_VE)
HechoPermisos (tipo, sin productor) <─────┘   FuenteHechos<H>.leerDesde(cursor)
```

## Open Questions
- Headers de Node 26 no verificados (solo 24.23.0).
- No hay productor ni almacén de `HechoPermisos`, ni `FuenteHechos<HechoPermisos>`.
- El README de `api-permisos/` usa `P-001`; el contrato y el Intake usan `P-\d{4,}`.
