---
date: 2026-12-07
git_commit: df5ea490c8e262ad20c39fee9696a7688bc8a7e7
branch: agent/issue-34-api-de-permisos-unica-que-decide-consult-sj5l
repository: ram4-dev/legales-pedidos
topic: Reglas de visibilidad, firma entre servicios, api-permisos, usos en app, hechos y docs
type: research
tags: [permisos, firma, hmac, auditoria, app, api-permisos, front]
status: complete
---

# Research

## Research Question
Las 8 preguntas de `01-research-questions-permisos-unica-decide.md`.

## Research Methodology
Cuatro `rstack:factory-researcher` en paralelo (contrato y hechos; api-permisos; servicio app; front, tests y docs), lectura directa de archivos (el repo no tiene `.codegraph/` ni CLI de CodeGraph instalada), síntesis del coordinador con verificación puntual de `permisos.ts` y `circuito.ts:222-346`.

## Summary
- Las reglas viven en `app/src/contrato/permisos.ts` (`QUE_VE`, `rolSobre`, `camposVisibles`) y las importan **app** (`circuito.ts:11`, cuatro usos) y **api-permisos** (`consulta.ts:1`, para `GET /pedidos/{id}` y `/estado`).
- La firma entre servicios (`servicios.ts`) firma `v1\n<MÉTODO>\n<ruta con query>\n<t>` con HMAC-SHA256 vía `crypto.subtle`, ventana ±60 s, y solo se usa con `GET` (`llamarInterno` hace solo GET). Nadie lee cuerpos de request en api-permisos.
- api-permisos tiene una sola ruta interna (`GET /interno/permisos/hechos`); todo lo demás no firmado o desconocido da el mismo 404 fijo.
- Auditoría: api-permisos registra un `HechoPermisos` (6 claves exactas, `accion: acceso_permitido|acceso_denegado`, con `pedidoId`) por cada `GET /pedidos/...`. app los trae por HTTP a un espejo local fuera de `enSerie`, y Auditoría y Métricas los procesan.
- `enSerie` es una cola de promesas; un test sobre fuentes prohíbe HTTP dentro de cada tramo.

## Detailed Findings

### 1. Las reglas son una función pura de (usuario, ficha) — `app/src/contrato/permisos.ts:6-50`
- `FichaEstado {id, estado, responsable: UsuarioId|null, falta: Faltante[], solicitantes: string[] (emails)}`.
- `CAMPOS_VISIBLES = estado|responsable|falta|contenido|adjuntos`; `ROLES_SOBRE_PEDIDO = solicitante|otro_empleado|legales_responsable|legales_otro`.
- `QUE_VE`: solicitante y legales_otro → estado, responsable, falta; legales_responsable → los cinco; otro_empleado → nada.
- `rolSobre(u,f)`: admin → otro_empleado; legales → responsable o otro; email en solicitantes (minúsculas) → solicitante; si no, otro_empleado.
- `camposVisibles(u|undefined, f|undefined)` → `[]` si falta alguno.
- No existe una regla de «entrega»: hoy está inline en `circuito.ts:333` (`u.rol==='admin' || rolSobre!=='solicitante' || estado!=='completado'` → niega). Admin ya es `otro_empleado` en `rolSobre`, así que el chequeo de admin es redundante.
- Testing patterns: `app/test/contrato/permisos.test.ts` CA-C27 compara `QUE_VE` celda por celda con la tabla «Qué ve cada uno» de `docs/decisiones.md`; CA-C28/C29 usan `FICHAS`/`usuarioPorId` ficticios; CA-F5 admin (`irene`).

