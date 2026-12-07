---
date: 2026-12-07
git_commit: a41efe7
branch: agent/issue-32-api-de-permisos-servicio-propio-que-lee-x0zk
repository: ram4-dev/legales-pedidos
topic: API de permisos, contrato, consumo de hechos y patrones HTTP
type: research
tags: [api-permisos, contrato, hechos, http]
status: complete
---

# Research

## Research Question
Las 7 preguntas de `01-research-questions-api-permisos-servicio.md`.

## Research Methodology
Dos `rstack:factory-researcher` en paralelo (P1, P2, P5, P6 / P3, P4, P7). CodeGraph no instalado: herramientas de archivos. P7 verificada con scripts descartables en Node local v24.23.0 (los paquetes piden `>=26`).

## Summary
`api-permisos/` es un `http.Server` en `127.0.0.1` con dos rutas públicas, `Dependencias` inyectables (`lectura`, `registro`, `contenido?`, `avisar?`) y un único 404 (`{"error":"no encontrado"}`, `content-type`, `content-length`, `cache-control: no-store`). Toda falla de lectura termina en ese 404 más un aviso fijo en stderr. `main.ts` solo lee `PUERTO` y usa fichas ficticias. No hay en el repo cliente HTTP entre procesos, `AbortSignal`, `timingSafeEqual` ni secreto entre servicios. Auditoría y Métricas leen `FuenteHechos` con cursor; hoy el front pasa el mismo `RegistroAccesos` en memoria.

## Detailed Findings

### api-permisos: un 404 para todo y avisos fijos
- `Dependencias` (`api-permisos/src/consulta.ts:7-12`): `lectura: LecturaEstado`, `registro: Pick<RegistroAccesos,'registrar'>`, `contenido?: LecturaContenido`, `avisar?: (linea: string) => void`.
- `autorizar` (`consulta.ts:25-50`): usuario por `usuarioPorId` → `lectura.ficha` (si lanza: `AVISO_LECTURA`, ficha `undefined`, registra `acceso_denegado`) → `camposVisibles` → `registro.registrar` (si lanza: `AVISO_REGISTRO`, 404). `consultarPedido` (`:67-82`): si `contenido.detalle` lanza, `AVISO_CONTENIDO` y 404. Cuerpos armados clave por clave (`:85-103`).
- `http.ts`: `RUTA_ESTADO`/`RUTA_PEDIDO` con `P-\d{4,}` (`:7-8`); `noEncontrado` (`:11-22`); `X-User` solo si es string (`:33-34`); `catch` general con `AVISO_INESPERADO` (`:43-46`); `crearManejador(deps): RequestListener` (`:49-51`); `escuchar(deps, puerto)` en `127.0.0.1` (`:53-62`).
- Avisos: `api-permisos: falló la lectura de estado`, `…falló el registro de auditoría`, `…falló la lectura de contenido`, `api-permisos: error inesperado`; `avisarPorDefecto` escribe en stderr con `\n`.
- `main.ts` (20 líneas): `PUERTO` (defecto 8022, `^\d{1,5}$` ≤ 65535) → si inválido `api-permisos: PUERTO inválido` y `exitCode = 1`; stdout `api-permisos escuchando en http://127.0.0.1:<p>`; fallo de listen `api-permisos: no se pudo escuchar en el puerto <n>`. Usa `lecturaEnMemoria(Object.values(FICHAS))` (`lectura-memoria.ts`), sin `contenido`.
- `registro.ts`: `RegistroAccesos implements FuenteHechos<HechoPermisos>`, en memoria, solo agrega; `leerDesde(null)` desde 0, `cursor_invalido` si mal formado o posterior al último.

### Contrato: uniones `as const`, `clase`, funciones puras
- `index.ts` hace `export *` de vocabulario, usuarios, hechos, permisos, documentos, ficticios, gestor.
- `permisos.ts`: `FichaEstado` (`:13-16`: `id, estado, responsable, falta, solicitantes`), `LecturaEstado` (`:17`), `DetallePedido { contenido: ContenidoPedido; adjuntos: readonly AdjuntoVisible[] }` (`:50`), `LecturaContenido` (`:51`), `camposVisibles` (`:54`).
- `hechos.ts`: `Cursor = string` `origen:n`; `cursor()` lanza `RangeError`; `numeroDeCursor`; `LecturaHechos<H>` = `ok {hechos, cursor}` | `cursor_invalido`; `FuenteHechos<H>`; `HechoPermisos` con 6 claves.
- Convenciones: tuplas `as const` + tipo derivado, uniones discriminadas por `clase`, `readonly`, `import type` con `.ts`, comentarios cortos en español al final de línea. Tests en `app/test/contrato/*.test.ts` (IDs `CA-Cn`).