### 2. Cuatro usos en app, todos dentro de `enSerie` — `app/src/servidor/circuito.ts`
| Uso | Líneas | Regla | Resultado si niega |
|---|---|---|---|
| Tablero (`GET /api/legales/tablero`) | 222-243 | `esDeLegales(u)` y `camposVisibles(u,f)` por fila; filas `incompletos` (Intake incompleto sin Gestor) y `mios` (Gestor con `responsable===u.id`) | 404 si no es de Legales; campos omitidos por fila |
| Adjunto (`GET /api/adjuntos/{id}/{n}`) | 320-327 | `camposVisibles(...).includes('adjuntos')` | 404 |
| Entrega (`GET /api/entregas/{id}`) | 329-337 | ver arriba | 404 |
| Mis pedidos (`GET /api/mis-pedidos`) | 338-344 | `rolSobre(u, f)==='solicitante'` sobre **todos** los pedidos del Intake | `[]` |
- La ficha se arma en el momento con `fichaDe(i, g)` (`ficha.ts:5-8`): estado/falta/responsable del Gestor si existe, si no del Intake; solicitantes siempre del Intake.
- Fila del tablero: `{id, tipo, estado?, responsable?, falta?}` (`tipo` siempre visible). Mis pedidos devuelve IDs ordenados.
- Otros usos de rol que no son reglas de pedido: `esDeLegales` en acciones y versiones, `esAdmin` en notificaciones, auditoría y métricas, `recibir` rechaza admin, `textoEnviado` compara remitente.
- `http.ts` convierte `undefined` en el 404 único (`noEncontrado`, `http.ts:40`); usuario por `x-user` exacto vía `usuarioPorId` (`http.ts:61-64`).

### 3. `enSerie` y llamadas a otros servicios
- `circuito.ts:111-116`: `cola = cola.then(f)`; un rechazo no corta la cola. Comentario `:109-110`: ninguna llamada de red con la cola tomada.
- Patrón existente para HTTP: `auditoria`/`metricas` hacen `await espejo.actualizar()` **antes** de `enSerie` (`circuito.ts:273-289`).
- Test sobre fuentes `app/test/servidor/reglas.test.ts:36-56`: extrae cada tramo `enSerie(...)` contando paréntesis (exige ≥15 tramos) y prohíbe `actualizar(`, `fetch(`, `llamarInterno(`, `o.permisos`, `espejo`.
- Test de comportamiento `app/test/servidor/cola.test.ts:11-50`: permisos falso que pide a app la ficha antes de responder; todo debe responder < 1000 ms.

### 4. Firma entre servicios — `app/src/contrato/servicios.ts`
- Constantes `:9-16`: `CABECERA_FIRMA='x-firma-servicio'`, `VENTANA_FIRMA_S=60`, `ENTORNO_SECRETO='SECRETO_SERVICIOS'`, `TIEMPO_MAXIMO_MS=2000`, `rutaFicha`, `rutaDetalle`, `RUTA_HECHOS`, `rutaHechos(desde)`.
- `textoFirmado` `:236`: `` `v1\n${metodo}\n${ruta}\n${t}` ``; `FORMATO_FIRMA` `:235` `/^t=([1-9]\d{0,11}),f=([0-9a-f]{64})$/`.
- `firmarPedido(secreto, metodo, ruta, t?)` `:248-251` → `t=<t>,f=<hex>`; secreto vacío rechaza.
- `verificarFirma(valor, secreto, metodo, ruta, ahora?)` `:254-266` → `'valida'|'invalida'`, nunca rechaza, compara con `crypto.subtle.verify` (tiempo constante).
- `llamarInterno(d, ruta)` `:181-219`: solo `GET`, `redirect:'error'`, `AbortSignal.timeout`, firma el `href` sin origen; devuelve `{clase:'ok',cuerpo}` o `{clase:'falla', falla: sin_respuesta|tiempo_agotado|rechazado|fuera_de_contrato}`; nunca rechaza; la falla no lleva URL ni secreto.
- Validadores de vuelta: `respuestaFicha(x, id)`, `respuestaDetalle(x, id)` (copian sin claves extra, `undefined` si inválido, `ficha.id===id`), `lecturaHechosPermisos`, `hechoPermisos` (6 claves exactas).
- Testing patterns: `app/test/contrato/servicios.test.ts` CA-H1…H28; H26 tabla de ~29 filas `[desc, valor, método, ruta, ahora, secreto, esperado]`; H25 compara con `createHmac`; H19 exige `crypto.subtle.verify` en el texto fuente y versión de Node; H28 el secreto no viaja en cabeceras ni URL; H6/H7/H27 con servidores `node:http` reales.