### Consumo de hechos
- `leerNuevos` (`app/src/lectura/index.ts:~34-60`) valida cada hecho (`esValido`: origen, id, `en`, acción), corta en `cursor_invalido` o `hecho_invalido`; una excepción de `leerDesde` se propaga. `unaALaVez` evita lecturas solapadas.
- Auditoría (`app/src/auditoria/index.ts:41-62`) y Métricas (`app/src/metricas/index.ts:66-87`) guardan cursores y solo avanzan con `ok`.
- Front: `front/src/servidor/circuito.ts:96-100` crea `new RegistroAccesos(reloj)` y lo pasa como fuente `permisos`; `:144-151` arma `Dependencias`; `front/src/servidor/http.ts:269` `crearManejador(circuito.permisos)` y `:190` delega `/pedidos/*`.

### Patrones HTTP / entorno / seguridad en el repo
- Sin cliente HTTP en `src` (solo `fetch` del navegador en `front/web`). Tests usan `node:http` `request` porque `fetch` normaliza paths (`api-permisos/test/ayudas.ts:98-113`).
- Validación de JSON: manual con `typeof` (`app/src/lectura/index.ts:34-43`); `JSON.parse(...) as unknown` en `front/src/servidor/http.ts:54`.
- Sin `AbortSignal`, sin `timingSafeEqual`, sin otras variables de entorno que `PUERTO`.

### Node (verificado en v24.23.0)
- `crypto.timingSafeEqual` con largos distintos lanza `RangeError` `ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH`.
- `fetch` + `AbortSignal.timeout(ms)`: rechaza con `DOMException` `TimeoutError`. Puerto cerrado: `TypeError: fetch failed`.
- Docs: https://nodejs.org/docs/latest-v26.x/api/crypto.html#cryptotimingsafeequala-b · https://nodejs.org/docs/latest-v26.x/api/globals.html#fetch · https://nodejs.org/docs/latest-v26.x/api/globals.html#abortsignaltimeoutdelay

### Testing patterns
- `node --test 'test/**/*.test.ts'`, `assert/strict`, ID `CA-Pn`/`CA-Fn` en cada test.
- `levantar(deps)` (puerto 0) y `pedir()` con `node:http` en `ayudas.ts`; `depsFicticias` captura avisos; fuentes trampa (`TRAMPAS`).
- Arranque real: `spawn(process.execPath, [MAIN], {env:{PUERTO:'0'}})` leyendo la primera línea de stdout; `spawnSync` con `PUERTO` inválido y `stderr.trim()` exacto (`http.e2e.test.ts:43-72`).
- `paquete.test.ts`: CA-P1 (sin `dependencies`, devDeps = app, tsconfig = app), CA-P20 (único `.listen(` en `http.ts` con `127.0.0.1`), CA-P21 (imports solo `node:*`, `./x.ts`, `../../app/src/contrato/index.ts`; sin `any`, `TODO`, `enum`, `namespace`).
- `docs.test.ts`: CA-P2 filas de `docs/issue-workflow.md`; CA-P3 cadenas literales del README de api-permisos y fila del README raíz.
- `privacidad.test.ts`: CA-P9, CA-P17, CA-F23, CA-F31. Fuente de hechos ficticia: `app/test/ayudas/fuente.ts`.

## Code References
`api-permisos/src/{consulta,http,main,registro,lectura-memoria}.ts` · `api-permisos/test/{ayudas,http.e2e.test,paquete.test,docs.test,privacidad.test}.ts` · `app/src/contrato/{permisos,hechos,index}.ts` · `app/src/lectura/index.ts` · `front/src/servidor/{circuito,http}.ts`

## Architecture Documentation
`docs/decisiones.md:7-8`: la API de permisos es servicio aparte, límite de seguridad; `:13,16`: ver estado no da contenido (404 indistinguible), logs y auditoría sin contenido. README de api-permisos: `X-User` simulado, niega por defecto, solo `127.0.0.1`, avisos fijos. No hay mención de secreto entre servicios.

## Open Questions
- Node local es v24.23.0 y los paquetes piden `>=26`: los comportamientos de P7 no se corrieron en v26.