### 5. api-permisos — rutas, decisión, auditoría
- `src/http.ts:25-63`: corta `req.url` en `?`. `GET /interno/permisos/hechos` exige `deps.interno` y firma válida sobre `req.url` crudo (`:29-42`); `GET /pedidos/P-\d{4,}/estado` y `GET /pedidos/P-\d{4,}`; el resto, incluido otro método, 404. 404 fijo `{"error":"no encontrado"}` con `content-type`, `content-length`, `cache-control: no-store` (`:12-23`); `catch` → aviso fijo + 404.
- No lee cuerpos de request: no hay `req.on('data')` ni límite de tamaño en `src/`.
- `src/consulta.ts:7-13` deps: `lectura`, `registro`, `contenido?`, `avisar?`, `interno?{secreto, hechos}`. `autorizar` (`:26-51`): usuario → ficha (falla de lectura = inexistente) → `camposVisibles` → registra `acceso_permitido` si hay ficha y campos, si no `acceso_denegado`; si el registro falla → 404 aun permitido.
- `src/registro.ts:113-140`: `RegistroAccesos` en memoria, solo agrega, `id=cursor('permisos', n+1)`, `en` ISO de reloj inyectable, hechos congelados; `leerDesde` con `cursor_invalido`.
- `src/app-http.ts:13-42`: `lecturasHttp(destino)` con `llamarInterno` + `respuestaFicha`/`respuestaDetalle`; avisos fijos `AVISOS_APP`.
- `src/main.ts`: `leerEntorno` (`PUERTO` 8022, `URL_APP`, `SECRETO_SERVICIOS`), `RegistroAccesos`, `lecturasHttp`, `escuchar`.
- Testing patterns: `test/ayudas.ts` (`depsFicticias`, `levantar(deps)` en puerto 0, `pedir` con `node:http` para no normalizar paths, `sinDate`, `TRAMPAS`); `test/app-falso.ts` (servidor que verifica firma y registra `recibidas`, varios modos de falla); `interno.e2e.test.ts` (`firmado(ruta,{metodo,t,secreto})`, `igualA404`; CA-H18 lista de casos de firma inválida); `servicio.e2e.test.ts` lanza el proceso real; `paquete.test.ts` exige imports solo `node:*`, `./*.ts` o `../../app/src/contrato/index.ts`, `http.ts` con `verificarFirma` y sin `node:crypto`, sin `any`/`TODO`/`enum`/`namespace`; `docs.test.ts` exige frases del README (`## Levantarla con app`, firma, rutas `/interno/...`, tabla de roles).

### 6. Hechos — `app/src/contrato/hechos.ts`
- `HechoPermisos = SinContenido & {id: Cursor; origen:'permisos'; en; pedidoId: string; usuario: UsuarioId|null; accion:'acceso_permitido'|'acceso_denegado'}` (`:75-78`). `Hecho = HechoIntake | HechoGestor | HechoPermisos`. `SinContenido`/`CLAVES_CONTENIDO` prohíben `asunto, cuerpo, campos, adjuntos, texto, idOrigen`.
- Viaje: app `main.ts:11` → `fuenteHechosHttp(e.permisos)` → `crearEspejo` (`espejo-permisos.ts:10-30`, `actualizar` con `unaALaVez`, fuera de la cola).
- Consumidores: `app/src/auditoria/index.ts:32-37` (entrada `{id, origen, en, pedidoId, quien, accion}`), `app/src/metricas/index.ts:146-153` (cuenta `permitidos`/`denegados`), `app/src/lectura/index.ts:22-29` (valida `accion` con `ACCIONES_PERMISOS`).
- Tests que fijan la forma o la cuenta exacta de hechos de permisos: `api-permisos/test/servicio.e2e.test.ts:103-107,140`, `privacidad.test.ts:27,49`, `registro.test.ts:18`, `interno.e2e.test.ts:66`, `app/test/servidor/solicitante.test.ts:63,73`, `front/test/levantar.test.ts:39`, `app/test/servidor/transversales.test.ts:134,156`, `app/test/servidor/privacidad.test.ts:118-122` (whitelist de claves de entrada de auditoría: `id, origen, en, pedidoId, quien, accion, de, a`).

### 7. Front y E2E
- Proxy `front/src/servidor/http.ts:26-32`: `/api/*` → app, `/pedidos/*` → permisos, GET estáticos, el resto 404. `/interno/*` da 404 sin llamar a nadie (`front/test/http.test.ts:8-22`). Cabeceras de ida: `x-user`, `content-type`, `content-length` (`proxy.ts:13`).
- E2E Playwright `front/e2e/circuito.spec.ts`, `simulador.spec.ts` (adjuntos), `respuesta.spec.ts`, `diseno.spec.ts`; levanta los tres servicios con `node src/levantar.ts` (`playwright.config.ts`).
- Tests de comportamiento visible en app: `legales.test.ts` (tablero, claves exactas `:20-45`), `adjuntos.test.ts`, `entrega.test.ts`, `solicitante.test.ts` (mis pedidos `:21`), `privacidad.test.ts`, `transversales.test.ts`. Los helpers de `app/test/servidor/ayudas.ts`: `levantar(secreto)` usa `SIN_PERMISOS` (rechaza siempre); `levantarConPermisos()` une app en proceso con permisos real como hijo; `lanzarPermisos(urlApp, secreto)`.

### 8. Documentación
- `docs/decisiones.md:8`: «La autorización se decide en el servidor»; la API de permisos lee ficha y detalle de app por HTTP firmado; app lee de ella los hechos de acceso.
- Tabla «Qué ve cada uno» `:22-27` (verificada por CA-C27 y por `front/test/docs.test.ts:62`, 4 filas).
- Tabla «Controles de privacidad» `:73-83`: tres primeras filas («Autorización por pedido en la API», «404 indistinguible», «Ver estado ≠ ver contenido») dicen «A construir» aunque el servicio existe. Ningún test la verifica.
- `app/README.md:107`: dice que hasta la autorización por lote el tablero, adjuntos, entrega y mis pedidos se deciden en app con `camposVisibles` y `rolSobre`. `app/test/servidor/docs.test.ts:7-15` exige que el README de app mencione `enSerie`, `camposVisibles`, `rolSobre`.
- `api-permisos/README.md` (84 líneas): Comandos, Levantarla con app (firma, ventana, rutas internas), Reglas, `GET /pedidos/{id}`, Auditoría, Seguridad, Pruebas, Fuera de la v1.

## Code References
- `app/src/contrato/permisos.ts:6-50`
- `app/src/contrato/servicios.ts:9-16,181-266`
- `app/src/contrato/hechos.ts:75-78`
- `app/src/servidor/circuito.ts:11,109-116,222-243,273-289,320-344`
- `app/src/servidor/http.ts:40,61-64,184-208,231-266`
- `app/src/servidor/ficha.ts:5-8`, `espejo-permisos.ts:10-30`, `main.ts:5-17`
- `app/src/auditoria/index.ts:32-50`, `app/src/metricas/index.ts:146-153`, `app/src/lectura/index.ts:22-29`
- `api-permisos/src/{http,consulta,registro,app-http,main,entorno}.ts`
- `app/test/servidor/{reglas,cola,legales,adjuntos,entrega,solicitante,privacidad,transversales,docs}.test.ts`
- `api-permisos/test/{interno.e2e,paquete,privacidad,docs,servicio.e2e,registro}.test.ts`
- `front/src/servidor/{http,proxy}.ts`, `front/test/{http,levantar,docs}.test.ts`

## Architecture Documentation
```mermaid
flowchart LR
  B[Navegador] -->|/api/*| F[front proxy]
  B -->|/pedidos/*| F
  F -->|/api/*| A[app :8023]
  F -->|/pedidos/*| P[api-permisos :8022]
  P -->|GET /interno/pedidos/:id/ficha·detalle firmado| A
  A -->|GET /interno/permisos/hechos firmado, fuera de enSerie| P
  A -. camposVisibles/rolSobre locales: tablero, adjuntos, entrega, mis pedidos .- A
```

## Open Questions
- No se verificó si el front llama `/pedidos/{id}/estado` por cada ID de mis pedidos (eso genera hechos de permisos por fila hoy).
- `GET /api/usuarios` no exige identidad; fuera del alcance de estas reglas.
